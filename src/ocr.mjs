/**
 * Local PP-OCRv6 OCR engine.
 *
 * Detection uses the PP-OCRv6_medium_det ONNX model directory requested for
 * dsh-RetainPDF (inference.onnx + inference.yml). Recognition uses the matching
 * PP-OCRv6_medium_rec model when it is installed beside it.
 *
 * The DBNet post-processing and CTC decoder are implemented here on typed
 * arrays so the plugin needs no Python runtime and no OpenCV binding.
 */
import fs from 'node:fs';
import path from 'node:path';

const DET_MEAN = [0.485, 0.456, 0.406];
const DET_STD = [0.229, 0.224, 0.225];

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function round32(value) {
  return Math.max(32, Math.round(value / 32) * 32);
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Locate the OCR model directories. An explicit detDir wins; otherwise look
 * for the model in STranslate's cache (the layout used on the author's
 * machine) or in RETAINPDF_OCR_MODEL_ROOT.
 */
export async function discoverOcrModels({ detDir, recDir, env = process.env } = {}) {
  let det = detDir || env.RETAINPDF_OCR_DET_DIR || '';
  let rec = recDir || env.RETAINPDF_OCR_REC_DIR || '';

  if (!det && env.RETAINPDF_OCR_MODEL_ROOT) {
    det = path.join(env.RETAINPDF_OCR_MODEL_ROOT, 'PP-OCRv6_medium_det_onnx_infer');
  }
  if (!det && process.platform === 'win32' && env.APPDATA) {
    const cache = path.join(env.APPDATA, 'STranslate', 'Cache', 'Plugins');
    try {
      const candidates = fs.readdirSync(cache).filter((name) => name.startsWith('STranslate.Plugin.Ocr.Paddle'));
      for (const name of candidates) {
        const models = path.join(cache, name, 'Models');
        const candidate = path.join(models, 'PP-OCRv6_medium_det_onnx_infer');
        if (isFile(path.join(candidate, 'inference.onnx'))) {
          det = candidate;
          if (!rec && isFile(path.join(models, 'PP-OCRv6_medium_rec_onnx_infer', 'inference.onnx'))) {
            rec = path.join(models, 'PP-OCRv6_medium_rec_onnx_infer');
          }
          break;
        }
      }
    } catch {
      // No STranslate cache on this machine.
    }
  }
  if (!rec && det) {
    const sibling = path.join(path.dirname(det), 'PP-OCRv6_medium_rec_onnx_infer');
    if (isFile(path.join(sibling, 'inference.onnx'))) rec = sibling;
  }
  return { detDir: det ? path.resolve(det) : '', recDir: rec ? path.resolve(rec) : '' };
}

function readYaml(file) {
  const text = fs.readFileSync(file, 'utf8');
  // The detector YAML is tiny; parse the handful of scalar keys we need
  // without requiring a YAML runtime on the hot constructor path.
  const num = (key, fallback) => {
    const match = new RegExp(`^\\s*${key}:\\s*([0-9.]+)\\s*$`, 'm').exec(text);
    return match ? Number(match[1]) : fallback;
  };
  return { boxThresh: num('box_thresh', 0.45), thresh: num('thresh', 0.2), unclipRatio: num('unclip_ratio', 1.4) };
}

function readRecDictionary(file) {
  // Character dictionary entries are YAML scalars (some are quoted). Parse
  // only the character_dict sequence; yaml is already a plugin dependency and
  // handles every escape including emoji and lone quotes correctly.
  const { parse } = requireYaml();
  const doc = parse(fs.readFileSync(file, 'utf8'));
  const dict = doc?.PostProcess?.character_dict;
  if (!Array.isArray(dict) || dict.length === 0) throw new Error(`PP-OCR character dictionary is missing in ${file}`);
  return dict.map((entry) => String(entry));
}

let yamlParser;
function requireYaml() {
  return yamlParser;
}

