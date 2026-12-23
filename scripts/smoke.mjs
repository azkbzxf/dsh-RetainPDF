#!/usr/bin/env node
/**
 * Self-contained smoke test for dsh-RetainPDF. It needs no DSH session, API key
 * or OCR model: a born-digital PDF is generated locally, processed by the real
 * worker pipeline, rebuilt with a Chinese font and rasterised again.
 *
 * Set RETAINPDF_TEST_OCR=1 to additionally exercise local PP-OCRv6 when its
 * models are installed.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { parsePageSpec } from '../src/jobs.mjs';
import { protectText, restoreText, hasValidPlaceholders, missingTokens } from '../src/layout.mjs';
import { wrapText, layoutTranslatedBlock, fitTextToFont } from '../src/pdfout.mjs';
import { pdfFontkit } from '../src/fontkit-adapter.mjs';
import { resolveTargetLanguage, listConfiguredModels } from '../src/translator.mjs';
import { ocrTestInfo } from '../src/ocr.mjs';
import { PipelineWorker } from '../src/worker-client.mjs';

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

const protectedSample = protectText('See [12] at https://example.com and $x+1$.');
assert.equal(protectedSample.tokens.length, 3);
assert.equal(restoreText('见⟦2⟧，网址⟦1⟧，公式⟦0⟧。', protectedSample.tokens), '见[12]，网址https://example.com，公式$x+1$。');
assert.ok(hasValidPlaceholders('⟦0⟧ ⟦1⟧ ⟦2⟧', 3));
assert.ok(!hasValidPlaceholders('⟦1⟧ ⟦0⟧ ⟦2⟧', 3), 'reordered placeholders are rejected');
assert.ok(!hasValidPlaceholders('⟦0⟧ ⟦1⟧ ⟦2⟧ ⟦2⟧', 3), 'duplicated placeholders are rejected');
assert.deepEqual(missingTokens('⟦0⟧ and ⟦2⟧', 3), [1]);
const richMath = 'Given $$E=mc^2$$ and \\begin{equation}a=b\\end{equation}, let \\alpha + \\frac{x}{y} stay inline with `npm test` [3].';
const richMasked = protectText(richMath);
assert.ok(richMasked.tokens.length >= 5, 'display math, environments, LaTeX commands and inline code must be protected');
assert.equal(restoreText(richMasked.masked, richMasked.tokens), richMath);
assert.ok(!/E=mc|\\alpha|\\frac|npm test/.test(richMasked.masked), 'protected formulas and code must not leak into translatable text');

assert.equal(resolveTargetLanguage('zh-CN', [{ text: 'hello' }]), 'zh-CN');
assert.equal(resolveTargetLanguage('auto', [{ text: '这是一段关于气候变化与生物多样性的中文摘要。' }]), 'en');
assert.equal(resolveTargetLanguage('auto', [{ text: 'Climate change threatens global biodiversity.' }]), 'zh-CN');

const fakeFont = { widthOfTextAtSize: (text, size) => Array.from(text).reduce((sum, ch) => sum + (ch.codePointAt(0) > 255 ? size : size * 0.55), 0) };
const wrapped = wrapText('这是一段需要换行的中文测试，确保标点不会出现在下一行开头。', fakeFont, 10, 70);
assert.ok(wrapped.length > 1);
for (const line of wrapped.slice(1)) assert.ok(!/^[，。、；：！？）】》」』,.!?;:)]/.test(line), `bad line start: ${line}`);
const overflow = layoutTranslatedBlock(
  { id: 'b0', fontSize: 10, align: 'left', bbox: { x0: 30, y0: 500, x1: 280, y1: 610 } },
  '这是一段特别长、需要被截断的译文。'.repeat(120),
  fakeFont, [], 400,
);
assert.equal(overflow.truncated, true);
assert.ok(overflow.lines.length * overflow.lineHeight <= 110 + 10 * 1.6 + 0.01);
const fakeGlyphFont = { embedder: { font: { hasGlyphForCodePoint: (cp) => cp !== 0x1d43 && cp !== 0x1d47 } } };
assert.equal(fitTextToFont('Kinosianᵃ,* Pearseᵃ Wolfᵇ', fakeGlyphFont), 'Kinosiana,* Pearsea Wolfb', 'unsupported modifier letters fall back to plain Latin');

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
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-retainpdf-smoke-'));
try {
  const sourceDoc = await PDFDocument.create();
  const page = sourceDoc.addPage([420, 595]);
  sourceDoc.registerFontkit(pdfFontkit);
  // Embed the bundled font so the generated page rasterises even when the
  // viewer has no external standard-font data available.
  const font = await sourceDoc.embedFont(await fs.readFile(path.join(root, 'assets', 'NotoSansSC-VF.ttf')), { subset: true });
  page.drawText('RetainPDF layout preservation smoke test', { x: 42, y: 520, size: 17, font, color: rgb(0.08, 0.1, 0.13) });
  page.drawText('Layout-preserving PDF translation with local OCR and DSH models.', { x: 42, y: 486, size: 11, font });
  page.drawText('The second paragraph checks paragraph grouping and Chinese text embedding.', { x: 42, y: 462, size: 11, font });
  page.drawText('Original page geometry, figures and footer remain in place.', { x: 42, y: 52, size: 9, font });
  const sourceFile = path.join(tempDir, 'source.pdf');
  await fs.writeFile(sourceFile, await sourceDoc.save());

  const worker = new PipelineWorker();
  try {
    const opened = await worker.request('open', { file: sourceFile });
    assert.equal(opened.numPages, 1);
    const layout = await worker.request('extractPage', { pageNumber: 1, mode: 'auto' });
    assert.equal(layout.usedOcr, false);
    assert.ok(layout.blocks.length >= 3);
    assert.ok(layout.blocks.some((b) => b.text.includes('RetainPDF layout preservation')));
    for (const block of layout.blocks) {
      block.translation = block.kind === 'heading'
        ? 'RetainPDF 保留版式测试标题'
        : '这是一段用于验证中文回填、换行、标点处理与字体子集嵌入的译文。';
    }
    const outputFile = path.join(tempDir, 'translated.pdf');
    const built = await worker.request('buildPdf', {
      originalFile: sourceFile,
      pages: [layout],
      outputFile,
      meta: { title: 'smoke test' },
    });
    assert.ok(built.outputBytes > 1000);
    assert.ok(built.stats.blocks >= 3);
    assert.ok(built.stats.linesDrawn >= 3);
    assert.equal(typeof built.stats.truncated, 'number');
    const output = await fs.readFile(outputFile);
    assert.equal(output.subarray(0, 5).toString('latin1'), '%PDF-');
    const png = await worker.request('renderPng', { file: outputFile, pageNumber: 1, scale: 1 });
    assert.equal(Buffer.from(png.png).subarray(1, 4).toString('latin1'), 'PNG');
    assert.ok(png.png.length > 8000, 'rendered translated page should contain visible text');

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
    const worker = new PipelineWorker();
    try {
      await worker.request('open', { file: sourceFile });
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

console.log('smoke ok: manifest, docs, helpers, model filter and worker PDF pipeline passed.');
