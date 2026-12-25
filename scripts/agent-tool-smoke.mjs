#!/usr/bin/env node
/** Agent tool registration + default translation/export + history/token accounting smoke. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { apply } from '../index.js';
import { resolveRuntimeStatus } from '../src/upstream.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = await fs.mkdtemp(path.join(root, '.agent-tool-smoke-'));
let tool;
let historyDir = path.join(tempDir, 'history');
const cleanups = [];
try {
  const runtime = await resolveRuntimeStatus();
  assert.equal(runtime.ready, true, 'upstream runtime is required');
  const pdfPath = path.join(tempDir, 'literature.pdf');
  const genScript = [
    'import fitz, sys',
    'd = fitz.open()',
    'p = d.new_page(width=420, height=595)',
    'p.insert_text((42, 80), "RetainPDF agent tool default translation test 2026", fontsize=18, fontname="Noto", fontfile=sys.argv[2])',
    'p.insert_text((42, 120), "The model can translate a literature PDF with plugin defaults.", fontsize=13, fontname="Noto", fontfile=sys.argv[2])',
    'd.save(sys.argv[1])',
  ].join('\n');
  const gen = spawnSync(runtime.runtime.python, ['-c', genScript, pdfPath, path.join(root, 'assets', 'NotoSansSC-VF.ttf')], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(gen.status, 0, gen.stderr || gen.stdout);
  let modelCalls = 0;
  const mockCtx = {
    logger: { warn() {}, info() {} },
    get(key) {
      if (key === 'llm') return {
        listProviders: () => [{ id: 'demo', name: 'Demo' }],
        listModels: async () => [{ id: 'mock-chat', name: 'Mock Chat' }],
        async *stream(options) {
          modelCalls += 1;
          const system = options.system || '';
          let reply = '原版默认设置翻译的中文译文。';
          if (system.includes('submit_reading')) reply = JSON.stringify({ genre: 'scientific article', name_policy: 'keep', style: 'accurate concise Chinese', terms: [], headings: [], book_title: '' });
          else if (system.includes('submit_review')) reply = '{"issues":[]}';
          else if (system.includes('译文审校员')) reply = '{"findings":[]}';
          yield { type: 'text-delta', text: reply };
          yield { type: 'usage', usage: { inputTokens: 111, outputTokens: 22, totalTokens: 133, cacheReadTokens: 33, cacheWriteTokens: 5, reasoningTokens: 7 } };
          yield { type: 'finish', reason: { kind: 'stop' } };
        },
      };
      return undefined;
    },
    inject(names, callback) {
      const effect = (fn) => { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup); return cleanup; };
      if (names.includes('tools')) callback({ effect, tools: { register: (definition) => { tool = definition; return () => {}; } } });
      if (names.includes('webServer')) callback({ effect, webServer: { register: () => () => {} } });
    },
    effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup); return cleanup; },
  };
  apply(mockCtx, { historyDir, ocrProvidersFile: path.join(tempDir, 'ocr-providers.json'), version: '2.4.0' });
  assert.ok(tool, 'apply() must register the RetainPDF agent tool');
  assert.equal(tool.name, 'retainpdf_translate_pdf');
  assert.equal(tool.parameters.type, 'object');
  assert.equal(Object.keys(tool.parameters.properties).includes('pdfPath'), true);
  assert.deepEqual(tool.parameters.required, ['pdfPath']);
  assert.equal(tool.isConcurrencySafe(), true, 'model tool calls may launch independent translation tasks concurrently');
  assert.equal(typeof tool.output.render, 'function');
  const exec = { agent: { id: 'agent-tool-smoke-session' }, host: { cwd: tempDir }, signal: new AbortController().signal };
  // Relative path + omitted options: tool translates with plugin defaults.
  const value = await tool.execute({ pdfPath: 'literature.pdf' }, exec);
  assert.equal(value.ok, true);
  assert.equal(value.filename, 'literature.pdf');
  assert.match(value.jobId, /^[0-9a-f]{16,}$/i);
  assert.ok(value.stats.pages >= 1);
  assert.ok(value.stats.translatedBlocks >= 1);
  assert.ok(value.stats.totalBlocks >= 1);
  assert.ok(value.tokenUsage.requests >= 1);
  assert.equal(value.tokenUsage.totalTokens, value.tokenUsage.requests * 133);
  assert.equal(value.tokenUsage.inputTokens, value.tokenUsage.requests * 111);
  assert.equal(value.tokenUsage.outputTokens, value.tokenUsage.requests * 22);
  assert.equal(value.tokenUsage.cacheReadTokens, value.tokenUsage.requests * 33);
  assert.equal(value.tokenUsage.cacheWriteTokens, value.tokenUsage.requests * 5);
  assert.equal(value.tokenUsage.reasoningTokens, value.tokenUsage.requests * 7);
  assert.equal(modelCalls, value.tokenUsage.requests);
  for (const key of ['pdf', 'word', 'markdown']) {
    assert.ok(value.outputs[key], `tool should export ${key}`);
    const stat = await fs.stat(value.outputs[key]);
    assert.ok(stat.size > 0, `exported ${key} is non-empty`);
  }
  // History persistence: one completed task with tool source + tokens.
  const jobDir = path.join(historyDir, value.jobId);
  const meta = JSON.parse(await fs.readFile(path.join(jobDir, 'meta.json'), 'utf8'));
  assert.equal(meta.status, 'done');
  assert.equal(meta.options.source, 'agent-tool');
  assert.equal(meta.options.pages, '1-3');
  assert.equal(meta.options.mode, 'auto');
  assert.equal(meta.options.translation.mode, 'sci');
  assert.equal(meta.options.translation.workers, 50);
  assert.equal(meta.options.render.engine, 'typst');
  assert.equal(meta.options.render.compileWorkers, 8);
  assert.equal(meta.stats.ocrProviderId, 'builtin');
  assert.equal(meta.stats.tokenUsage.totalTokens, value.tokenUsage.totalTokens);
  assert.equal(meta.stats.tokenUsage.requests, value.tokenUsage.requests);
  assert.equal(meta.tokenUsage.totalTokens, value.tokenUsage.totalTokens, 'top-level history tokenUsage is persisted for reload');
  assert.equal(meta.tokenUsage.requests, value.tokenUsage.requests);
  assert.ok((await fs.stat(path.join(jobDir, 'translated.pdf'))).size > 0);
  assert.ok((await fs.stat(path.join(jobDir, 'translated.docx'))).size > 0);
  const rendered = tool.output.render({ pdfPath: 'literature.pdf' }, value);
  assert.match(rendered[0].text, /Tokens: total=/);
  assert.match(rendered[0].text, /RetainPDF task .* completed/);
  console.log(`agent tool smoke ok: retainpdf_translate_pdf registered; defaults (pages=1-3, auto, sci, workers=50, Typst) exported PDF/Word/Markdown; history recorded source=agent-tool and token usage total=${value.tokenUsage.totalTokens} over ${value.tokenUsage.requests} model requests.`);
} finally {
  for (const cleanup of cleanups.reverse()) { try { await cleanup(); } catch {} }
  await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
}
