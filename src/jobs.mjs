/**
 * Translation job manager for dsh-RetainPDF.
 *
 * The Host only orchestrates jobs and model requests. PDF parsing, rasterising,
 * PP-OCRv6 inference and PDF rebuilds run in dedicated worker threads so a
 * heavy document never blocks the DSH event loop or freezes its window.
 * Artifacts live in a persistent per-job history directory. Completed jobs
 * survive plugin unload / DSH restart; retention is bounded by age and count.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveTargetLanguage, buildBilingualMarkdown, TARGET_LANGUAGES, listConfiguredModels } from './translator.mjs';
import { ocrTestInfo } from './ocr.mjs';
import { OcrProviderStore } from './ocr-providers.mjs';
import { PipelineWorker } from './worker-client.mjs';
import { runUpstreamPipeline, resolveRuntimeStatus, PLUGIN_ROOT } from './upstream.mjs';
import { normalizeUpstreamOptions } from './options.mjs';

const MAX_UPLOAD_BYTES = 120 * 1024 * 1024;
const MAX_PAGES = 60;
// Widened by default; operators can lower maxParallelJobs for constrained hosts.
const DEFAULT_MAX_RUNNING_JOBS = 16;
const MAX_RUNNING_JOBS_CAP = 256;
const DEFAULT_MAX_PENDING_JOBS = 128;
const MAX_PENDING_JOBS_CAP = 1024;
const DEFAULT_HISTORY_LIMIT = 50;
const HISTORY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const STALE_ROOT_MS = 24 * 60 * 60 * 1000;
const LANG_NAMES = TARGET_LANGUAGES;
const TERMINAL_STATUSES = new Set(['done', 'error', 'cancelled']);
const HISTORY_SCHEMA = 'retainpdf_job_history_v1';

function boundedInt(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

function newJobId() {
  return crypto.randomUUID().replaceAll('-', '').slice(0, 16);
}

export function parsePageSpec(spec, totalPages) {
  const raw = String(spec ?? '').trim().toLowerCase();
  if (!raw || raw === 'all' || raw === '全部') {
    if (totalPages > MAX_PAGES) throw new Error(`PDF has ${totalPages} pages; this plugin supports at most ${MAX_PAGES} pages per job. Use a page range such as 1-${MAX_PAGES}.`);
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set();
  for (const part of raw.split(/[,，;；\s]+/).filter(Boolean)) {
    let m = /^(\d+)\s*[-–—~]\s*(\d+)$/.exec(part);
    if (m) {
      let a = Number(m[1]), b = Number(m[2]);
      if (a > b) [a, b] = [b, a];
      if (a < 1 || a > totalPages) throw new Error(`Page range ${part} is outside the document (1–${totalPages}).`);
      // Treat the upper bound as inclusive of "up to this page": the default
      // 1-3 works naturally on 1- and 2-page documents instead of failing.
      if (b > totalPages) b = totalPages;
      if (b - a + 1 > MAX_PAGES) throw new Error(`A job can process at most ${MAX_PAGES} pages.`);
      for (let p = a; p <= b; p += 1) pages.add(p);
    } else if ((m = /^(\d+)$/.exec(part))) {
      const p = Number(m[1]);
      if (p < 1 || p > totalPages) throw new Error(`Page ${p} is outside the document (1–${totalPages}).`);
      pages.add(p);
    } else {
      throw new Error(`Invalid page specification "${part}". Examples: 1-3, 1,4,7 or all.`);
    }
  }
  if (pages.size === 0) throw new Error('Select at least one page.');
  if (pages.size > MAX_PAGES) throw new Error(`A job can process at most ${MAX_PAGES} pages.`);
  return [...pages].sort((a, b) => a - b);
}

export class JobManager {
  constructor(ctx, config = {}) {
    this.ctx = ctx;
    this.config = config;
    this.jobs = new Map();
    this.previewCache = new Map();
    this.ocrProviders = config.ocrProviderStore || new OcrProviderStore({ config });
    // Persistent local history. Python (PyMuPDF/Typst sidecar) must be able to
    // write here, so keep it under the plugin-local runtime directory rather
    // than the Windows user Temp directory where the sidecar can be denied.
    this.historyRoot = path.resolve(config.historyDir || process.env.RETAINPDF_HISTORY_ROOT || path.join(PLUGIN_ROOT, 'runtime', 'history'));
    this.root = this.historyRoot;
    this.baseRoot = process.env.RETAINPDF_TMP_ROOT || path.join(PLUGIN_ROOT, 'runtime', 'tmp');
    this.maxParallelJobs = boundedInt(config.maxParallelJobs ?? config.maxRunningJobs ?? process.env.RETAINPDF_MAX_PARALLEL_JOBS, DEFAULT_MAX_RUNNING_JOBS, 1, MAX_RUNNING_JOBS_CAP);
    this.maxUnfinishedJobs = boundedInt(config.maxPendingJobs ?? process.env.RETAINPDF_MAX_PENDING_JOBS, DEFAULT_MAX_PENDING_JOBS, this.maxParallelJobs, MAX_PENDING_JOBS_CAP);
    // PDF extraction and local OCR run in isolated child processes. Allow
    // several to start together instead of serializing the whole local phase
    // behind one worker; each child owns its own OCR engine and PDF session.
    this.extractionLimit = boundedInt(
      config.extractionConcurrency ?? config.localWorkers ?? process.env.RETAINPDF_EXTRACTION_WORKERS,
      Math.min(4, this.maxParallelJobs), 1, 32,
    );
    this.extractionActive = 0;
    this.extractionWaiters = new Set();
    this.maxHistoryJobs = boundedInt(config.maxHistoryJobs, DEFAULT_HISTORY_LIMIT, 1, 500);
    this.historyTtlMs = boundedInt(config.historyTtlHours, 30 * 24, 1, 24 * 365) * 60 * 60 * 1000;
    this.queue = [];
    this.activeJobs = 0;
    this.running = new Map();
    this.localWorkerTail = Promise.resolve();
    this.localWorkerBusy = false;
    this.localWorkerQueue = 0;
    this.localWorker = null;
    this.localWorkerJob = null;
    this.disposed = false;
    this.ready = (async () => {
      await fsp.mkdir(this.historyRoot, { recursive: true });
      await this.cleanupStaleRoots();
      await this.loadHistory();
    })();
  }

  async cleanupStaleRoots() {
    // v2.1 and earlier kept transient jobs in runtime/tmp/<pid>-<random>.
    // Remove only stale legacy temp roots; persistent history is elsewhere.
    try {
      const entries = await fsp.readdir(this.baseRoot, { withFileTypes: true });
      const now = Date.now();
      if (path.resolve(this.baseRoot) === path.resolve(this.historyRoot)) return;
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name === path.basename(this.historyRoot)) continue;
        const candidate = path.join(this.baseRoot, entry.name);
        try {
          const stat = await fsp.stat(candidate);
          if (now - stat.mtimeMs > STALE_ROOT_MS) await fsp.rm(candidate, { recursive: true, force: true });
        } catch {}
      }
    } catch {}
  }

  async loadHistory() {
    const loaded = [];
    let entries = [];
    try { entries = await fsp.readdir(this.historyRoot, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const id = entry.name;
      if (!/^[a-f0-9]{16}$/i.test(id)) continue;
      const dir = path.join(this.historyRoot, id);
      let meta;
      try { meta = JSON.parse(await fsp.readFile(path.join(dir, 'meta.json'), 'utf8')); } catch { continue; }
      if (!meta || meta.schema !== HISTORY_SCHEMA || meta.id !== id || typeof meta.filename !== 'string') continue;
      const status = TERMINAL_STATUSES.has(meta.status) ? meta.status : 'running';
      const job = {
        id, dir, inputFile: path.join(dir, 'input.pdf'), filename: sanitizeFilename(meta.filename),
        status,
        createdAt: Number(meta.createdAt) || Date.now(),
        updatedAt: Number(meta.updatedAt) || Date.now(),
        completedAt: Number(meta.completedAt) || null,
        controller: new AbortController(),
        options: meta.options && typeof meta.options === 'object' ? meta.options : { targetLanguage: 'auto', provider: meta.selection?.provider || '', model: meta.selection?.model || '', pages: meta.pagesSpec || '1-3', mode: meta.mode || 'auto', glossary: '', ...normalizeUpstreamOptions({}) },
        pagesSpec: meta.pagesSpec || '1-3',
        mode: ['auto', 'force', 'off'].includes(meta.mode) ? meta.mode : 'auto',
        requestedTarget: meta.requestedTarget || 'auto',
        resolvedTarget: meta.resolvedTarget || null,
        selection: { provider: meta.selection?.provider || '', model: meta.selection?.model || '' },
        progress: meta.progress && typeof meta.progress === 'object' ? meta.progress : { overall: 0, stage: 'queued', stageProgress: 0, message: '', currentPage: 0, totalPages: 0, doneBlocks: 0, totalBlocks: 0 },
        layouts: Array.isArray(meta.layouts) ? meta.layouts : [],
        warnings: Array.isArray(meta.warnings) ? meta.warnings : [],
        stats: meta.stats || null,
        tokenUsage: meta.tokenUsage || meta.stats?.tokenUsage || null,
        error: meta.error || null,
        outputFile: null, markdownFile: null, wordFile: null,
        historyLoaded: true,
      };
      const artifacts = meta.artifacts && typeof meta.artifacts === 'object' ? meta.artifacts : {};
      const artifactPath = (name) => {
        if (!name || typeof name !== 'string') return '';
        const target = path.resolve(dir, name);
        return target.startsWith(dir + path.sep) ? target : '';
      };
      if (job.status === 'done') {
        const pdf = artifactPath(artifacts.pdf || 'translated.pdf');
        const pdfOk = pdf && (await fsp.stat(pdf).then((s) => s.isFile() && s.size > 0).catch(() => false));
        if (!pdfOk) {
          job.status = 'error';
          job.error = '历史任务的译文 PDF 已丢失或损坏，无法再次下载。';
          job.completedAt = Date.now();
          job.updatedAt = Date.now();
          job.progress = { ...job.progress, overall: Math.min(100, job.progress.overall || 0), stage: 'error', message: job.error };
        } else {
          job.outputFile = pdf;
          const md = artifactPath(artifacts.markdown || 'bilingual.md');
          const mdOk = md && (await fsp.stat(md).then((s) => s.isFile() && s.size > 0).catch(() => false));
          if (mdOk) job.markdownFile = md;
          else if (job.layouts.length) {
            try {
              const markdown = buildBilingualMarkdown({ docName: job.filename, pages: job.layouts, targetCode: job.resolvedTarget || 'zh-CN', modelLabel: `${job.selection.provider}/${job.selection.model}` });
              await fsp.writeFile(path.join(dir, 'bilingual.md'), markdown, 'utf8');
              job.markdownFile = path.join(dir, 'bilingual.md');
            } catch {}
          }
          const word = artifactPath(artifacts.word || 'translated.docx');
          if (word && await fsp.stat(word).then((s) => s.isFile() && s.size > 0).catch(() => false)) job.wordFile = word;
          job.stats = job.stats || {};
          if (job.stats) job.stats.hasWord = Boolean(job.wordFile);
        }
      } else if (!TERMINAL_STATUSES.has(meta.status)) {
        job.status = 'error';
        job.error = '上次任务在插件重载或 DSH 重启时中断，未生成可下载产物；请重新上传后再试。';
        job.completedAt = Date.now();
        job.updatedAt = Date.now();
        job.progress = { ...job.progress, stage: 'error', message: job.error };
        await fsp.rm(path.join(dir, 'upstream-job'), { recursive: true, force: true }).catch(() => {});
        await fsp.rm(path.join(dir, 'upstream-error.log'), { force: true }).catch(() => {});
      }
      loaded.push(job);
      await this.persistJob(job).catch(() => {});
    }
    loaded.sort((a, b) => a.createdAt - b.createdAt);
    for (const job of loaded) this.jobs.set(job.id, job);
    await this.evictOldJobs();
  }

  serializeJob(job) {
    const artifact = (file) => {
      if (!file) return null;
      const rel = path.relative(job.dir, file);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
      return rel.split(path.sep).join('/');
    };
    const terminal = TERMINAL_STATUSES.has(job.status);
    return {
      schema: HISTORY_SCHEMA,
      pluginVersion: this.config.version || '2.5.0',
      id: job.id,
      filename: job.filename,
      status: job.status,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      completedAt: job.completedAt || (terminal ? job.updatedAt : null),
      error: job.error || null,
      warnings: job.warnings || [],
      selection: job.selection,
      requestedTarget: job.requestedTarget,
      resolvedTarget: job.resolvedTarget || null,
      mode: job.mode,
      pagesSpec: job.pagesSpec,
      options: job.options,
      progress: job.progress,
      stats: job.stats || null,
      tokenUsage: job.tokenUsage || job.stats?.tokenUsage || null,
      // Only completed jobs expose page/block data to the historical viewer.
      layouts: job.status === 'done' ? (job.layouts || []).map((layout) => ({
        pageNumber: layout.pageNumber, usedOcr: Boolean(layout.usedOcr), width: layout.width, height: layout.height,
        blocks: (layout.blocks || []).map((block) => ({ id: block.id, kind: block.kind, text: block.text, translation: block.translation || '' })),
      })) : [],
      artifacts: terminal ? { pdf: artifact(job.outputFile), markdown: artifact(job.markdownFile), word: artifact(job.wordFile) } : {},
    };
  }

  async persistJob(job) {
    if (!job?.dir || !job?.id) return;
    const target = path.join(job.dir, 'meta.json');
    const tmp = `${target}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    try {
      await fsp.writeFile(tmp, JSON.stringify(this.serializeJob(job)), 'utf8');
      await fsp.rename(tmp, target);
    } catch (error) {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      this.ctx?.logger?.warn?.(`dsh-retainpdf history persist failed: ${error?.message || error}`);
    }
  }

  async health() {
    let ocr = { detReady: false, recReady: false, detDir: '', recDir: '' };
    try {
      const local = await ocrTestInfo({ detDir: this.config.ocrDetDir, recDir: this.config.ocrRecDir });
      const provider = this.ocrProviders.health();
      const label = this.ocrProviders.label(provider.id, provider.values);
      ocr = { ...local, detReady: provider.id === 'builtin' ? local.detReady : provider.ready, recReady: provider.id === 'builtin' ? local.recReady : provider.ready, localReady: Boolean(local.detReady && local.recReady), provider: provider.id, providerName: provider.name, providerLabel: label, profileName: label, ocrProfileName: label };
    } catch {}
    const models = await listConfiguredModels(this.ctx, null);
    let upstream = { ready: false, checks: {} };
    try {
      const runtime = await resolveRuntimeStatus();
      upstream = { ready: runtime.ready, checks: runtime.checks };
    } catch {}
    return {
      ok: true,
      service: 'dsh-retainpdf',
      version: this.config.version || '2.5.0',
      ocr,
      ocrProviders: { activeId: this.ocrProviders.activeProvider, activeName: this.ocrProviders.definition(this.ocrProviders.activeProvider)?.name || '', items: this.ocrProviders.catalog().providers.map((p) => ({ id: p.id, name: p.name, ready: p.ready, kind: p.kind })) },
      upstream,
      modelsAvailable: models.available,
      modelCount: models.models.length,
      maxUploadBytes: MAX_UPLOAD_BYTES,
      maxPages: MAX_PAGES,
      maxParallelJobs: this.maxParallelJobs,
      maxUnfinishedJobs: this.maxUnfinishedJobs,
      maxHistoryJobs: this.maxHistoryJobs,
    };
  }

  publicJob(job) {
    return {
      id: job.id,
      filename: job.filename,
      status: job.status,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      completedAt: job.completedAt || null,
      error: job.error || null,
      warnings: job.warnings || [],
      selection: job.selection,
      requestedTarget: job.requestedTarget,
      targetLanguage: job.resolvedTarget || job.requestedTarget || job.options?.targetLanguage || 'auto',
      targetLabel: LANG_NAMES[job.resolvedTarget || job.requestedTarget] || '',
      mode: job.mode,
      pagesRequested: job.pagesSpec,
      progress: job.progress,
      stats: job.stats || null,
      resultReady: job.status === 'done',
      queuePosition: job.status === 'queued' && this.queue.indexOf(job) >= 0 ? this.queue.indexOf(job) + 1 : null,
      ocrProviderId: job.options?.ocrProvider || null,
      ocrProviderName: job.stats?.ocrProviderName || job.options?.ocrProviderLabel || null,
      source: job.options?.source || 'ui',
      tokenUsage: job.tokenUsage || job.stats?.tokenUsage || null,
    };
  }

  async listJobs() {
    await this.ready;
    const rank = (status) => (status === 'queued' ? 1 : TERMINAL_STATUSES.has(status) ? 2 : 0);
    return [...this.jobs.values()]
      .map((job) => this.publicJob(job))
      .sort((a, b) => rank(a.status) - rank(b.status) || (rank(a.status) === 2 ? b.updatedAt - a.updatedAt : a.createdAt - b.createdAt));
  }

  result(job) {
    if (job.status !== 'done') return null;
    const base = `/plugins/dsh-retainpdf`;
    return {
      ...this.publicJob(job),
      model: job.selection,
      pages: job.layouts.map((layout) => ({
        pageNumber: layout.pageNumber,
        usedOcr: layout.usedOcr,
        width: layout.width,
        height: layout.height,
        sourceImageUrl: `${base}/preview?job=${job.id}&page=${layout.pageNumber}&side=source`,
        translatedImageUrl: `${base}/preview?job=${job.id}&page=${layout.pageNumber}&side=target`,
        blocks: layout.blocks.map((b) => ({
          id: b.id,
          kind: b.kind,
          text: b.text,
          translation: b.translation || '',
        })),
      })),
      downloads: {
        ...(job.outputFile ? { pdf: `${base}/file?job=${job.id}&kind=pdf` } : {}),
        ...(job.markdownFile ? { markdown: `${base}/file?job=${job.id}&kind=markdown` } : {}),
        ...(job.wordFile ? { word: `${base}/file?job=${job.id}&kind=word` } : {}),
      },
      stats: job.stats,
      warnings: job.warnings || [],
    };
  }

  async createFromBytes(bytes, meta = {}) {
    if (!bytes || bytes.length === 0) throw new Error('The PDF file is empty.');
    if (bytes.length > MAX_UPLOAD_BYTES) throw new Error(`PDF is larger than ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`);
    // %PDF may be preceded by junk bytes in a few producers; accept within the
    // first 1 KiB and otherwise reject before writing anything to disk.
    const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 1024)).toString('latin1');
    if (!head.includes('%PDF-')) throw new Error('This file is not a valid PDF (missing %PDF header).');
    const unfinished = [...this.jobs.values()].filter((j) => !['done', 'error', 'cancelled'].includes(j.status)).length;
    if (unfinished >= this.maxUnfinishedJobs) {
      throw Object.assign(new Error(`当前已有 ${unfinished} 个翻译任务在运行或排队（最多 ${this.maxUnfinishedJobs} 个），请等待现有任务完成后再试。`), { status: 429, code: 'busy' });
    }
    await this.ready;
    if (this.disposed) throw Object.assign(new Error('RetainPDF 插件正在卸载。'), { status: 503 });
    const id = newJobId();
    const dir = path.join(this.root, id);
    await fsp.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'input.pdf');
    await fsp.writeFile(file, bytes);
    const filename = sanitizeFilename(meta.filename || 'document.pdf');
    const controller = new AbortController();
    const job = {
      id, dir, inputFile: file, filename,
      status: 'queued', createdAt: Date.now(), updatedAt: Date.now(),
      controller,
      options: {
        targetLanguage: meta.targetLanguage || 'auto',
        provider: meta.provider || '',
        model: meta.model || '',
        pages: meta.pages || '1-3',
        mode: ['auto', 'force', 'off'].includes(meta.mode) ? meta.mode : 'auto',
        glossary: String(meta.glossary || '').slice(0, 8000),
        ocrProvider: String(meta.ocrProvider || '').slice(0, 64),
        source: meta.source === 'agent-tool' ? 'agent-tool' : 'ui',
        sessionId: meta.sessionId || '',
        ...normalizeUpstreamOptions(meta),
      },
      pagesSpec: meta.pages || '1-3',
      mode: ['auto', 'force', 'off'].includes(meta.mode) ? meta.mode : 'auto',
      requestedTarget: meta.targetLanguage || 'auto',
      resolvedTarget: null,
      selection: { provider: meta.provider || '', model: meta.model || '' },
      progress: { overall: 0, stage: 'queued', stageProgress: 0, message: '任务已创建，等待处理…', currentPage: 0, totalPages: 0, doneBlocks: 0, totalBlocks: 0 },
      layouts: [],
      warnings: [],
      stats: null,
      error: null,
      completedAt: null,
      outputFile: null,
      markdownFile: null,
      wordFile: null,
    };
    this.jobs.set(id, job);
    await this.persistJob(job);
    // Resolve/validate the model before doing expensive OCR work.
    try {
      const provider = this.ocrProviders.resolve(job.options.ocrProvider || '');
      job.options.ocrProvider = provider.providerId;
      job.options.ocrProviderLabel = provider.label;
      job.options.ocrOptions = provider.options;
      job.ocrProvider = provider;
      await this.persistJob(job);
      if (!job.selection.provider || !job.selection.model) {
        const models = await listConfiguredModels(this.ctx, meta.sessionId);
        if (models.default) job.selection = { provider: models.default.provider, model: models.default.model };
        else throw new Error('No model is configured in DeepSeek Harness. Configure a model first.');
      }
    } catch (error) {
      job.status = 'error'; job.error = error.message; job.updatedAt = Date.now();
      job.completedAt = job.updatedAt;
      job.progress.message = error.message;
      job.progress.stage = 'error';
      await this.persistJob(job);
      this.evictOldJobs();
      return job;
    }
    // Queue jobs so OCR never competes with itself for CPU and memory.
    this.queue.push(job);
    this.pumpQueue();
    this.evictOldJobs();
    return job;
  }

  pumpQueue() {
    if (this.disposed) return;
    while (this.activeJobs < this.maxParallelJobs && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job || job.status !== 'queued' || job.controller.signal.aborted) continue;
      this.activeJobs += 1;
      const tracked = this.run(job).catch(() => {}).finally(() => {
        this.running.delete(job.id);
        this.activeJobs -= 1;
        this.pumpQueue();
        void this.evictOldJobs();
      });
      this.running.set(job.id, tracked);
    }
  }

  async dispose() {
    this.disposed = true;
    this.queue = [];
    const interrupted = [];
    for (const job of this.jobs.values()) {
      if (job.status === 'queued') {
        job.status = 'error';
        job.error = '任务在插件重载或 DSH 重启时中断，尚未开始执行；请重新上传后再试。';
        job.updatedAt = Date.now();
        job.completedAt = job.updatedAt;
        job.progress = { ...job.progress, stage: 'error', message: job.error };
        interrupted.push(job);
      }
      try { job.controller.abort(); } catch {}
      if (job.worker) job.worker.cancel().catch(() => {});
    }
    await Promise.allSettled([...this.running.values()]);
    for (const job of interrupted) await this.persistJob(job).catch(() => {});
    const localWorker = this.localWorker;
    this.localWorker = null;
    this.localWorkerJob = null;
    if (localWorker) await localWorker.close().catch(() => {});
    this.previewCache.clear();
    // Deliberately keep this.jobs and the persistent history directories so a
    // reloaded plugin can list completed tasks and interrupted jobs.
  }

  async createFromPath(filePath, meta = {}) {
    if (!filePath || typeof filePath !== 'string' || !/\.pdf$/i.test(filePath)) throw new Error('A path to a .pdf file is required.');
    const resolved = path.resolve(filePath);
    const stat = await fsp.stat(resolved);
    if (!stat.isFile()) throw new Error('Not a regular PDF file.');
    if (stat.size > MAX_UPLOAD_BYTES) throw new Error(`PDF is larger than ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`);
    const bytes = await fsp.readFile(resolved);
    return this.createFromBytes(new Uint8Array(bytes), { ...meta, filename: meta.filename || path.basename(filePath) });
  }

  async cancel(id) {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (['done', 'error', 'cancelled'].includes(job.status)) return false;
    job.controller.abort();
    if (job.worker) job.worker.cancel().catch(() => {});
    job.status = 'cancelled';
    job.updatedAt = Date.now();
    job.completedAt = job.updatedAt;
    job.progress.stage = 'cancelled';
    job.progress.message = '已取消';
    await this.persistJob(job);
    this.evictOldJobs();
    return true;
  }

  async deleteJob(id) {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (!TERMINAL_STATUSES.has(job.status) || this.running.has(job.id)) {
      throw Object.assign(new Error('进行中或排队的任务请先取消，再删除历史记录。'), { status: 409, code: 'active' });
    }
    this.jobs.delete(id);
    for (const key of [...this.previewCache.keys()]) if (key.startsWith(`${id}:`)) this.previewCache.delete(key);
    const target = path.resolve(job.dir);
    if (target.startsWith(this.historyRoot + path.sep)) await fsp.rm(target, { recursive: true, force: true });
    return true;
  }

  async clearHistory() {
    await this.ready;
    const removable = [...this.jobs.values()].filter((job) => TERMINAL_STATUSES.has(job.status));
    let removed = 0;
    for (const job of removable) {
      if (await this.deleteJob(job.id)) removed += 1;
    }
    return removed;
  }

  setProgress(job, patch) {
    job.progress = { ...job.progress, ...patch };
    job.updatedAt = Date.now();
  }

  /**
   * Native canvas/ONNX worker threads are intentionally serialized. Multiple
   * translation pipelines still run concurrently: this gate covers only the
   * short local extraction (or preview rendering) phase, then releases before
   * upstream translation/rendering begins. Concurrent worker-thread teardown
   * of @napi-rs/canvas can otherwise access-violate the Host process.
   */
  async withLocalWorker(task, signal = null) {
    const previous = this.localWorkerTail;
    let release;
    this.localWorkerTail = new Promise((resolve) => { release = resolve; });
    this.localWorkerQueue += 1;
    this.localWorkerBusy = true;
    try {
      await previous;
      if (this.disposed || signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return await task();
    } finally {
      this.localWorkerBusy = false;
      release();
    }
  }

  /**
   * Counting gate for parallel local extraction. Each admitted job gets its
   * own isolated PipelineWorker child process, so OCR/PDF.js work can overlap
   * without sharing a PDF session or native OCR engine. Preview rendering
   * continues to use the single persistent withLocalWorker() preview worker.
   */
  async withExtractionSlot(task, signal = null) {
    const aborted = () => this.disposed || signal?.aborted;
    if (aborted()) throw new DOMException('Aborted', 'AbortError');
    while (this.extractionActive >= this.extractionLimit) {
      await new Promise((resolve, reject) => {
        const wake = () => { cleanup(); resolve(); };
        const onAbort = () => { cleanup(); reject(new DOMException('Aborted', 'AbortError')); };
        const cleanup = () => {
          this.extractionWaiters.delete(wake);
          signal?.removeEventListener('abort', onAbort);
        };
        this.extractionWaiters.add(wake);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
      if (aborted()) throw new DOMException('Aborted', 'AbortError');
    }
    this.extractionActive += 1;
    try {
      return await task();
    } finally {
      this.extractionActive -= 1;
      for (const wake of [...this.extractionWaiters]) wake();
    }
  }

  async extractJob(job, signal, checkAbort) {
    const worker = new PipelineWorker({
      onEvent: (message) => {
        if (message?.event !== 'ocr-step') return;
        if (signal.aborted || TERMINAL_STATUSES.has(job.status)) return;
        const label = {
          'loading-runtime': '加载 ONNX Runtime',
          'loading-detector': '加载 PP-OCRv6 检测模型',
          'loading-recognizer': '加载 PP-OCRv6 识别模型',
          ready: 'OCR 模型就绪',
        }[message.step] || message.step;
        this.setProgress(job, { message: `第 ${message.pageNumber} 页：${label}` });
      },
    });
    job.status = 'extracting';
    this.setProgress(job, { overall: 2, stage: 'extracting', stageProgress: 0, message: '正在解析 PDF 版面…' });
    void this.persistJob(job);
    try {
      job.worker = worker;
      const opened = await worker.request('open', { file: job.inputFile });
      checkAbort();
      const pageNumbers = parsePageSpec(job.options.pages, opened.numPages);
      job.totalPagesAll = opened.numPages;
      if (job.ocrProvider?.kind !== 'bundled') {
        this.setProgress(job, { totalPages: pageNumbers.length, currentPage: 0, message: `已选 ${pageNumbers.length} 页，将交由原版 ${job.ocrProvider.providerName} 云端 OCR 驱动处理，再翻译排版…` });
        return pageNumbers;
      }
      this.setProgress(job, { totalPages: pageNumbers.length, currentPage: 0, message: `共 ${opened.numPages} 页，本次处理 ${pageNumbers.length} 页` });
      for (let i = 0; i < pageNumbers.length; i += 1) {
        checkAbort();
        const pageNumber = pageNumbers[i];
        this.setProgress(job, { overall: 2 + Math.round((i / pageNumbers.length) * 25), stageProgress: i / pageNumbers.length, currentPage: pageNumber, message: `正在分析第 ${pageNumber} 页${job.mode === 'force' ? '（OCR）' : ''}…` });
        const layout = await worker.request('extractPage', {
          pageNumber,
          mode: job.mode,
          ocr: { detDir: this.config.ocrDetDir, recDir: this.config.ocrRecDir },
          ocrScale: this.config.ocrScale,
        });
        checkAbort();
        if (layout.blocks.length === 0 && !layout.readable) {
          job.warnings.push(`第 ${pageNumber} 页没有检测到可翻译文本，已保留原样。`);
        } else {
          job.layouts.push(layout);
        }
      }
      return pageNumbers;
    } finally {
      if (job.worker === worker) job.worker = null;
      // Close this job-owned child even on errors/cancel so its OCR models and
      // PDF document are released while other extraction slots keep running.
      await worker.close().catch(() => {});
    }
  }

  ensureLocalWorker() {
    if (!this.localWorker || this.localWorker.stopped) {
      this.localWorker = new PipelineWorker({
        onEvent: (message) => {
          if (message?.event !== 'ocr-step') return;
          const job = this.localWorkerJob;
          const signal = job?.controller?.signal;
          if (!job || signal?.aborted || TERMINAL_STATUSES.has(job.status)) return;
          const label = {
            'loading-runtime': '加载 ONNX Runtime',
            'loading-detector': '加载 PP-OCRv6 检测模型',
            'loading-recognizer': '加载 PP-OCRv6 识别模型',
            ready: 'OCR 模型就绪',
          }[message.step] || message.step;
          this.setProgress(job, { message: `第 ${message.pageNumber} 页：${label}` });
        },
      });
    }
    return this.localWorker;
  }

  async run(job) {
    const signal = job.controller.signal;
    const checkAbort = () => { if (signal.aborted) throw new DOMException('Aborted', 'AbortError'); };
    try {
      job.status = 'extracting';
      if (this.extractionActive >= this.extractionLimit) {
        this.setProgress(job, { overall: 1, stage: 'extracting', stageProgress: 0, message: `本地 OCR/版面识别已达并发上限（${this.extractionLimit}），等待中…` });
      }
      const pageNumbers = await this.withExtractionSlot(() => this.extractJob(job, signal, checkAbort), signal);
      job.cloudPageNumbers = pageNumbers;
      const allBlocks = job.layouts.flatMap((p) => p.blocks);
      const totalBlocks = allBlocks.length;
      const cloudOcr = job.ocrProvider?.kind !== 'bundled';
      if (totalBlocks === 0 && !cloudOcr) throw new Error('No translatable text was found on the selected pages. Try OCR mode for scanned pages or check the page range.');
      let target = cloudOcr ? (job.requestedTarget === 'auto' ? 'zh-CN' : job.requestedTarget) : resolveTargetLanguage(job.requestedTarget, allBlocks);
      job.resolvedTarget = target;
      job.status = 'translating';
      void this.persistJob(job);
      if (target !== 'zh-CN') {
        throw new Error('原版 RetainPDF 翻译引擎当前固定生成简体中文；请将目标语言设为“自动检测”或“简体中文”。');
      }
      this.setProgress(job, { overall: 28, stage: 'translating', stageProgress: 0, totalBlocks, doneBlocks: 0, message: cloudOcr ? `正在通过原版 ${job.ocrProvider.providerName} OCR 驱动解析所选页面…` : `共 ${totalBlocks} 个文本块，正在使用${job.selection.provider}/${job.selection.model}调用原版 RetainPDF 翻译引擎…` });
      const result = await runUpstreamPipeline({
        ctx: this.ctx,
      selection: job.selection,
        layouts: job.layouts,
        originalFile: job.inputFile,
        pages: pageNumbers,
        docName: job.filename,
        pageNumbers: cloudOcr ? pageNumbers : job.layouts.map((p) => p.pageNumber),
        jobDir: job.dir,
        targetLanguage: target,
        glossary: job.options.glossary,
        upstreamOptions: { translation: job.options.translation, render: job.options.render },
        cloudOcr: cloudOcr ? { provider: job.ocrProvider.providerId, options: job.options.ocrOptions || {}, credential: this.ocrProviders.credentialFor(job.ocrProvider.providerId) } : null,
        modelLabel: `${job.selection.provider}/${job.selection.model}`,
        signal,
        onProgress: (event) => {
          if (signal.aborted) return;
          if (event.stage === 'translating') {
            const ratio = Math.max(0, Math.min(1, Number(event.progress) || 0));
            this.setProgress(job, { overall: 28 + Math.round(ratio * 58), stage: 'translating', stageProgress: ratio, message: event.message || '原版 RetainPDF 翻译引擎处理中…' });
          } else if (event.stage === 'rendering') {
            const ratio = Math.max(0, Math.min(1, Number(event.progress) || 0));
            job.status = 'rendering';
            this.setProgress(job, { overall: Math.min(96, 86 + Math.round(ratio * 10)), stage: 'rendering', stageProgress: ratio, message: event.message || '原版 RetainPDF 排版渲染中…' });
          }
        },
      });
      checkAbort();
      const translationWarnings = [];
      const pageTranslations = result.translations || {};
      let translatedBlocks = 0;
      for (const layout of job.layouts) {
        const map = pageTranslations[String(layout.pageNumber)] || {};
        for (const block of layout.blocks) {
          const translated = map[block.id];
          if (typeof translated === 'string' && translated.trim()) {
            block.translation = translated.trim();
            translatedBlocks += 1;
          } else {
            block.translation = block.text;
            translationWarnings.push(`第 ${layout.pageNumber} 页 ${block.id}：原版引擎未返回译文，已保留原文`);
          }
        }
      }
      job.warnings.push(...translationWarnings);
      const outputFile = result.outputFile || path.join(job.dir, 'translated.pdf');
      const fit = result.fitSummary || {};
      const outputBytes = (await fsp.stat(outputFile)).size;
      job.outputFile = outputFile;
      const wordFile = result.wordFile || '';
      if (wordFile && wordFile.toLowerCase().endsWith('.docx')) {
        try {
          const wordStat = await fsp.stat(wordFile);
          if (wordStat.isFile() && wordStat.size > 0) job.wordFile = wordFile;
        } catch {}
      }
      if (!job.wordFile && (result.wordError || result.wordFile)) {
        job.warnings.push(`原版 Word 导出未生成：${String(result.wordError || '文件不存在').slice(0, 300)}`);
      }
      const markdown = buildBilingualMarkdown({ docName: job.filename, pages: job.layouts, targetCode: target, modelLabel: `${job.selection.provider}/${job.selection.model}` });
      const markdownFile = path.join(job.dir, 'bilingual.md');
      await fsp.writeFile(markdownFile, markdown, 'utf8');
      job.markdownFile = markdownFile;
      if (Number(fit.overflow_blocks) > 0) {
        job.warnings.push(`原版排版引擎报告 ${fit.overflow_blocks} 个文本块仍有溢出，建议缩小页数范围或检查超长段落。`);
      }
      if (result.requestedRefine && result.requestedRefine !== 'off' && !result.refineSummary?.mode) {
        job.warnings.push(`已请求原版精修（${result.requestedRefine}），但本次未生成精修报告；详情见插件日志，译文已按原版流程渲染。`);
      }
      job.stats = {
        pages: cloudOcr ? pageNumbers.length : job.layouts.length,
        totalPagesInDocument: job.totalPagesAll || job.layouts.length,
        totalBlocks: cloudOcr ? Number(result.upstreamTranslatedItems || result.translatedBlocks || 0) : totalBlocks,
        translatedBlocks: cloudOcr ? Number(result.translatedBlocks || result.upstreamTranslatedItems || 0) : translatedBlocks,
        warnings: job.warnings.length,
        ocrPages: cloudOcr ? pageNumbers : job.layouts.filter((p) => p.usedOcr).map((p) => p.pageNumber),
        usedCloudOcr: cloudOcr,
        ocrProviderId: job.options.ocrProvider || null,
        ocrProviderName: job.options.ocrProviderLabel || job.options.ocrProvider || null,
        tokenUsage: result.tokenUsage || { inputTokens: 0, outputTokens: 0, totalTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, requests: 0 },
        linesDrawn: Number(fit.measured_blocks ?? fit.blocks ?? totalBlocks),
        shrunkBlocks: Number(fit.shrunk_blocks || 0),
        truncatedBlocks: Number(fit.emergency_blocks || 0),
        skippedBlocks: Number(fit.overflow_blocks || 0),
        outputBytes,
        markdownBytes: Buffer.byteLength(markdown, 'utf8'),
        wordBytes: job.wordFile ? (await fsp.stat(job.wordFile)).size : 0,
        hasWord: Boolean(job.wordFile),
        elapsedMs: Date.now() - job.createdAt,
        targetLanguage: target,
        model: job.selection,
        upstreamEngine: `${result.requestedEngine === 'agent' ? 'retainpdf-translation-agent' : 'retainpdf-translation-classic'} + retainpdf-pipeline.render`,
        upstreamRuntime: result.renderedPdf ? 'pinned f358e606' : 'unknown',
        translationMode: result.requestedTranslationMode || 'fast',
        preparation: result.requestedPreparation || 'off',
        refineMode: result.requestedRefine || 'off',
        refineSummary: result.refineSummary || null,
        renderEngine: result.requestedRenderEngine || 'typst',
        tablesMode: result.requestedTables || 'keep',
        tablesSummary: result.tablesSummary || null,
        tocMode: result.requestedToc || 'agent',
      };
      job.tokenUsage = job.stats.tokenUsage;
      job.status = 'done';
      job.updatedAt = Date.now();
      job.completedAt = job.updatedAt;
      this.setProgress(job, { overall: 100, stage: 'done', stageProgress: 1, message: `原版 RetainPDF 翻译完成：${translatedBlocks}/${totalBlocks} 个文本块 · ${job.stats.elapsedMs / 1000 < 1 ? '<1' : Math.round(job.stats.elapsedMs / 1000)} 秒` });
    } catch (error) {
      job.completedAt = Date.now();
      if (error?.tokenUsage) job.tokenUsage = error.tokenUsage;
      if (this.disposed) {
        job.status = 'error';
        job.error = '任务在插件重载或 DSH 重启时中断，未生成可下载产物；请重新上传后再试。';
        job.progress.stage = 'error';
        job.progress.message = job.error;
      } else if (signal.aborted || error?.name === 'AbortError') {
        job.status = 'cancelled';
        job.error = null;
        job.progress.message = '已取消';
      } else {
        job.status = 'error';
        job.error = friendlyError(error);
        job.progress.stage = 'error';
        job.progress.message = job.error;
        this.ctx?.logger?.warn?.(`dsh-retainpdf job ${job.id} failed: ${error?.stack || error}`);
      }
      job.updatedAt = Date.now();
    } finally {
      job.updatedAt = Date.now();
      if (!job.completedAt) job.completedAt = job.updatedAt;
      await this.persistJob(job).catch(() => {});
      this.evictOldJobs();
    }
  }

  async artifact(id, kind) {
    const job = this.jobs.get(id);
    if (!job || job.status !== 'done') return null;
    const isMarkdown = kind === 'markdown';
    const isWord = kind === 'word';
    const file = isMarkdown ? job.markdownFile : isWord ? job.wordFile : job.outputFile;
    if (!file) return null;
    const baseName = job.filename.replace(/\.pdf$/i, '');
    if (isMarkdown) return { file, downloadName: `${baseName}-bilingual.md`, contentType: 'text/markdown; charset=utf-8' };
    if (isWord) return { file, downloadName: `${baseName}-retainpdf-${job.resolvedTarget}.docx`, contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    return { file, downloadName: `${baseName}-retainpdf-${job.resolvedTarget}.pdf`, contentType: 'application/pdf' };
  }

  async preview(id, page, side) {
    const job = this.jobs.get(id);
    if (!job || job.status !== 'done') return null;
    if (!Number.isInteger(page) || page < 1) return null;
    if (!job.layouts.some((p) => p.pageNumber === page)) return null;
    const key = `${id}:${side}:${page}`;
    if (this.previewCache.has(key)) return this.previewCache.get(key);
    const file = side === 'target' ? job.outputFile : job.inputFile;
    if (!file) return null;
    let png;
    try {
      const rendered = await this.withLocalWorker(async () => {
        const worker = this.ensureLocalWorker();
        return worker.request('renderPng', { file, pageNumber: page, scale: 1.5 });
      });
      png = Buffer.from(rendered.png);
    } catch (error) {
      if (error?.name === 'AbortError' || this.disposed) return null;
      throw error;
    }
    if (!this.jobs.has(id) || job.status !== 'done') return null;
    this.previewCache.set(key, png);
    if (this.previewCache.size > 48) this.previewCache.delete(this.previewCache.keys().next().value);
    return png;
  }

  async evictOldJobs() {
    const now = Date.now();
    const finished = [...this.jobs.values()]
      .filter((j) => TERMINAL_STATUSES.has(j.status) && !this.running.has(j.id))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const remove = async (job) => {
      if (this.running.has(job.id) || !TERMINAL_STATUSES.has(job.status)) return;
      this.jobs.delete(job.id);
      for (const key of [...this.previewCache.keys()]) if (key.startsWith(`${job.id}:`)) this.previewCache.delete(key);
      const target = path.resolve(job.dir);
      if (target.startsWith(this.historyRoot + path.sep)) await fsp.rm(target, { recursive: true, force: true }).catch(() => {});
    };
    for (let i = 0; i < finished.length; i += 1) {
      const job = finished[i];
      if (now - job.updatedAt > this.historyTtlMs || i >= this.maxHistoryJobs) await remove(job);
    }
  }
}

function sanitizeFilename(name) {
  const base = path.basename(String(name || 'document.pdf')).replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').trim() || 'document.pdf';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

function friendlyError(error) {
  const msg = String(error?.message || error || 'Unknown error');
  if (error?.code === 'UNSUPPORTED_PAGE_GEOMETRY' || /\/Rotate value/i.test(msg)) return '该 PDF 页面带有旋转（/Rotate 非 0），当前版本还不能安全回填译文。请先用 PDF 工具将页面旋转规范化后再试（原文件未被修改）。';
  if (/supports at most \d+ pages per job|can process at most \d+ pages/i.test(msg)) return `所选页码超过单任务上限 ${MAX_PAGES} 页。请分段翻译，例如 1-${MAX_PAGES}、${MAX_PAGES + 1}-${MAX_PAGES * 2}；原文件未被修改。`;
  if (/MAX_TOKENS/i.test(msg)) return '模型输出被截断，未能返回完整译文。请减少单次翻译页数，或换用输出上限更大的模型。';
  if (error?.code === 'TIMEOUT' || /^TIMEOUT:/i.test(msg)) return '翻译模型响应超时，请稍后重试或换用其他已配置模型。';
  if (/RATE_LIMIT/i.test(msg)) return '翻译模型当前被限流，请稍后重试或换用其他已配置模型。';
  if (/AUTH|MISSING_CREDENTIAL|INVALID_CREDENTIAL/i.test(msg)) return `翻译模型鉴权失败，请检查 DSH 中该提供商的配置。(${msg})`;
  if (/CONTEXT_WINDOW_EXCEEDED/i.test(msg)) return '所选模型上下文不足，请减少单次页数或换用上下文更大的模型。';
  if (/NO_ADAPTER/i.test(msg)) return `所选模型路由当前不可用，请在 DSH 中重新选择模型。(${msg})`;
  if (/OCR|PP-OCR/i.test(msg)) return `本地 OCR 模型不可用：${msg}`;
  if (/encrypted|password/i.test(msg)) return '该 PDF 受密码保护，暂不支持直接翻译，请先解除加密。';
  return msg;
}
