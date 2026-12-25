/**
 * Adapter between the plugin's OCR/layout worker and the pinned upstream
 * RetainPDF Python pipeline. Translation prompts, placeholder protection,
 * validation/repair, layout fitting and PDF rendering all execute in upstream
 * code; this module only converts OCR lines into upstream document.v1 input
 * and transports translations/results back to the DSH UI.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startDshGateway } from './dsh-gateway.mjs';
import { normalizeUpstreamOptions } from './options.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = path.resolve(HERE, '..');

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round(value) {
  return Math.round(num(value) * 1000) / 1000;
}

function upstreamBlockId(pageIndex, blockIndex) {
  return `p${String(pageIndex + 1).padStart(3, '0')}-b${String(blockIndex).padStart(4, '0')}`;
}

/**
 * Convert one extracted page into the upstream `normalized_document_v1`
 * page/block contract. Our layout coordinates are bottom-left PDF points;
 * RetainPDF normalized coordinates use the top-left page origin.
 */
export function toUpstreamPage(layout, pageIndex) {
  const width = num(layout.width, 595.276);
  const height = num(layout.height, 841.89);
  const blocks = [];
  for (let j = 0; j < (layout.blocks || []).length; j += 1) {
    const block = layout.blocks[j];
    const text = String(block.text || '').trim();
    if (!text) continue;
    const x0 = round(Math.min(num(block.bbox?.x0), num(block.bbox?.x1)));
    const x1 = round(Math.max(num(block.bbox?.x0), num(block.bbox?.x1)));
    const top0 = round(height - Math.max(num(block.bbox?.y0), num(block.bbox?.y1)));
    const top1 = round(height - Math.min(num(block.bbox?.y0), num(block.bbox?.y1)));
    const bbox = [x0, top0, x1, top1];
    const heading = block.kind === 'heading';
    const lineTexts = [];
    const lines = [];
    for (const line of block.lines || []) {
      const lineText = String(line.text || '').trim();
      if (!lineText) continue;
      lineTexts.push(lineText);
      const lx0 = round(Math.min(num(line.x0), num(line.x1)));
      const lx1 = round(Math.max(num(line.x0), num(line.x1)));
      const ly0 = round(height - Math.max(num(line.y0), num(line.y1)));
      const ly1 = round(height - Math.min(num(line.y0), num(line.y1)));
      const lineBox = [lx0, ly0, lx1, ly1];
      lines.push({
        bbox: lineBox,
        spans: [{ type: 'text', raw_type: heading ? 'heading' : 'body', text: lineText, content: lineText, bbox: lineBox }],
      });
    }
    if (lineTexts.length === 0) lineTexts.push(text);
    if (lines.length === 0) {
      lines.push({ bbox, spans: [{ type: 'text', raw_type: heading ? 'heading' : 'body', text, content: text, bbox }] });
    }
    const blockId = upstreamBlockId(pageIndex, j);
    const role = heading
      ? { layout: 'heading', semantic: 'unknown', structure: 'heading', subType: 'heading', tags: ['heading'] }
      : { layout: 'paragraph', semantic: 'body', structure: 'body', subType: 'body', tags: [] };
    const bboxObject = { bbox };
    blocks.push({
      block_id: blockId,
      page_index: pageIndex,
      order: j,
      type: 'text',
      sub_type: role.subType,
      bbox,
      text,
      lines,
      segments: [{ type: 'text', raw_type: role.subType, text, content: text, bbox, score: null }],
      tags: role.tags,
      derived: {},
      continuation_hint: null,
      metadata: {},
      source: {
        provider: 'dsh-local-ocr',
        raw_page_index: pageIndex,
        raw_type: role.subType,
        raw_sub_type: role.layout,
        raw_bbox: bbox,
        raw_text_excerpt: text,
        raw_block_id: j,
        raw_path: `/pages/${pageIndex}/blocks/${j}`,
      },
      reading_order: j,
      geometry: bboxObject,
      content: {
        kind: 'text',
        text,
        line_texts: lineTexts,
        text_flow: 'flow',
      },
      layout_role: role.layout,
      semantic_role: role.semantic,
      structure_role: role.structure,
      policy: { translate: true, translate_reason: 'dsh_ocr_text_block' },
      provenance: {
        provider: 'dsh-local-ocr',
        raw_label: role.subType,
        raw_sub_type: role.layout,
        raw_bbox: bbox,
        raw_path: `/pages/${pageIndex}/blocks/${j}`,
      },
    });
  }
  return {
    page_index: pageIndex,
    page: pageIndex + 1,
    width,
    height,
    unit: 'pt',
    blocks,
    metadata: {
      dsh_source_page_number: layout.pageNumber,
      dsh_used_ocr: Boolean(layout.usedOcr),
    },
  };
}

