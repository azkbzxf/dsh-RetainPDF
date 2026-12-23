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
