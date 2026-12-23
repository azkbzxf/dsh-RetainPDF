#!/usr/bin/env node
/**
 * Self-contained smoke test for dsh-RetainPDF. It needs no DSH session, API key
 * or OCR model: a born-digital PDF is generated locally, OCR/layout extraction
 * runs in the real worker, then the vendored upstream RetainPDF translation
 * engine and Typst/pikepdf renderer execute end-to-end through a mock DSH llm.
 *
 * Set RETAINPDF_TEST_OCR=1 to additionally exercise local PP-OCRv6 when its
 * models are installed.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { spawnSync } from 'node:child_process';
import { parsePageSpec } from '../src/jobs.mjs';
import { resolveTargetLanguage, listConfiguredModels } from '../src/translator.mjs';
import { ocrTestInfo } from '../src/ocr.mjs';
import { PipelineWorker } from '../src/worker-client.mjs';
import { toUpstreamPage, runUpstreamPipeline, resolveRuntimeStatus } from '../src/upstream.mjs';
import { startDshGateway } from '../src/dsh-gateway.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));

// 1. Manifest and release asset checks --------------------------------------
assert.equal(pkg.name, 'dsh-retainpdf');
assert.ok(pkg.dsh?.bundle?.patch, 'package.json must declare dsh.bundle.patch');
assert.ok(pkg.dsh?.client?.platform, 'package.json must declare dsh.client');
assert.match(pkg.engines?.dsh || '', /^\^0\.3\.0-rc\.3$/, 'engines.dsh must include the running DSH prerelease');
for (const entry of pkg.files) {
  if (entry.includes('*')) continue;
  await fs.access(path.join(root, entry));
}
const patch = await fs.readFile(path.join(root, pkg.dsh.bundle.patch), 'utf8');
assert.match(patch, /id:\s*dsh-retainpdf/);
assert.doesNotMatch(patch, /devSelfTest|selftest/i, 'release patch must not run development self-tests');
for (const [locale, detail] of [['en', 'DETAIL.md'], ['zh', 'DETAIL.zh.md']]) {
  const meta = JSON.parse(await fs.readFile(path.join(root, 'locale', `${locale}.json`), 'utf8')).meta;
  assert.equal(meta.detail, `docs/${detail}`);
  const doc = (await fs.readFile(path.join(root, meta.detail), 'utf8')).trim();
  assert.equal(doc.split('\n').length, 1, `${meta.detail} must contain exactly one image line`);
  assert.match(doc, /^!\[[^\]]+\]\(preview\.svg\)$/);
}
const icon = await fs.readFile(path.join(root, 'icon.svg'), 'utf8');
assert.match(icon, /width="36" height="36" viewBox="0 0 36 36"/);
for (const banned of ['<text', '<style', '<filter', '<image', '<script', 'foreignObject', 'onload=']) {
  assert.ok(!icon.toLowerCase().includes(banned.toLowerCase()), `icon.svg must not contain ${banned}`);
}
const preview = await fs.readFile(path.join(root, 'docs', 'preview.svg'), 'utf8');
assert.match(preview, /width="640" height="300" viewBox="0 0 640 300"/);
for (const banned of ['<text', '<style', '<image', '<script', 'foreignObject', '@font-face']) {
  assert.ok(!preview.toLowerCase().includes(banned.toLowerCase()), `preview.svg must not contain ${banned}`);
}

// 2. Pure helpers -----------------------------------------------------------
assert.deepEqual(parsePageSpec('1-3', 2), [1, 2], 'default range clamps to a two-page PDF');
assert.deepEqual(parsePageSpec('1-3', 5), [1, 2, 3]);
assert.deepEqual(parsePageSpec('2-4,1', 5), [1, 2, 3, 4]);
assert.deepEqual(parsePageSpec('all', 2), [1, 2]);
assert.throws(() => parsePageSpec('0', 3));
assert.throws(() => parsePageSpec('5-7', 3));
assert.throws(() => parsePageSpec('all', 61));

assert.equal(resolveTargetLanguage('zh-CN', [{ text: 'hello' }]), 'zh-CN');
assert.equal(resolveTargetLanguage('auto', [{ text: '这是一段关于气候变化与生物多样性的中文摘要。' }]), 'zh-CN');
assert.equal(resolveTargetLanguage('auto', [{ text: 'Climate change threatens global biodiversity.' }]), 'zh-CN');

// Adapter contract: normalized document uses upstream top-left PDF geometry
// and upstream translatable body roles.
const normalized = toUpstreamPage({
  pageNumber: 1,
  width: 400,
  height: 600,
  blocks: [{
    id: 'b0', kind: 'paragraph', text: 'Hello world.',
    bbox: { x0: 30, y0: 500, x1: 330, y1: 520 },
    lines: [{ text: 'Hello world.', x0: 30, y0: 500, x1: 330, y1: 520 }],
  }],
}, 0);
const upstreamBlock = normalized.blocks[0];
assert.deepEqual(upstreamBlock.bbox, [30, 80, 330, 100]);
assert.equal(upstreamBlock.layout_role, 'paragraph');
assert.equal(upstreamBlock.semantic_role, 'body');
assert.equal(upstreamBlock.structure_role, 'body');
assert.equal(upstreamBlock.policy.translate, true);
assert.match(upstreamBlock.block_id, /^p001-b0000$/);
const upstreamLicense = await fs.readFile(path.join(root, 'vendor', 'retain-pdf', 'LICENSE'), 'utf8');
assert.match(upstreamLicense, /MIT License/);
const upstreamMeta = JSON.parse(await fs.readFile(path.join(root, 'vendor', 'retain-pdf', 'UPSTREAM.json'), 'utf8'));
assert.equal(upstreamMeta.commit, 'f358e606185c823505c5e00d33b9e2cdbba29d51');
assert.equal(upstreamMeta.license, 'MIT');

// 3. Model catalog filter ---------------------------------------------------
const fakeCtx = {
  get(key) {
    if (key !== 'llm') return undefined;
    return {
      listProviders: () => [{ id: 'demo', name: 'Demo' }],
      listModels: async () => [
        { id: 'image-gen', name: '豆包 生图（Seedream 5.5）', description: 'text-to-image' },
        { id: 'gpt-image-2.6-sunburst', name: 'gpt-image-2.6-sunburst' },
        { id: 'chat-one', name: 'Chat One' },
      ],
    };
  },
};
const catalog = await listConfiguredModels(fakeCtx, null);
assert.deepEqual(catalog.models.map((m) => m.id), ['chat-one']);
assert.deepEqual(catalog.default, { provider: 'demo', model: 'chat-one' });

// 4. Real worker pipeline on a generated PDF --------------------------------
const tempDir = await fs.mkdtemp(path.join(root, '.smoke-'));
try {
  const sourceDoc = await PDFDocument.create();
  const page = sourceDoc.addPage([420, 595]);
  const font = await sourceDoc.embedFont(StandardFonts.Helvetica);
  page.drawText('RetainPDF upstream engine smoke test', { x: 42, y: 520, size: 17, font });
  page.drawText('Layout-preserving PDF translation with DSH model routing.', { x: 42, y: 486, size: 11, font });
  page.drawText('The second paragraph is rendered by upstream Typst layout fitting.', { x: 42, y: 462, size: 11, font });
  page.drawText('Original page geometry, figures and footer remain in place.', { x: 42, y: 52, size: 9, font });
  const sourceFile = path.join(tempDir, 'source.pdf');
  await fs.writeFile(sourceFile, await sourceDoc.save());

  const runtimeStatus = await resolveRuntimeStatus();
  assert.equal(runtimeStatus.ready, true, `upstream runtime missing: ${JSON.stringify(runtimeStatus.checks)}`);
  const capturedPrompts = [];
  const mockCtx = {
    get(key) {
      if (key !== 'llm') return undefined;
      return {
        async *stream(options) {
          const user = options.messages?.flatMap((m) => m.content || []).map((c) => c.text || '').join('\n') || '';
          capturedPrompts.push({ system: options.system || '', user, provider: options.provider, model: options.model });
          const pieces = ['原版管线中文译文。', '第二段落译文。'];
          yield { type: 'text-delta', text: pieces.join('') };
          yield { type: 'finish', reason: { kind: 'stop' } };
        },
      };
    },
  };
  // Direct gateway contract check used by the Python upstream client.
  const gateway = await startDshGateway(mockCtx, { provider: 'demo', model: 'deepseek-test' });
  try {
    const response = await fetch(`${gateway.url}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'ignored', messages: [{ role: 'system', content: 'upstream system' }, { role: 'user', content: '【当前原文开始】\nHello world.\n【当前原文结束】' }] }),
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.choices[0].message.content, '原版管线中文译文。第二段落译文。');
    assert.equal(capturedPrompts[0].system, 'upstream system');
    assert.equal(capturedPrompts[0].provider, 'demo');
    assert.equal(capturedPrompts[0].model, 'deepseek-test');
  } finally {
    await gateway.close();
  }
  capturedPrompts.length = 0;

  const worker = new PipelineWorker();
  try {
    const opened = await worker.request('open', { file: sourceFile });
    assert.equal(opened.numPages, 1);
    const layout = await worker.request('extractPage', { pageNumber: 1, mode: 'auto' });
    assert.equal(layout.usedOcr, false);
    assert.ok(layout.blocks.length >= 3);
    assert.ok(layout.blocks.some((b) => b.text.includes('RetainPDF upstream engine')));
    const pipeline = await runUpstreamPipeline({
      ctx: mockCtx,
      selection: { provider: 'demo', model: 'deepseek-test' },
      layouts: [layout],
      originalFile: sourceFile,
      pages: [1],
      docName: 'source.pdf',
      pageNumbers: [1],
      jobDir: tempDir,
      targetLanguage: 'zh-CN',
      glossary: '',
      modelLabel: 'demo/deepseek-test',
      signal: new AbortController().signal,
      onProgress: () => {},
    });
    assert.ok(pipeline.translatedBlocks >= 3);
    assert.ok(Object.values(pipeline.translations['1']).some((text) => text.includes('原版管线中文译文')));
    assert.ok(pipeline.fitSummary.blocks >= 3);
    assert.ok(capturedPrompts.length >= 1, 'upstream translation engine must call the DSH gateway');
    assert.ok(capturedPrompts.some((p) => p.user.includes('【当前原文开始】') && p.user.includes('翻译')), 'prompt must come from upstream RetainPDF');
    const outputFile = pipeline.outputFile;
    const output = await fs.readFile(outputFile);
    assert.equal(output.subarray(0, 5).toString('latin1'), '%PDF-');
    const inspectScript = "import fitz,sys; d=fitz.open(sys.argv[1]); print('|'.join(p.get_text() for p in d))";
    const probe = spawnSync(runtimeStatus.runtime.python, ['-c', inspectScript, outputFile], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
    assert.equal(probe.status, 0, probe.stderr || probe.stdout);
    assert.match(probe.stdout, /原版管线中文译文/);
    const pdfMeta = spawnSync(runtimeStatus.runtime.python, ['-c', 'import fitz,sys; d=fitz.open(sys.argv[1]); print(d.page_count)', outputFile], { encoding: 'utf8' });
    assert.equal(pdfMeta.status, 0, pdfMeta.stderr);
    assert.equal(Number(pdfMeta.stdout.trim()), 1);
    const png = await worker.request('renderPng', { file: outputFile, pageNumber: 1, scale: 1 });
    assert.equal(Buffer.from(png.png).subarray(1, 4).toString('latin1'), 'PNG');
    assert.ok(png.png.length > 4000, 'rendered translated page should contain visible text');

    // A shifted MediaBox/CropBox origin is normalised to the visible box.
    const shiftedDoc = await PDFDocument.create();
    const shiftedPage = shiftedDoc.addPage([420, 595]);
    shiftedPage.setMediaBox(9, 9, 420, 595);
    const shiftedFont = await shiftedDoc.embedFont(StandardFonts.Helvetica);
    shiftedPage.drawText('Shifted crop origin text', { x: 50, y: 500, size: 14, font: shiftedFont });
    const shiftedFile = path.join(tempDir, 'shifted.pdf');
    await fs.writeFile(shiftedFile, await shiftedDoc.save());
    await worker.request('open', { file: shiftedFile });
    const shiftedLayout = await worker.request('extractPage', { pageNumber: 1, mode: 'text' });
    const shiftedBlock = shiftedLayout.blocks.find((b) => b.text.includes('Shifted crop origin'));
    assert.ok(shiftedBlock);
    assert.ok(shiftedBlock.bbox.x0 >= 35 && shiftedBlock.bbox.x0 <= 45, `expected crop-normalised x near 41, got ${shiftedBlock.bbox.x0}`);
    assert.ok(shiftedBlock.bbox.y1 >= 494 && shiftedBlock.bbox.y1 <= 505, `expected crop-normalised y near 500, got ${shiftedBlock.bbox.y1}`);

    // Rotated pages are rejected explicitly instead of being misrendered.
    const rotatedDoc = await PDFDocument.create();
    const rotatedPage = rotatedDoc.addPage([420, 595]);
    const rotatedFont = await rotatedDoc.embedFont(StandardFonts.Helvetica);
    rotatedPage.drawText('Rotated page text', { x: 50, y: 500, size: 14, font: rotatedFont });
    rotatedPage.setRotation(degrees(90));
    const rotatedFile = path.join(tempDir, 'rotated.pdf');
    await fs.writeFile(rotatedFile, await rotatedDoc.save());
    await worker.request('open', { file: rotatedFile });
    await assert.rejects(
      () => worker.request('extractPage', { pageNumber: 1, mode: 'auto' }),
      (error) => error.code === 'UNSUPPORTED_PAGE_GEOMETRY',
    );
  } finally {
    await worker.terminate();
  }

  // 5. Optional local PP-OCRv6 inference ------------------------------------
  if (process.env.RETAINPDF_TEST_OCR === '1') {
    const models = await ocrTestInfo();
    assert.ok(models.detReady && models.recReady, 'RETAINPDF_TEST_OCR=1 requires installed PP-OCRv6 det + rec models');
    // The main fixture uses a standard PDF font for the text-layer test. For
    // OCR rasterisation create a separate PDF with the bundled font embedded.
    const ocrSourceFile = path.join(tempDir, 'ocr-source.pdf');
    const ocrGenScript = [
      'import fitz, sys',
      'd = fitz.open()',
      'p = d.new_page(width=420, height=595)',
      'p.insert_text((42, 80), "RetainPDF OCR pipeline smoke test 2026", fontsize=18, fontname="Noto", fontfile=sys.argv[2])',
      'p.insert_text((42, 120), "Local PP-OCRv6 recognition should read this line.", fontsize=13, fontname="Noto", fontfile=sys.argv[2])',
      'd.save(sys.argv[1])',
    ].join('\n');
    const ocrGen = spawnSync(runtimeStatus.runtime.python, ['-c', ocrGenScript, ocrSourceFile, path.join(root, 'assets', 'NotoSansSC-VF.ttf')], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
    assert.equal(ocrGen.status, 0, ocrGen.stderr || ocrGen.stdout);
    const worker = new PipelineWorker();
    try {
      await worker.request('open', { file: ocrSourceFile });
      const ocrLayout = await worker.request('extractPage', { pageNumber: 1, mode: 'force' });
      assert.equal(ocrLayout.usedOcr, true);
      assert.ok(ocrLayout.blocks.length > 0, 'force OCR should find text on the generated page');
    } finally {
      await worker.terminate();
    }
    console.log('OCR check ok: force OCR returned text blocks.');
  } else {
    console.log('OCR check skipped (set RETAINPDF_TEST_OCR=1 to enable).');
  }
} finally {
  await fs.rm(tempDir, { recursive: true, force: true });
}

console.log('smoke ok: manifest, vendored upstream metadata, DSH gateway, upstream translation + Typst render and OCR extraction passed.');