export function buildUpstreamDocument(pages, meta = {}) {
  const normalizedPages = pages.map((layout, index) => toUpstreamPage(layout, index));
  return {
    schema: 'normalized_document_v1',
    schema_version: '1.1',
    document_id: meta.documentId || 'dsh-retainpdf-job',
    doc_id: meta.documentId || 'dsh-retainpdf-job',
    source: { provider: 'dsh-local-ocr', provider_version: '1.0', raw_files: [] },
    page_count: normalizedPages.length,
    pages: normalizedPages,
    assets: {},
    derived: { notes: [], provider_signals: {} },
    markers: {},
  };
}

function runtimeResolution() {
  const upstreamRoot = process.env.RETAINPDF_UPSTREAM_ROOT || path.join(PLUGIN_ROOT, 'vendor', 'retain-pdf');
  const isWin = process.platform === 'win32';
  const python = process.env.RETAINPDF_PYTHON || (isWin
    ? path.join(PLUGIN_ROOT, 'runtime', 'venv', 'Scripts', 'python.exe')
    : path.join(PLUGIN_ROOT, 'runtime', 'venv', 'bin', 'python'));
  const typst = process.env.RETAINPDF_TYPST_BIN || (isWin
    ? path.join(PLUGIN_ROOT, 'runtime', 'bin', 'typst.cmd')
    : path.join(PLUGIN_ROOT, 'runtime', 'bin', 'typst'));
  const packageCache = process.env.RETAINPDF_TYPST_PACKAGE_CACHE || path.join(PLUGIN_ROOT, 'runtime', 'typst-cache');
  const bridge = process.env.RETAINPDF_BRIDGE || path.join(PLUGIN_ROOT, 'upstream', 'bridge.py');
  return { upstreamRoot, python, typst, packageCache, bridge };
}

export async function resolveRuntimeStatus() {
  const runtime = runtimeResolution();
  const checks = {};
  for (const [name, file] of Object.entries({ python: runtime.python, bridge: runtime.bridge, typst: runtime.typst })) {
    try { checks[name] = (await fsp.stat(file)).isFile(); } catch { checks[name] = false; }
  }
  try { checks.pipeline = (await fsp.stat(path.join(runtime.upstreamRoot, 'backend', 'pipeline', 'retainpdf_pipeline'))).isDirectory(); } catch { checks.pipeline = false; }
  try { checks.translation = (await fsp.stat(path.join(runtime.upstreamRoot, 'backend', 'translation', 'retainpdf_translation'))).isDirectory(); } catch { checks.translation = false; }
  return { ready: Object.values(checks).every(Boolean), checks, runtime };
}

/**
 * Run both the upstream translation engine (through a loopback DSH LLM
 * gateway) and the upstream Typst/pikepdf renderer, then return translated
 * text keyed by the plugin's original block ids.
 */
