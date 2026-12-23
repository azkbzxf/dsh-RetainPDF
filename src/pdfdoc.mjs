/**
 * PDF reading and rasterisation helpers around pdf.js and @napi-rs/canvas.
 * Everything stays inside the Host process; PDF bytes never leave this machine
 * except as the text blocks sent to the model configured in DSH.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { buildBlocks, linesFromOcr, linesFromPdfItems } from './layout.mjs';
import { getOcrEngine } from './ocr.mjs';

let pdfjsPromise;
let canvasLibPromise;
let pdfjsRoot;

async function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const req = createRequire(import.meta.url);
      pdfjsRoot = path.dirname(req.resolve('pdfjs-dist/package.json'));
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const canvasLib = await import('@napi-rs/canvas');
      globalThis.DOMMatrix = canvasLib.DOMMatrix;
      globalThis.ImageData = canvasLib.ImageData;
      globalThis.Path2D = canvasLib.Path2D;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

async function loadCanvas() {
  if (!canvasLibPromise) canvasLibPromise = import('@napi-rs/canvas');
  return canvasLibPromise;
}

export async function openPdf(bytes) {
  const pdfjs = await loadPdfjs();
  // pdf.js rejects Node Buffers by prototype; always copy into a plain Uint8Array.
  const data = new Uint8Array(bytes);
  const task = pdfjs.getDocument({
    data: data.slice(),
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
    cMapUrl: pathToFileURL(path.join(pdfjsRoot, 'cmaps')).href + '/',
    cMapPacked: true,
    standardFontDataUrl: pathToFileURL(path.join(pdfjsRoot, 'standard_fonts')).href + '/',
    verbosity: 0,
  });
  const doc = await task.promise;
  return {
    pdfjs,
    doc,
    numPages: doc.numPages,
    async close() {
      try { await task.destroy(); } catch {}
    },
  };
}

export async function renderPdfPage(source, pageNumber, scale = 1.5) {
  const page = await source.doc.getPage(pageNumber);
  try {
    const viewport = page.getViewport({ scale });
    const { createCanvas } = await loadCanvas();
    const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    return { canvas, viewport, width: viewport.width, height: viewport.height };
  } finally {
    page.cleanup();
  }
}

/**
 * Extract one page into a layout model: lines + semantic blocks.
 */
export async function extractPageLayout(source, pageNumber, options = {}) {
  const { mode = 'auto', ocr = {}, onOcrStep = () => {}, signal } = options;
  const page = await source.doc.getPage(pageNumber);
  let width, height, lines = [], textChars = 0, textLines = 0;
  try {
    const viewport = page.getViewport({ scale: 1 });
    width = viewport.width;
    height = viewport.height;
    const rotation = ((Number(page.rotate) || 0) % 360 + 360) % 360;
    const view = Array.isArray(page.view) ? page.view : [0, 0, width, height];
    if (rotation !== 0) {
      throw Object.assign(
        new Error(`Page ${pageNumber} uses a /Rotate value of ${rotation}°, which cannot be redrawn safely yet.`),
        { code: 'UNSUPPORTED_PAGE_GEOMETRY' },
      );
    }
    if (mode !== 'force') {
      const tc = await page.getTextContent({ normalizeWhitespace: false, includeMarkedContent: false });
      const extracted = linesFromPdfItems(tc.items, { offsetX: view[0] || 0, offsetY: view[1] || 0 });
      textChars = extracted.reduce((sum, line) => sum + (line.text.match(/\p{L}/gu) || []).length, 0);
      lines = extracted;
      textLines = extracted.length;
    }
  } finally {
    page.cleanup();
  }
  let usedOcr = false;
  if (mode === 'force' || (mode === 'auto' && (textChars < 24 || textLines === 0))) {
    usedOcr = true;
    const scale = options.ocrScale || 1.7;
    const rendered = await renderPdfPage(source, pageNumber, scale);
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const engine = await getOcrEngine(ocr, onOcrStep);
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const result = await engine.recognize(rendered.canvas, { signal, minConfidence: 0.25 });
    lines = linesFromOcr(result.lines, height, scale, scale);
    textChars = lines.reduce((sum, line) => sum + (line.text.match(/\p{L}/gu) || []).length, 0);
  }
  const blocks = buildBlocks(lines, width, height);
  return {
    pageNumber,
    width,
    height,
    lines,
    blocks,
    usedOcr,
    textChars,
    readable: textChars >= 16 && blocks.length > 0,
  };
}

export async function renderPdfToPng(source, pageNumber, scale = 1.5) {
  const rendered = await renderPdfPage(source, pageNumber, scale);
  return rendered.canvas.toBuffer('image/png');
}

/** Load a local PDF path for direct Host-side tests and the CLI helper. */
export function readPdfFile(filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error('Not a regular file');
  return new Uint8Array(fs.readFileSync(filePath));
}

export async function pngToPdf(bytes, targetPath) {
  // Only used by tests/scripts to fabricate a scan from a rendered page.
  const { PDFDocument } = await import('pdf-lib');
  const canvas = await loadCanvas();
  const img = await canvas.loadImage(bytes);
  const doc = await PDFDocument.create();
  const png = await doc.embedPng(bytes);
  const page = doc.addPage([img.width * 0.5, img.height * 0.5]);
  page.drawImage(png, { x: 0, y: 0, width: img.width * 0.5, height: img.height * 0.5 });
  fs.writeFileSync(targetPath, await doc.save());
}
