/**
 * dsh-RetainPDF — Host half.
 *
 * Owns the local document pipeline and exposes it to the browser half through
 * exact loopback-only routes. Translation runs through the Harness `llm`
 * service, so the model picker mirrors the user's existing DSH configuration
 * and credentials never enter this plugin.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { JobManager } from './src/jobs.mjs';
import { listConfiguredModels } from './src/translator.mjs';

export const name = 'dsh-retainpdf';
export const inject = [];
export const VERSION = '2.5.0';
export const ROUTE_PREFIX = '/plugins/dsh-retainpdf';
const MAX_UPLOAD_BYTES = 120 * 1024 * 1024;
const ENVELOPE_TYPE = 'application/vnd.dsh-retainpdf.job+pdf';
const MAX_META_BYTES = 64 * 1024;

function isLoopback(address) {
  if (typeof address !== 'string') return false;
  const value = address.toLowerCase();
  if (value === '::1') return true;
  const ipv4 = value.startsWith('::ffff:') ? value.slice(7) : value;
  const parts = ipv4.split('.');
  return parts.length === 4 && parts[0] === '127' && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

function sendError(res, status, message, code = 'error') {
  sendJson(res, status, { ok: false, error: code, message });
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error(`Request body exceeds ${Math.round(limit / 1024 / 1024)} MB`), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function optionsFromQuery(url, bodyJson = {}) {
  const get = (name, fallback = undefined) => url.searchParams.get(name) ?? bodyJson[name] ?? fallback;
  return {
    filename: get('filename', bodyJson.filename),
    targetLanguage: get('target', get('targetLanguage', 'auto')),
    provider: get('provider', ''),
    model: get('model', ''),
    pages: get('pages', '1-3'),
    mode: get('mode', 'auto'),
    glossary: get('glossary', ''),
    ocrProvider: get('ocrProvider', bodyJson.ocrProvider ?? ''),
    translation: bodyJson.translation,
    render: bodyJson.render,
    sessionId: get('sessionId', get('session', '')),
  };
}

export function apply(ctx, config = {}) {
  const manager = new JobManager(ctx, { ...config, version: VERSION });
  // Expose the same job pipeline to the model as one agent tool. A tool call
  // creates a regular JobManager task (visible in history, with token usage),
  // waits for completion, and returns the exported PDF/Word/Markdown paths.
  ctx.inject(['tools'], (toolsCtx) => {
    toolsCtx.effect(() => toolsCtx.tools.register({
      name: 'retainpdf_translate_pdf',
      description: 'Translate a local PDF into Simplified Chinese while preserving layout, using the installed dsh-RetainPDF plugin with its default settings (offline bundled PP-OCRv6 unless a default cloud provider is configured, original Typst layout, PDF + layout Word + bilingual Markdown exports). Creates a task in the plugin history and waits for it to finish. Use when a user wants a PDF/paper translated or asks for a translated PDF/Word export; pass the PDF path. Defaults to the first 3 pages like the plugin UI; use pages="all" for the whole document.',
      parameters: {
        type: 'object',
        properties: {
          pdfPath: { type: 'string', description: 'Path to the source PDF. Absolute path preferred; relative paths resolve from the current execution workspace.' },
          pages: { type: 'string', description: 'Page range such as "1-3", "2,4,6", "5-8", or "all". Defaults to "1-3" (plugin default); use "all" to translate the entire document.' },
        },
        required: ['pdfPath'],
        additionalProperties: false,
      },
      output: {
        schema: { type: 'object' },
        render: (_args, value) => {
          if (!value?.ok) return [{ type: 'text', text: value?.message || 'RetainPDF translation failed' }];
          const usage = value.tokenUsage || {};
          return [{ type: 'text', text: [
            `RetainPDF task ${value.jobId} completed for ${value.filename}.`,
            `Exports: PDF=${value.outputs.pdf}; Word=${value.outputs.word || '(not available)'}; Markdown=${value.outputs.markdown || '(not available)'}`,
            `Stats: pages=${value.stats.pages}, blocks=${value.stats.translatedBlocks}/${value.stats.totalBlocks}, warnings=${value.warnings.length}`,
            `Tokens: total=${usage.totalTokens || 0} (input=${usage.inputTokens || 0}, output=${usage.outputTokens || 0}, cacheRead=${usage.cacheReadTokens || 0}, cacheWrite=${usage.cacheWriteTokens || 0}, reasoning=${usage.reasoningTokens || 0}, modelRequests=${usage.requests || 0}).`,
          ].join('\n') }];
        },
      },
      // Calls only submit independent JobManager tasks and wait for their own
      // result; several PDFs may be translated in parallel from one model turn.
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const requested = String(args?.pdfPath || '').trim();
        if (!requested) throw new Error('pdfPath is required');
        const base = exec?.host?.cwd || exec?.agent?.cwd || ctx.get?.('workspace')?.cwd || process.cwd();
        const resolved = path.isAbsolute(requested) ? requested : path.resolve(base, requested);
        const stat = await fsp.stat(resolved).catch(() => null);
        if (!stat || !stat.isFile()) throw new Error(`PDF file not found: ${resolved}`);
        if (!/\.pdf$/i.test(resolved)) throw new Error(`Expected a .pdf file: ${resolved}`);
        if (stat.size > MAX_UPLOAD_BYTES) throw new Error(`PDF exceeds the 120 MB limit: ${stat.size} bytes`);
        const bytes = await fsp.readFile(resolved);
        const pages = String(args?.pages || '1-3').trim() || '1-3';
        const job = await manager.createFromBytes(new Uint8Array(bytes), {
          filename: path.basename(resolved), targetLanguage: 'auto', pages, mode: 'auto',
          sessionId: exec?.agent?.id || '', source: 'agent-tool',
        });
        if (job.status === 'error') throw new Error(job.error || 'RetainPDF could not create the task');
        let aborted = false;
        const onAbort = () => { aborted = true; manager.cancelJob(job.id).catch(() => {}); };
        if (exec?.signal?.aborted) onAbort(); else exec?.signal?.addEventListener('abort', onAbort, { once: true });
        try {
          while (['queued', 'extracting', 'translating', 'rendering'].includes(job.status)) {
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
        } finally { exec?.signal?.removeEventListener('abort', onAbort); }
        if (aborted || job.status === 'cancelled') throw new Error('RetainPDF translation was cancelled');
        if (job.status !== 'done') throw new Error(job.error || `RetainPDF translation ended with status ${job.status}`);
        return {
          ok: true, jobId: job.id, filename: job.filename, status: job.status,
          outputs: { pdf: job.outputFile || '', word: job.wordFile || '', markdown: job.markdownFile || '' },
          stats: { pages: job.stats?.pages || 0, totalBlocks: job.stats?.totalBlocks || 0, translatedBlocks: job.stats?.translatedBlocks || 0, elapsedMs: job.stats?.elapsedMs || 0 },
          tokenUsage: job.stats?.tokenUsage || { inputTokens: 0, outputTokens: 0, totalTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, requests: 0 },
          warnings: job.warnings || [],
        };
      },
    }), 'dsh-retainpdf: agent translate tool');
  });
  ctx.inject(['webServer'], (webCtx) => {
    const wrap = (method, fn) => async (req, res) => {
      try {
        if (!['GET', 'POST'].includes(req.method)) return sendError(res, 405, 'Only GET and POST are allowed.', 'method-not-allowed');
        if (req.method !== method) return sendError(res, 405, `Expected ${method}.`, 'method-not-allowed');
        if (!isLoopback(req.socket?.remoteAddress)) return sendError(res, 403, 'This plugin route is loopback-only.', 'forbidden');
        await fn(req, res, new URL(req.url || '/', 'http://loopback'));
      } catch (error) {
        const status = typeof error?.status === 'number' ? error.status : 500;
        if (status >= 500) ctx.logger?.warn?.(`dsh-retainpdf route error: ${error?.stack || error}`);
        if (!res.headersSent) sendError(res, status, String(error?.message || error), status === 413 ? 'too-large' : status === 429 ? 'busy' : 'internal');
        else try { res.end(); } catch {}
      }
    };

    const register = (path, method, handler, label) => {
      webCtx.effect(() => webCtx.webServer.register({
        kind: 'exact',
        path: `${ROUTE_PREFIX}${path}`,
        handler: wrap(method, handler),
      }), `dsh-retainpdf: ${label}`);
    };

    register('/health', 'GET', async (req, res) => {
      sendJson(res, 200, await manager.health());
    }, 'health');

    register('/models', 'GET', async (req, res, url) => {
      const sessionId = url.searchParams.get('sessionId') || url.searchParams.get('session') || undefined;
      const models = await listConfiguredModels(ctx, sessionId);
      sendJson(res, 200, { ok: true, ...models, targets: [
        { id: 'auto', name: '自动检测' }, { id: 'zh-CN', name: '简体中文' },
      ] });
    }, 'model catalog');

    register('/ocr-providers', 'GET', async (req, res) => {
      sendJson(res, 200, { ...manager.ocrProviders.catalog(), health: await manager.health() });
    }, 'OCR provider catalog');

    register('/ocr-providers/manage', 'POST', async (req, res) => {
      let payload;
      try {
        const raw = await readBody(req, 128 * 1024);
        payload = raw.length ? JSON.parse(raw.toString('utf8')) : {};
      } catch (error) {
        return sendError(res, error?.status || 400, `OCR 设置请求无效：${error?.message || error}`, 'bad-json');
      }
      try {
        const action = String(payload.action || 'save');
        if (action === 'save') return sendJson(res, 200, { ok: true, action, catalog: manager.ocrProviders.save(payload) });
        if (action === 'activate') return sendJson(res, 200, { ok: true, action, catalog: manager.ocrProviders.activate(String(payload.providerId || payload.id || '')) });
        return sendError(res, 400, `Unknown OCR provider action: ${action}`, 'bad-action');
      } catch (error) {
        return sendError(res, error?.status || 500, String(error?.message || error), error?.code || 'ocr-provider-error');
      }
    }, 'configure OCR providers');

    register('/jobs', 'POST', async (req, res, url) => {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      let bodyJson = {};
      let bytes = null;
      if (contentType.includes(ENVELOPE_TYPE)) {
        // Binary envelope: 4-byte big-endian JSON length + UTF-8 metadata + PDF.
        // Metadata never goes in the query string, so a full 8,000-character
        // glossary cannot overflow Node's HTTP request-line limit.
        const raw = await readBody(req, MAX_UPLOAD_BYTES + 4 + MAX_META_BYTES);
        if (raw.length < 4) return sendError(res, 400, 'Malformed RetainPDF upload envelope.', 'bad-upload');
        const metaLength = raw.readUInt32BE(0);
        if (metaLength === 0 || metaLength > MAX_META_BYTES || 4 + metaLength > raw.length) {
          return sendError(res, 400, 'Malformed RetainPDF metadata header.', 'bad-upload');
        }
        try { bodyJson = JSON.parse(raw.subarray(4, 4 + metaLength).toString('utf8')); } catch { return sendError(res, 400, 'Invalid JSON metadata.', 'bad-json'); }
        bytes = raw.subarray(4 + metaLength);
      } else if (contentType.includes('pdf') || contentType.includes('octet-stream')) {
        bytes = await readBody(req, MAX_UPLOAD_BYTES);
      } else {
        return sendError(res, 415, 'Send a PDF as application/pdf or in the RetainPDF upload envelope.', 'unsupported-media');
      }
      const options = optionsFromQuery(url, bodyJson);
      let job;
      if (bytes) {
        job = await manager.createFromBytes(new Uint8Array(bytes), options);
      } else {
        return sendError(res, 400, 'Provide a PDF upload.', 'missing-pdf');
      }
      sendJson(res, 202, { ok: true, job: manager.publicJob(job) });
    }, 'create job');

    register('/job', 'GET', async (req, res, url) => {
      const id = url.searchParams.get('id');
      await manager.ready;
      const job = manager.jobs.get(id);
      if (!job) return sendError(res, 404, 'Job not found or expired.', 'not-found');
      if (url.searchParams.get('include') === 'result') {
        const result = manager.result(job);
        return sendJson(res, 200, { ok: true, job: result || manager.publicJob(job) });
      }
      sendJson(res, 200, { ok: true, job: manager.publicJob(job) });
    }, 'job status');

    register('/history', 'GET', async (req, res) => {
      const jobs = await manager.listJobs();
      const activeCount = jobs.filter((job) => !['queued', 'done', 'error', 'cancelled'].includes(job.status)).length;
      const queuedCount = jobs.filter((job) => job.status === 'queued').length;
      const historyCount = jobs.filter((job) => ['done', 'error', 'cancelled'].includes(job.status)).length;
      sendJson(res, 200, {
        ok: true, jobs, activeCount, queuedCount, historyCount,
        limits: {
          maxParallelJobs: manager.maxParallelJobs,
          maxUnfinishedJobs: manager.maxUnfinishedJobs,
          maxHistoryJobs: manager.maxHistoryJobs,
          historyTtlDays: Math.round(manager.historyTtlMs / 86400000),
        },
      });
    }, 'job history');

    register('/delete', 'POST', async (req, res, url) => {
      const id = url.searchParams.get('id');
      if (!id) return sendError(res, 400, 'Missing job id.', 'missing-id');
      try {
        const deleted = await manager.deleteJob(id);
        if (!deleted) return sendError(res, 404, 'Job not found.', 'not-found');
        sendJson(res, 200, { ok: true, deleted: true });
      } catch (error) {
        sendError(res, error.status || 500, error.message || 'Delete failed.', error.code || 'delete-failed');
      }
    }, 'delete job history');

    register('/clear-history', 'POST', async (req, res) => {
      const removed = await manager.clearHistory();
      sendJson(res, 200, { ok: true, removed });
    }, 'clear finished job history');

    register('/cancel', 'POST', async (req, res, url) => {
      const id = url.searchParams.get('id');
      if (!id) return sendError(res, 400, 'Missing job id.', 'missing-id');
      const cancelled = await manager.cancel(id);
      sendJson(res, 200, { ok: true, cancelled });
    }, 'cancel job');

    register('/file', 'GET', async (req, res, url) => {
      const id = url.searchParams.get('job');
      const requestedKind = url.searchParams.get('kind');
      const kind = requestedKind === 'markdown' || requestedKind === 'word' ? requestedKind : 'pdf';
      const artifact = await manager.artifact(id, kind);
      if (!artifact) return sendError(res, 404, 'Artifact is not ready or the job has expired.', 'not-found');
      let bytes;
      try { bytes = await fsp.readFile(artifact.file); } catch { return sendError(res, 404, 'Artifact file is missing.', 'not-found'); }
      const extension = kind === 'markdown' ? 'md' : kind === 'word' ? 'docx' : 'pdf';
      res.writeHead(200, {
        'content-type': artifact.contentType,
        'content-disposition': `attachment; filename="retainpdf-output.${extension}"; filename*=UTF-8''${encodeURIComponent(artifact.downloadName)}`,
        'content-length': bytes.length,
        'cache-control': 'no-store',
      });
      res.end(bytes);
    }, 'download artifact');

    register('/preview', 'GET', async (req, res, url) => {
      const id = url.searchParams.get('job');
      const page = Number(url.searchParams.get('page'));
      const side = url.searchParams.get('side') === 'target' ? 'target' : 'source';
      let png;
      try { png = await manager.preview(id, page, side); } catch (error) { ctx.logger?.warn?.(`dsh-retainpdf preview error: ${error?.message || error}`); }
      if (!png) return sendError(res, 404, 'Preview is not available for this job/page.', 'not-found');
      res.writeHead(200, { 'content-type': 'image/png', 'content-length': png.length, 'cache-control': 'private, max-age=3600' });
      res.end(png);
    }, 'page preview');
  });

  // Abort running jobs, stop pipeline workers and discard temp files on unload.
  ctx.effect(() => () => manager.dispose());
}
