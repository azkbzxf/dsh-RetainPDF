/**
 * CPU-heavy document pipeline executed on a dedicated worker thread.
 *
 * PDF.js rasterisation, PP-OCRv6 ONNX inference and pdf-lib font embedding can
 * occupy a CPU core for seconds. Keeping them off the Host event loop makes
 * the DSH window and every other plugin stay responsive during a translation.
 */
import { parentPort } from 'node:worker_threads';
import fsp from 'node:fs/promises';
import { openPdf, extractPageLayout, renderPdfToPng } from './pdfdoc.mjs';
import { buildTranslatedPdf } from './pdfout.mjs';

if (!parentPort) throw new Error('pipeline-worker must be started as a worker thread');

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
        onOcrStep: (step) => parentPort.postMessage({ event: 'ocr-step', pageNumber: args.pageNumber, step }),
      });
    }
    case 'buildPdf': {
      const original = await fsp.readFile(args.originalFile);
      const { bytes, stats, warnings } = await buildTranslatedPdf(new Uint8Array(original), args.pages || [], args.meta || {});
      await fsp.writeFile(args.outputFile, bytes);
      return { stats, warnings, outputBytes: bytes.length };
    }
    case 'renderPng': {
      const bytes = await fsp.readFile(args.file);
      const local = await openPdf(new Uint8Array(bytes));
      try {
        const png = await renderPdfToPng(local, args.pageNumber, args.scale ?? 1.5);
        return { png };
      } finally {
        await local.close().catch(() => {});
      }
    }
    case 'close': {
      await closeSource();
      return { ok: true };
    }
    default:
      throw new Error(`Unknown pipeline worker method: ${method}`);
  }
}

parentPort.on('message', async (message) => {
  const id = message?.id;
  try {
    const value = await handle(message?.method, message?.args);
    parentPort.postMessage({ id, ok: true, value });
  } catch (error) {
    await closeSource().catch(() => {});
    parentPort.postMessage({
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
