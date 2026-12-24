#!/usr/bin/env node
/** OCR provider settings + embedded fallback smoke test (no real cloud credentials). */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OcrProviderStore } from '../src/ocr-providers.mjs';
import { JobManager } from '../src/jobs.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = await fs.mkdtemp(path.join(root, '.ocr-providers-smoke-'));
try {
  const storageFile = path.join(tempDir, 'ocr-providers.json');
  const store = new OcrProviderStore({ config: {}, env: {}, storageFile });
  const initial = store.catalog();
  assert.equal(initial.activeProvider, 'builtin');
  assert.deepEqual(initial.providers.map((p) => p.id), ['builtin', 'mineru', 'paddle', 'glm_ocr']);
  for (const id of ['mineru', 'paddle', 'glm_ocr']) {
    const p = initial.providers.find((x) => x.id === id);
    assert.equal(p.ready, false); assert.ok(p.credential.env.startsWith('RETAIN_'));
  }
  assert.equal(initial.providers.find((x) => x.id === 'mineru').values.language, 'ch');
  assert.equal(initial.providers.find((x) => x.id === 'paddle').values.paddle_model, 'PaddleOCR-VL-1.6');
  assert.throws(() => store.activate('mineru'), (e) => e.status === 422 && e.code === 'ocr-credential-missing');

  const saved = store.save({ providerId: 'mineru', token: 'unit-test-secret-token', options: { model_version: 'pipeline', language: 'en', disable_table: true, disable_formula: 'false' }, activate: true });
  const mineru = saved.providers.find((x) => x.id === 'mineru');
  assert.equal(saved.activeProvider, 'mineru'); assert.equal(mineru.ready, true); assert.equal(mineru.credential.source, 'saved');
  assert.equal(mineru.values.model_version, 'pipeline'); assert.equal(mineru.values.language, 'en'); assert.equal(mineru.values.disable_table, true); assert.equal(mineru.values.disable_formula, false);
  assert.ok(!JSON.stringify(saved).includes('unit-test-secret-token'), 'catalog must never expose the API token');
  const raw = JSON.parse(await fs.readFile(storageFile, 'utf8'));
  assert.equal(raw.tokens.mineru, 'unit-test-secret-token');
  const reloaded = new OcrProviderStore({ config: {}, env: {}, storageFile });
  assert.equal(reloaded.activeProvider, 'mineru');
  assert.equal(reloaded.resolve('').providerName, 'MinerU');
  assert.equal(reloaded.resolve('').label, 'MinerU · pipeline');
  assert.equal(reloaded.credentialFor('mineru'), 'unit-test-secret-token');
  assert.deepEqual(reloaded.health().options.map((o) => o.name), ['model_version', 'language', 'disable_formula', 'disable_table']);

  const paddle = reloaded.save({ providerId: 'paddle', token: 'paddle-test-token', options: { paddle_model: 'paddleocr-vl-1.5', transport: 'official_http', paddle_api_url: 'http://127.0.0.1:9' } });
  assert.equal(paddle.providers.find((x) => x.id === 'paddle').values.paddle_model, 'PaddleOCR-VL-1.5');
  assert.throws(() => reloaded.save({ providerId: 'paddle', options: { transport: 'bad' } }), (e) => e.status === 400 && e.code === 'ocr-option-invalid');
  assert.equal(reloaded.activeProvider, 'mineru');
  reloaded.save({ providerId: 'mineru', token: '' });
  assert.equal(reloaded.activeProvider, 'builtin', 'clearing the active token falls back to bundled offline OCR');
  assert.equal(reloaded.credentialFor('mineru'), '');

  const envStore = new OcrProviderStore({ config: {}, env: { RETAIN_GLM_OCR_API_TOKEN: 'env-glm-token' }, storageFile: path.join(tempDir, 'env.json') });
  assert.equal(envStore.activate('glm_ocr').activeProvider, 'glm_ocr');
  assert.equal(envStore.credentialFor('glm_ocr'), 'env-glm-token');
  assert.equal(envStore.health().credential.source, 'env');
  envStore.save({ providerId: 'glm_ocr', token: 'saved-glm-token', activate: true });
  assert.equal(envStore.credentialFor('glm_ocr'), 'saved-glm-token');

  // JobManager rejects a cloud provider with no token before queueing, and
  // defaults to the embedded offline provider when no OCR provider is passed.
  let llmStreams = 0;
  const ctx = { get: (key) => key === 'llm' ? { listProviders: () => [{ id: 'demo', name: 'Demo' }], listModels: async () => [{ id: 'mock-chat', name: 'Mock Chat' }], async *stream() { llmStreams += 1; yield { type: 'text-delta', text: '译文' }; yield { type: 'finish', reason: { kind: 'stop' } }; } } : undefined };
  const manager = new JobManager(ctx, { historyDir: path.join(tempDir, 'history'), ocrProvidersFile: path.join(tempDir, 'job-providers.json'), version: '2.3.0' });
  await manager.ready;
  const health = await manager.health();
  assert.equal(health.ocr.provider, 'builtin'); assert.equal(health.ocr.detReady, true); assert.equal(health.ocr.recReady, true);
  assert.equal(health.ocrProviders.activeId, 'builtin');
  const dummyPdf = new Uint8Array(Buffer.from('%PDF-1.4\n%%EOF\n'));
  const bad = await manager.createFromBytes(dummyPdf, { filename: 'cloud-unconfigured.pdf', mode: 'auto', provider: 'demo', model: 'mock-chat', ocrProvider: 'mineru' });
  assert.equal(bad.status, 'error'); assert.match(bad.error, /API Token/);
  assert.equal(llmStreams, 0);
  await manager.dispose();
  console.log('ocr providers smoke ok: upstream catalog (builtin/mineru/paddle/glm_ocr), token/options persistence, env fallback, token privacy, validation, offline fallback and JobManager preflight passed.');
} finally {
  await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
}
