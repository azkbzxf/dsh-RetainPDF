/**
 * CPU-heavy document pipeline executed on a dedicated worker thread.
 *
 * PDF.js rasterisation, PP-OCRv6 ONNX inference and page preview rendering can
 * occupy a CPU core for seconds. Translation and final PDF layout run in the
 * upstream Python/Typst sidecar instead; this worker only prepares OCR/input
 * layout and renders previews for the DSH UI.
 */
import { parentPort } from 'node:worker_threads';
import fsp from 'node:fs/promises';
import { openPdf, extractPageLayout, renderPdfToPng } from './pdfdoc.mjs';

// Normally this file is forked as an isolated Node child process so native
// canvas/ONNX crash bugs can never take down the DSH Host. The worker_threads
// adapter is kept for backwards compatibility with direct test harnesses.
const childIpc = !parentPort && typeof process.send === 'function';
if (!parentPort && !childIpc) throw new Error('pipeline-worker must be started as an isolated child process or worker thread');
const port = parentPort || {
  postMessage: (message) => { if (process.connected) process.send(message); },
  on: (event, handler) => { if (event === 'message') process.on('message', handler); },
  removeAllListeners: (event) => { if (event === 'message') process.removeAllListeners('message'); },
  close: () => {
    port.removeAllListeners('message');
    setImmediate(() => {
      try { process.disconnect(); } catch {}
      // No user data lives in this helper; exit promptly once IPC is closed.
      setTimeout(() => process.exit(0), 30);
    });
  },
};

let source = null;

async function closeSource() {
  if (!source) return;
  const current = source;
  source = null;
  try { await current.close(); } catch {}
}

async function handle(method, args = {}) {
  switch (method) {
    case 'open': {
      await closeSource();
      const bytes = await fsp.readFile(args.file);
      source = await openPdf(new Uint8Array(bytes));
      return { numPages: source.numPages };
    }
    case 'extractPage': {
      if (!source) throw new Error('Pipeline worker has no open PDF');
      return extractPageLayout(source, args.pageNumber, {
        mode: args.mode || 'auto',
        ocr: args.ocr || {},
        ocrScale: args.ocrScale,
        onOcrStep: (step) => port.postMessage({ event: 'ocr-step', pageNumber: args.pageNumber, step }),
      });
    }
    case 'renderPng': {
      const bytes = await fsp.readFile(args.file);
      const local = await openPdf(new Uint8Array(bytes));
      try {
        const png = await renderPdfToPng(local, args.pageNumber, args.scale ?? 1.5);
        // Electron may carry a different Node/V8 version than the Host
        // process, so IPC uses plain JSON. Encode the only binary response
        // explicitly instead of relying on structured-clone Buffer support.
        return childIpc ? { pngBase64: Buffer.from(png).toString('base64') } : { png };
      } finally {
        await local.close().catch(() => {});
      }
    }
    case 'close': {
      await closeSource();
      return { ok: true };
    }
    case 'probeOcr': {
      // Real load + forward pass in this isolated child process. Used by the
      // OCR model manager's "测试加载" action; a bad/custom ONNX pair cannot
      // crash or block the DSH Host.
      const { getOcrEngine } = await import('./ocr.mjs');
      const steps = [];
      const engine = await getOcrEngine({ detDir: args.detDir, recDir: args.recDir, thresholds: args.thresholds || {} }, (step) => steps.push(step));
      const { createCanvas } = engine.canvasLib;
      const canvas = createCanvas(512, 128);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#111111';
      ctx.font = '32px sans-serif';
      ctx.fillText('OCR 123', 24, 68);
      const boxes = await engine.detect(canvas);
      const rec = await engine.recognizeBox(canvas, { x0: 20, y0: 24, x1: 360, y1: 90 });
      return {
        ok: true, dictSize: Array.isArray(engine.dict) ? engine.dict.length : 0,
        detBoxes: Array.isArray(boxes) ? boxes.length : 0, detOptions: engine.detOpts,
        recRan: true, recText: rec?.text || '', steps,
      };
    }
    case 'shutdown': {
      await closeSource();
      return { shutdown: true };
    }
    default:
      throw new Error(`Unknown pipeline worker method: ${method}`);
  }
}

port.on('message', async (message) => {
  const id = message?.id;
  try {
    const value = await handle(message?.method, message?.args);
    port.postMessage({ id, ok: true, value });
    if (value?.shutdown) {
      // Let the worker event loop end naturally so native addons
      // (@napi-rs/canvas / ONNX Runtime) release their resources. Forcibly
      // terminating several workers at once can crash the Host process.
      port.removeAllListeners('message');
      port.close();
    }
  } catch (error) {
    await closeSource().catch(() => {});
    port.postMessage({
      id,
      ok: false,
      error: {
        name: error?.name || 'Error',
        message: error?.message || String(error),
        stack: error?.stack || '',
        code: error?.code,
      },
    });
  }
});