export class OcrEngine {
  constructor({ detDir, recDir, ort, canvasLib }) {
    this.detDir = detDir;
    this.recDir = recDir;
    this.ort = ort;
    this.canvasLib = canvasLib;
    this.det = null;
    this.rec = null;
    this.dict = null;
    this.detOpts = { boxThresh: 0.45, thresh: 0.2, unclipRatio: 1.4 };
    this.ready = false;
  }

  async init(onStep = () => {}) {
    if (this.ready) return this;
    if (!this.detDir || !isFile(path.join(this.detDir, 'inference.onnx'))) {
      throw new Error('PP-OCRv6 detection model was not found. Set RETAINPDF_OCR_DET_DIR or the plugin ocrDetDir option to the PP-OCRv6_medium_det_onnx_infer directory.');
    }
    if (!this.recDir || !isFile(path.join(this.recDir, 'inference.onnx'))) {
      throw new Error('PP-OCRv6 recognition model was not found next to the detector. RETAINPDF_OCR_REC_DIR must point to PP-OCRv6_medium_rec_onnx_infer.');
    }
    onStep('loading-detector');
    const detYml = path.join(this.detDir, 'inference.yml');
    if (isFile(detYml)) this.detOpts = { ...this.detOpts, ...readYaml(detYml) };
    if (!yamlParser) yamlParser = await import('yaml');
    this.dict = readRecDictionary(path.join(this.recDir, 'inference.yml'));
    this.det = await this.ort.InferenceSession.create(path.join(this.detDir, 'inference.onnx'), {
      executionProviders: ['cpu'],
      graphOptimizationLevel: 'all',
      intraOpNumThreads: Math.max(1, Math.min(4, Math.floor((globalThis.navigator?.hardwareConcurrency || 4) / 2))),
    });
    onStep('loading-recognizer');
    this.rec = await this.ort.InferenceSession.create(path.join(this.recDir, 'inference.onnx'), {
      executionProviders: ['cpu'],
      graphOptimizationLevel: 'all',
      intraOpNumThreads: Math.max(1, Math.min(4, Math.floor((globalThis.navigator?.hardwareConcurrency || 4) / 2))),
    });
    this.ready = true;
    onStep('ready');
    return this;
  }

  _detect(canvas) {
    const { createCanvas } = this.canvasLib;
    const ow = canvas.width, oh = canvas.height;
    const maxSide = 960;
    const scale = Math.min(1, maxSide / Math.max(ow, oh));
    const iw = round32(ow * scale);
    const ih = round32(oh * scale);
    const small = createCanvas(iw, ih);
    const sctx = small.getContext('2d');
    sctx.fillStyle = '#ffffff';
    sctx.fillRect(0, 0, iw, ih);
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(canvas, 0, 0, ow, oh, 0, 0, iw, ih);
    const rgba = sctx.getImageData(0, 0, iw, ih).data;
    const plane = iw * ih;
    const tensor = new Float32Array(3 * plane);
    for (let i = 0, p = 0; p < plane; p += 1, i += 4) {
      // Paddle decodes BGR and channels are stored B, G, R.
      tensor[p] = (rgba[i + 2] / 255 - DET_MEAN[0]) / DET_STD[0];
      tensor[plane + p] = (rgba[i + 1] / 255 - DET_MEAN[1]) / DET_STD[1];
      tensor[2 * plane + p] = (rgba[i] / 255 - DET_MEAN[2]) / DET_STD[2];
    }
    return this.det.run({ x: new this.ort.Tensor('float32', tensor, [1, 3, ih, iw]) })
      .then((out) => ({ out, iw, ih, ow, oh }));
  }

