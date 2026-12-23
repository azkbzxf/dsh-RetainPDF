/**
 * Translation job manager for dsh-RetainPDF.
 *
 * The Host only orchestrates jobs and model requests. PDF parsing, rasterising,
 * PP-OCRv6 inference and PDF rebuilds run in dedicated worker threads so a
 * heavy document never blocks the DSH event loop or freezes its window.
 * Artifacts live in a per-job temp directory and are removed on eviction or
 * plugin unload.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveTargetLanguage, buildBilingualMarkdown, TARGET_LANGUAGES, listConfiguredModels } from './translator.mjs';
import { ocrTestInfo } from './ocr.mjs';
import { PipelineWorker } from './worker-client.mjs';
import { runUpstreamPipeline, resolveRuntimeStatus, PLUGIN_ROOT } from './upstream.mjs';
import { normalizeUpstreamOptions } from './options.mjs';

const MAX_UPLOAD_BYTES = 120 * 1024 * 1024;
const MAX_PAGES = 60;
const MAX_JOBS = 12;
const MAX_RUNNING_JOBS = 1;
const MAX_PENDING_JOBS = 4;
const JOB_TTL_MS = 30 * 60 * 1000;
const STALE_ROOT_MS = 24 * 60 * 60 * 1000;
const LANG_NAMES = TARGET_LANGUAGES;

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
    // Python (PyMuPDF/Typst sidecar) must be able to write the job files.
    // Keep them inside the plugin-local runtime directory rather than the
    // Windows user Temp directory, where the sidecar can be denied access.
    this.baseRoot = process.env.RETAINPDF_TMP_ROOT || path.join(PLUGIN_ROOT, 'runtime', 'tmp');
    this.root = path.join(this.baseRoot, `${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
    this.queue = [];
    this.activeJobs = 0;
    this.running = new Map();
    this.disposed = false;
    this.ready = fsp.mkdir(this.root, { recursive: true }).then(() => this.cleanupStaleRoots());
  }

  async cleanupStaleRoots() {
    try {
      const entries = await fsp.readdir(this.baseRoot, { withFileTypes: true });
      const now = Date.now();
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name === path.basename(this.root)) continue;
        const candidate = path.join(this.baseRoot, entry.name);
        try {
          const stat = await fsp.stat(candidate);
          if (now - stat.mtimeMs > STALE_ROOT_MS) await fsp.rm(candidate, { recursive: true, force: true });
        } catch {}
      }
    } catch {}
  }

  async health() {
    let ocr = { detReady: false, recReady: false, detDir: '', recDir: '' };
    try { ocr = await ocrTestInfo({ detDir: this.config.ocrDetDir, recDir: this.config.ocrRecDir }); } catch {}
    const models = await listConfiguredModels(this.ctx, null);
    let upstream = { ready: false, checks: {} };
    try {
      const runtime = await resolveRuntimeStatus();
      upstream = { ready: runtime.ready, checks: runtime.checks };
    } catch {}
    return {
      ok: true,
      service: 'dsh-retainpdf',
      version: this.config.version || '2.1.0',
      ocr,
      upstream,
      modelsAvailable: models.available,
      modelCount: models.models.length,
      maxUploadBytes: MAX_UPLOAD_BYTES,
      maxPages: MAX_PAGES,
    };
  }

  publicJob(job) {
    return {
      id: job.id,
      filename: job.filename,
      status: job.status,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      error: job.error || null,
      warnings: job.warnings || [],
      selection: job.selection,
      requestedTarget: job.requestedTarget,
      targetLanguage: job.resolvedTarget || job.requestedTarget,
      targetLabel: LANG_NAMES[job.resolvedTarget || job.requestedTarget] || '',
      mode: job.mode,
      pagesRequested: job.pagesSpec,
      progress: job.progress,
      stats: job.stats || null,
      resultReady: job.status === 'done',
    };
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
        pdf: `${base}/file?job=${job.id}&kind=pdf`,
        markdown: `${base}/file?job=${job.id}&kind=markdown`,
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
    if (unfinished >= MAX_PENDING_JOBS) {
      throw Object.assign(new Error(`当前已有 ${unfinished} 个翻译任务在运行或排队（最多 ${MAX_PENDING_JOBS} 个），请等待现有任务完成后再试。`), { status: 429, code: 'busy' });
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
    };
    this.jobs.set(id, job);
    // Resolve/validate the model before doing expensive OCR work.
    try {
      if (!job.selection.provider || !job.selection.model) {
        const models = await listConfiguredModels(this.ctx, meta.sessionId);
        if (models.default) job.selection = { provider: models.default.provider, model: models.default.model };
        else throw new Error('No model is configured in DeepSeek Harness. Configure a model first.');
      }
    } catch (error) {
      job.status = 'error'; job.error = error.message; job.updatedAt = Date.now();
      job.progress.message = error.message;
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
    while (this.activeJobs < MAX_RUNNING_JOBS && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job || job.status !== 'queued' || job.controller.signal.aborted) continue;
      this.activeJobs += 1;
      const tracked = this.run(job).catch(() => {}).finally(() => {
        this.running.delete(job.id);
        this.activeJobs -= 1;
        this.pumpQueue();
      });
      this.running.set(job.id, tracked);
    }
  }

  async dispose() {
    this.disposed = true;
    this.queue = [];
    for (const job of this.jobs.values()) {
      try { job.controller.abort(); } catch {}
      if (job.worker) job.worker.cancel().catch(() => {});
    }
    await Promise.allSettled([...this.running.values()]);
    this.jobs.clear();
    this.previewCache.clear();
    await fsp.rm(this.root, { recursive: true, force: true }).catch(() => {});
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

  cancel(id) {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (['done', 'error', 'cancelled'].includes(job.status)) return false;
    job.controller.abort();
    if (job.worker) job.worker.cancel().catch(() => {});
    job.status = 'cancelled';
    job.updatedAt = Date.now();
    job.progress.stage = 'cancelled';
    job.progress.message = '已取消';
    return true;
  }

  setProgress(job, patch) {
    job.progress = { ...job.progress, ...patch };
    job.updatedAt = Date.now();
  }

  async run(job) {
    const signal = job.controller.signal;
    const checkAbort = () => { if (signal.aborted) throw new DOMException('Aborted', 'AbortError'); };
    let worker = null;
    try {
      worker = new PipelineWorker({
        onEvent: (message) => {
          if (signal.aborted || message?.event !== 'ocr-step') return;
          const label = {
            'loading-runtime': '加载 ONNX Runtime',
            'loading-detector': '加载 PP-OCRv6 检测模型',
            'loading-recognizer': '加载 PP-OCRv6 识别模型',
            ready: 'OCR 模型就绪',
          }[message.step] || message.step;
          this.setProgress(job, { message: `第 ${message.pageNumber} 页：${label}` });
        },
      });
      job.worker = worker;
      job.status = 'extracting';
      this.setProgress(job, { overall: 2, stage: 'extracting', stageProgress: 0, message: '正在解析 PDF 版面…' });
      const opened = await worker.request('open', { file: job.inputFile });
      checkAbort();
      const pageNumbers = parsePageSpec(job.options.pages, opened.numPages);
      job.totalPagesAll = opened.numPages;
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
      const allBlocks = job.layouts.flatMap((p) => p.blocks);
      const totalBlocks = allBlocks.length;
      if (totalBlocks === 0) throw new Error('No translatable text was found on the selected pages. Try OCR mode for scanned pages or check the page range.');
      let target = resolveTargetLanguage(job.requestedTarget, allBlocks);
      job.resolvedTarget = target;
      job.status = 'translating';
      if (target !== 'zh-CN') {
        throw new Error('原版 RetainPDF 翻译引擎当前固定生成简体中文；请将目标语言设为“自动检测”或“简体中文”。');
      }
      this.setProgress(job, { overall: 28, stage: 'translating', stageProgress: 0, totalBlocks, doneBlocks: 0, message: `共 ${totalBlocks} 个文本块，正在使用${job.selection.provider}/${job.selection.model}调用原版 RetainPDF 翻译引擎…` });
      const result = await runUpstreamPipeline({
        ctx: this.ctx,
      selection: job.selection,
        layouts: job.layouts,
        originalFile: job.inputFile,
        pages: pageNumbers,
        docName: job.filename,
        pageNumbers: job.layouts.map((p) => p.pageNumber),
        jobDir: job.dir,
        targetLanguage: target,
        glossary: job.options.glossary,
        upstreamOptions: { translation: job.options.translation, render: job.options.render },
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
        pages: job.layouts.length,
        totalPagesInDocument: job.totalPagesAll || job.layouts.length,
        totalBlocks,
        translatedBlocks,
        warnings: job.warnings.length,
        ocrPages: job.layouts.filter((p) => p.usedOcr).map((p) => p.pageNumber),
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
        renderEngine: result.requestedRenderEngine || 'rpr_fit',
        tablesMode: result.requestedTables || 'keep',
        tablesSummary: result.tablesSummary || null,
        tocMode: result.requestedToc || 'agent',
      };
      job.status = 'done';
      job.updatedAt = Date.now();
      this.setProgress(job, { overall: 100, stage: 'done', stageProgress: 1, message: `原版 RetainPDF 翻译完成：${translatedBlocks}/${totalBlocks} 个文本块 · ${job.stats.elapsedMs / 1000 < 1 ? '<1' : Math.round(job.stats.elapsedMs / 1000)} 秒` });
    } catch (error) {
      if (signal.aborted || error?.name === 'AbortError') {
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
      if (job.worker === worker) job.worker = null;
      if (worker) await worker.terminate();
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
    const worker = new PipelineWorker();
    let png;
    try {
      const rendered = await worker.request('renderPng', { file, pageNumber: page, scale: 1.5 });
      png = Buffer.from(rendered.png);
    } finally {
      await worker.terminate();
    }
    if (!this.jobs.has(id) || job.status !== 'done') return null;
    this.previewCache.set(key, png);
    if (this.previewCache.size > 48) this.previewCache.delete(this.previewCache.keys().next().value);
    return png;
  }

  evictOldJobs() {
    const now = Date.now();
    const finished = [...this.jobs.values()]
      .filter((j) => ['done', 'error', 'cancelled'].includes(j.status))
      .sort((a, b) => a.updatedAt - b.updatedAt);
    const remove = (job) => {
      this.jobs.delete(job.id);
      for (const key of [...this.previewCache.keys()]) if (key.startsWith(`${job.id}:`)) this.previewCache.delete(key);
      fsp.rm(job.dir, { recursive: true, force: true }).catch(() => {});
    };
    for (const job of [...finished]) {
      if (now - job.updatedAt > JOB_TTL_MS) remove(job);
    }
    while (this.jobs.size > MAX_JOBS) {
      const old = finished.find((j) => this.jobs.has(j.id));
      if (!old) break;
      remove(old);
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