export async function runUpstreamPipeline({ ctx, selection, layouts, originalFile, pages, docName, pageNumbers, jobDir, targetLanguage, glossary, upstreamOptions = {}, modelLabel, signal, cloudOcr = null, onProgress = () => {} }) {
  const status = await resolveRuntimeStatus();
  if (!status.ready) {
    const missing = Object.entries(status.checks).filter(([, ok]) => !ok).map(([name]) => name);
    throw Object.assign(new Error(`原版 RetainPDF 运行时尚未就绪（缺少：${missing.join('、')}）。请运行 npm run setup:upstream 完成安装。`), { code: 'UPSTREAM_RUNTIME_MISSING' });
  }
  const runtime = status.runtime;

  const jobRoot = path.join(jobDir, 'upstream-job');
  await fsp.rm(jobRoot, { recursive: true, force: true });
  for (const sub of ['source', 'ocr/normalized', 'translated', 'rendered', 'artifacts', 'logs', 'specs']) {
    await fsp.mkdir(path.join(jobRoot, sub), { recursive: true });
  }
  const docPath = path.join(jobRoot, 'ocr', 'normalized', 'document.v1.json');
  if (!cloudOcr) {
    const document = buildUpstreamDocument(layouts, { documentId: path.basename(jobDir) });
    await fsp.writeFile(docPath, JSON.stringify(document, null, 2), 'utf8');
  }

  const planPath = path.join(jobRoot, 'specs', 'bridge.plan.json');
  const checked = normalizeUpstreamOptions(upstreamOptions);
  const plan = {
    jobRoot,
    docPath,
    originalFile,
    outputFile: path.join(jobDir, 'translated.pdf'),
    pages: pageNumbers,
    pageNumbers: layouts.length ? layouts.map((p) => p.pageNumber) : pageNumbers,
    docName,
    targetLanguage: targetLanguage || 'zh-CN',
    glossary: glossary || '',
    selection: { provider: selection.provider, model: selection.model, label: modelLabel || `${selection.provider}/${selection.model}` },
    model: selection.model,
    translation: checked.translation,
    render: checked.render,
    workers: checked.translation.workers,
    batchSize: checked.translation.batchSize,
    mode: checked.translation.mode,
    // Provider id and client-settable options only. The API token is passed
    // through the child environment and never written to the plan/history.
    cloudOcr: cloudOcr ? { provider: cloudOcr.provider, options: cloudOcr.options || {} } : null,
  };
  await fsp.writeFile(planPath, JSON.stringify(plan, null, 2), 'utf8');

  const tokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, requests: 0 };
  const addUsage = (usage) => {
    if (!usage || typeof usage !== 'object') return;
    tokenUsage.requests += 1;
    for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']) {
      const value = Number(usage[key]);
      if (Number.isFinite(value) && value > 0) tokenUsage[key] += value;
    }
    const reportedTotal = Number(usage.totalTokens);
    tokenUsage.totalTokens += Number.isFinite(reportedTotal) && reportedTotal > 0 ? reportedTotal : (Number(usage.inputTokens) || 0) + (Number(usage.outputTokens) || 0);
  };
  const gateway = await startDshGateway(ctx, selection, { signal, onUsage: addUsage });
  await fsp.writeFile(path.join(jobRoot, 'specs', 'gateway.json'), JSON.stringify({ baseUrl: gateway.url }, null, 2), 'utf8');
  plan.gatewayUrl = gateway.url;
  await fsp.writeFile(planPath, JSON.stringify(plan, null, 2), 'utf8');

  const env = {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONPATH: path.join(runtime.upstreamRoot, 'backend', 'pipeline'),
    TYPST_BIN: runtime.typst,
    RETAIN_PDF_TYPST_FONT_DIRS: [path.join(PLUGIN_ROOT, 'assets'), path.join(PLUGIN_ROOT, 'assets', 'fonts', 'source-han-serif')].join(path.delimiter),
    RETAIN_PDF_FONTS_DIR: path.join(PLUGIN_ROOT, 'assets', 'fonts', 'source-han-serif'),
    RETAIN_PDF_FONT_PATH: path.join(PLUGIN_ROOT, 'assets', 'fonts', 'source-han-serif', 'SourceHanSerifSC-Regular.otf'),
    RETAIN_PDF_TITLE_BOLD_FONT_PATH: path.join(PLUGIN_ROOT, 'assets', 'fonts', 'source-han-serif', 'SourceHanSerifSC-Bold.otf'),
    RETAIN_PDF_TITLE_REGULAR_FONT_PATH: path.join(PLUGIN_ROOT, 'assets', 'fonts', 'source-han-serif', 'SourceHanSerifSC-Regular.otf'),
    RETAIN_PDF_TYPST_COMPILE_TIMEOUT_SECONDS: '300',
    RETAINPDF_TYPST_PACKAGE_CACHE: runtime.packageCache,
    RETAINPDF_UPSTREAM_ROOT: runtime.upstreamRoot,
    RETAINPDF_PLUGIN_ROOT: PLUGIN_ROOT,
    RETAINPDF_NODE_BIN: process.env.RETAINPDF_NODE_BIN || process.execPath,
    RETAINPDF2DOC_CLI: path.join(runtime.upstreamRoot, 'backend', 'packages', 'retainpdf2doc', 'dist', 'cli.mjs'),
    RETAINPDF_GATEWAY_TOKEN: 'dsh-local-gateway',
    OUTPUT_ROOT: path.join(jobRoot, 'state'),
    RETAIN_OCR_PROVIDER_CONFIG: path.join(runtime.upstreamRoot, 'backend', 'config', 'ocr_providers.json'),
    ...(cloudOcr?.credential ? { RETAINPDF_OCR_TOKEN: cloudOcr.credential } : {}),
  };
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(runtime.python, [runtime.bridge, 'run', '--plan', planPath], {
        cwd: PLUGIN_ROOT,
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdoutBuffer = '';
      let stderrTail = '';
      let result = null;
      let spawnError = null;
      let settled = false;
      const onAbort = () => {
        try { child.kill(); } catch {}
      };
      if (signal?.aborted) onAbort();
      else signal?.addEventListener('abort', onAbort, { once: true });
      const consumeLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        if (trimmed.startsWith('RETAINPDF_PROGRESS ')) {
          try { onProgress(JSON.parse(trimmed.slice('RETAINPDF_PROGRESS '.length))); } catch {}
          return;
        }
        if (trimmed.startsWith('RETAINPDF_RESULT ')) {
          try { result = JSON.parse(trimmed.slice('RETAINPDF_RESULT '.length)); } catch {}
        }
      };
      child.stdout.on('data', (chunk) => {
        stdoutBuffer += chunk.toString('utf8');
        let index;
        while ((index = stdoutBuffer.indexOf('\n')) >= 0) {
          consumeLine(stdoutBuffer.slice(0, index));
          stdoutBuffer = stdoutBuffer.slice(index + 1);
        }
        if (stdoutBuffer.length > 1024 * 1024) stdoutBuffer = stdoutBuffer.slice(-65536);
      });
      child.stderr.on('data', (chunk) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-24_000);
      });
      child.on('error', (error) => { spawnError = error; });
      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        if (stdoutBuffer.trim()) consumeLine(stdoutBuffer);
        const fail = (error) => { error.tokenUsage = tokenUsage; reject(error); };
        if (signal?.aborted) { const error = new DOMException('Aborted', 'AbortError'); error.tokenUsage = tokenUsage; reject(error); return; }
        if (spawnError) { fail(spawnError); return; }
        if (code !== 0 || !result) {
          const detail = stderrTail.trim().split(/\r?\n/).filter((l) => l && !l.startsWith('{')).slice(-8).join(' | ');
          fail(Object.assign(new Error(`原版 RetainPDF 管线执行失败（exit ${code}）${detail ? `：${detail}` : ''}`), { code: 'UPSTREAM_PIPELINE_FAILED', stderr: stderrTail }));
          return;
        }
        if (!result.ok) {
          fail(Object.assign(new Error(result.error || '原版 RetainPDF 管线返回失败'), { code: 'UPSTREAM_PIPELINE_FAILED', stderr: stderrTail }));
          return;
        }
        resolve({ ...result, tokenUsage });
      });
    });
  } finally {
    await gateway.close().catch(() => {});
  }
}