  async detect(canvas) {
    const { out, iw, ih, ow, oh } = await this._detect(canvas);
    const key = this.det.outputNames[0];
    const pred = out[key];
    const [, , ph, pw] = pred.dims;
    const data = pred.data;
    let min = Infinity, max = -Infinity, maxSum = 0;
    for (let i = 0; i < pw; i += 7) {
      const v = data[i];
      if (v < min) min = v;
      if (v > max) max = v;
      maxSum += v;
    }
    const sigmoid = min < 0 || max > 1.001;
    const prob = sigmoid ? new Float32Array(data.length) : data;
    if (sigmoid) {
      for (let i = 0; i < data.length; i += 1) prob[i] = 1 / (1 + Math.exp(-data[i]));
    }
    // If the model returned probabilities already but is not yet normalised
    // by the threshold, every comparison below simply reads the raw values.
    this.lastDetectionRange = { min, max, avg: maxSum / Math.ceil(pw / 7), sigmoid };
    return this._components(prob, pw, ph, ow / pw, oh / ph, ow, oh);
  }

  _components(prob, pw, ph, sx, sy, pageWidth, pageHeight) {
    const { thresh, boxThresh, unclipRatio } = this.detOpts;
    const seen = new Uint8Array(pw * ph);
    const boxes = [];
    const stack = new Int32Array(pw * ph);
    const minSize = 3;
    for (let y = 1; y < ph - 1; y += 1) {
      for (let x = 1; x < pw - 1; x += 1) {
        const start = y * pw + x;
        if (seen[start] || prob[start] < thresh) continue;
        let sp = 0;
        stack[sp++] = start;
        seen[start] = 1;
        let minX = x, maxX = x, minY = y, maxY = y, count = 0, sum = 0;
        while (sp > 0) {
          const idx = stack[--sp];
          const cy = Math.floor(idx / pw);
          const cx = idx - cy * pw;
          count += 1;
          sum += prob[idx];
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              if ((dx === 0 && dy === 0) || (cx === 0 && dx < 0) || (cx === pw - 1 && dx > 0) || (cy === 0 && dy < 0) || (cy === ph - 1 && dy > 0)) continue;
              const nx = cx + dx, ny = cy + dy;
              const ni = ny * pw + nx;
              if (!seen[ni] && prob[ni] >= thresh) {
                seen[ni] = 1;
                stack[sp++] = ni;
              }
            }
          }
        }
        const w = maxX - minX + 1, h = maxY - minY + 1;
        if (w < minSize || h < minSize) continue;
        const score = sum / count;
        if (score < boxThresh) continue;
        // Convert to source pixels, then apply the DB unclip offset.
        let x0 = minX * sx, x1 = (maxX + 1) * sx;
        let y0 = minY * sy, y1 = (maxY + 1) * sy;
        const bw = x1 - x0, bh = y1 - y0;
        const d = (bw * bh * unclipRatio) / (2 * (bw + bh));
        x0 -= d; x1 += d; y0 -= d; y1 += d;
        boxes.push({
          x0: clamp(x0, 0, pageWidth),
          y0: clamp(y0, 0, pageHeight),
          x1: clamp(x1, 0, pageWidth),
          y1: clamp(y1, 0, pageHeight),
          score,
        });
      }
    }
    return boxes;
  }

  async recognizeBox(canvas, box) {
    const { createCanvas } = this.canvasLib;
    const x0 = Math.max(0, Math.floor(box.x0));
    const y0 = Math.max(0, Math.floor(box.y0));
    const x1 = Math.min(canvas.width, Math.ceil(box.x1));
    const y1 = Math.min(canvas.height, Math.ceil(box.y1));
    const cw = x1 - x0, ch = y1 - y0;
    if (cw < 2 || ch < 2) return null;
    const targetH = 48;
    const targetW = Math.max(16, Math.min(3200, Math.round((targetH * cw) / ch)));
    const crop = createCanvas(targetW, targetH);
    const ctx = crop.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, x0, y0, cw, ch, 0, 0, targetW, targetH);
    const rgba = ctx.getImageData(0, 0, targetW, targetH).data;
    const plane = targetW * targetH;
    const tensor = new Float32Array(3 * plane);
    for (let i = 0, p = 0; p < plane; p += 1, i += 4) {
      // Recognition preprocessing: BGR, (pixel / 127.5) - 1.
      tensor[p] = rgba[i + 2] / 127.5 - 1;
      tensor[plane + p] = rgba[i + 1] / 127.5 - 1;
      tensor[2 * plane + p] = rgba[i] / 127.5 - 1;
    }
    const out = await this.rec.run({ x: new this.ort.Tensor('float32', tensor, [1, 3, targetH, targetW]) });
    const result = out[this.rec.outputNames[0]];
    const [, timesteps, classes] = result.dims;
    const logits = result.data;
    if (classes !== this.dict.length + 2) {
      throw new Error(`PP-OCR recognizer returned ${classes} classes but its dictionary implies ${this.dict.length + 2}`);
    }
    let text = '';
    let prev = 0;
    let confSum = 0;
    let confCount = 0;
    // The output can be probabilities (rows sum to ~1) or raw logits. Measure
    // the first few rows to choose the softmax path.
    let probSum = 0;
    for (let i = 0; i < Math.min(classes, 64); i += 1) probSum += logits[i];
    const looksProb = Math.abs(probSum - 1) < 0.25;
    for (let t = 0; t < timesteps; t += 1) {
      const base = t * classes;
      let best = 0, bestLogit = -Infinity, sumExp = 0;
      for (let c = 0; c < classes; c += 1) {
        const v = logits[base + c];
        if (v > bestLogit) { bestLogit = v; best = c; }
      }
      if (!looksProb) {
        for (let c = 0; c < classes; c += 1) sumExp += Math.exp(logits[base + c] - bestLogit);
      }
      if (best !== 0) {
        const conf = looksProb ? bestLogit : 1 / sumExp;
        confSum += conf;
        confCount += 1;
        if (best !== prev) {
          text += best <= this.dict.length ? this.dict[best - 1] : ' ';
        }
      }
      prev = best;
    }
    text = text.replace(/\s+/g, ' ').trim();
    return text ? { text, confidence: confCount ? confSum / confCount : 0, box } : null;
  }

  /**
   * OCR a complete page canvas. Returns line records ordered in reading order.
   */
  async recognize(canvas, { minConfidence = 0.25, cropDebug = false, signal } = {}) {
    if (!this.ready) await this.init();
    const rawBoxes = await this.detect(canvas);
    // Reading order: top band first, then left-to-right.
    rawBoxes.sort((a, b) => {
      const ay = (a.y0 + a.y1) / 2, by = (b.y0 + b.y1) / 2;
      const tol = Math.max(6, Math.min(a.y1 - a.y0, b.y1 - b.y0) * 0.4);
      return Math.abs(ay - by) <= tol ? a.x0 - b.x0 : ay - by;
    });
    const lines = [];
    for (const box of rawBoxes) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const rec = await this.recognizeBox(canvas, box);
      if (rec && rec.confidence >= minConfidence) lines.push(rec);
    }
    return { lines, rawBoxCount: rawBoxes.length, debug: { detection: this.lastDetectionRange } };
  }
}

let sharedEngine = null;
let sharedKey = '';

export async function getOcrEngine(options = {}, onStep = () => {}) {
  const models = await discoverOcrModels(options);
  const key = `${models.detDir}|${models.recDir}`;
  if (!sharedEngine || sharedKey !== key) {
    onStep('loading-runtime');
    const [ort, canvasLib] = await Promise.all([
      import('onnxruntime-node'),
      import('@napi-rs/canvas'),
    ]);
    sharedEngine = new OcrEngine({ ...models, ort, canvasLib });
    sharedKey = key;
  }
  await sharedEngine.init(onStep);
  return sharedEngine;
}

export async function ocrTestInfo(options = {}) {
  const models = await discoverOcrModels(options);
  return { ...models, detReady: !!models.detDir && isFile(path.join(models.detDir, 'inference.onnx')), recReady: !!models.recDir && isFile(path.join(models.recDir, 'inference.onnx')) };
}
