#!/usr/bin/env node
/**
 * Multi-task parallel scheduling + persistent history smoke test.
 *
 * Uses real JobManager OCR/text extraction, vendored upstream translation and
 * rendering, and a deterministic mock DSH llm. No network or API key needed.
 * A temporary history directory is used; the user's real history is untouched.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { JobManager } from '../src/jobs.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Keep test jobs under the plugin directory: on Windows the Python sidecar may
// be denied write access to the OS user Temp directory (same reason real jobs
// live in runtime/history rather than os.tmpdir()).
const tempDir = await fs.mkdtemp(path.join(root, '.tasks-smoke-'));
const historyDir = path.join(tempDir, 'history');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let slowCalls = 0;
const mockCtx = {
  get(key) {
    if (key !== 'llm') return undefined;
    return {
      listProviders: () => [{ id: 'demo', name: 'Demo' }],
      listModels: async () => [{ id: 'mock-chat', name: 'Mock Chat' }, { id: 'slow-chat', name: 'Slow Chat' }],
      async *stream(options) {
        const user = options.messages?.flatMap((m) => m.content || []).map((c) => c.text || '').join('\n') || '';
        if (options.model === 'slow-chat') {
          slowCalls += 1;
          const until = Date.now() + 15000;
          while (Date.now() < until) {
            await sleep(100);
            yield { type: 'text-delta', text: '' };
          }
        }
        yield { type: 'text-delta', text: '并行历史任务中文译文。' };
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
    };
  },
};

async function makePdf(label) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 595]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(`RetainPDF parallel history ${label}`, { x: 42, y: 510, size: 16, font });
  page.drawText('Multiple jobs can run and be reviewed from local history.', { x: 42, y: 474, size: 11, font });
  return new Uint8Array(await doc.save());
}

async function waitFor(predicate, message, timeoutMs = 90000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await predicate()) return;
    await sleep(50);
  }
  throw new Error(`Timed out waiting for ${message}`);
}

const managers = [];
function newManager(config = {}) {
  const manager = new JobManager(mockCtx, { historyDir, version: '2.2.0', maxParallelJobs: 2, maxHistoryJobs: 10, ...config });
  managers.push(manager);
  return manager;
}

try {
  const first = newManager();
  await first.ready;
  const meta = (filename, extra = {}) => ({
    filename, target: 'zh-CN', targetLanguage: 'zh-CN', pages: '1', mode: 'off', provider: 'demo', model: 'mock-chat', glossary: '', sessionId: 'task-smoke', ...extra,
  });
  const bytesA = await makePdf('A');
  const bytesB = await makePdf('B');
  const bytesC = await makePdf('C');
  const wideDefaults = new JobManager(mockCtx, { historyDir: path.join(tempDir, 'wide-default-history'), version: '2.5.0' });
  managers.push(wideDefaults);
  await wideDefaults.ready;
  assert.equal(wideDefaults.maxParallelJobs, 16, 'default simultaneous jobs widened to 16');
  assert.equal(wideDefaults.maxUnfinishedJobs, 128, 'default unfinished jobs widened to 128');
  assert.equal(wideDefaults.extractionLimit, 4, 'default parallel OCR extraction workers = 4');
  const wideCapped = new JobManager(mockCtx, { historyDir: path.join(tempDir, 'wide-cap-history'), version: '2.5.0', maxParallelJobs: 99999, maxPendingJobs: 99999, extractionConcurrency: 99999 });
  managers.push(wideCapped);
  await wideCapped.ready;
  assert.equal(wideCapped.maxParallelJobs, 256);
  assert.equal(wideCapped.maxUnfinishedJobs, 1024);
  assert.equal(wideCapped.extractionLimit, 32);

  let maxActive = 0;
  let maxRunning = 0;
  let maxExtractions = 0;
  let sawQueuedBehindRunning = false;
  let debugTick = 0;
  const sampler = setInterval(() => {
    maxActive = Math.max(maxActive, first.activeJobs);
    maxRunning = Math.max(maxRunning, first.running.size);
    maxExtractions = Math.max(maxExtractions, first.extractionActive);
    const statuses = [...first.jobs.values()].map((j) => j.status);
    if (statuses.filter((s) => s === 'queued').length === 1 && first.activeJobs === 2) sawQueuedBehindRunning = true;
    if (process.env.RETAINPDF_TASKS_VERBOSE && (debugTick += 1) % 10 === 0) {
      console.error('TASKS', [...first.jobs.values()].map((j) => `${j.filename}:${j.status}:${j.progress?.stage}:${j.progress?.overall}${j.error ? `:${j.error.slice(0, 240)}` : ''}`).join(' | '));
    }
  }, 10);

  const jobA = await first.createFromBytes(bytesA, meta('parallel-A.pdf'));
  const jobB = await first.createFromBytes(bytesB, meta('parallel-B.pdf'));
  const jobC = await first.createFromBytes(bytesC, meta('parallel-C.pdf'));
  await waitFor(() => first.activeJobs === 2, 'two simultaneously active jobs', 10000);
  const early = await first.listJobs();
  assert.equal(early.filter((j) => ['queued'].includes(j.status)).length, 1, 'third job must wait in the queue while two run');
  assert.equal(early.find((j) => j.id === jobC.id).queuePosition, 1, 'queued job must expose its queue position');
  assert.deepEqual(early.slice(0, 2).map((j) => j.id).sort(), [jobA.id, jobB.id].sort(), 'active jobs must be listed before history');
  await waitFor(() => [jobA, jobB, jobC].every((j) => j.status === 'done'), 'all three jobs done', 120000);
  if (process.env.RETAINPDF_TASKS_VERBOSE) console.error('CHECKPOINT all done');
  await waitFor(() => first.activeJobs === 0 && first.running.size === 0, 'scheduler drained', 10000);
  if (process.env.RETAINPDF_TASKS_VERBOSE) console.error('CHECKPOINT scheduler drained');
  clearInterval(sampler);
  assert.equal(maxActive, 2, `expected peak parallel execution of 2, saw ${maxActive}`);
  assert.equal(maxExtractions, 2, `two OCR/extraction workers should run simultaneously, saw ${maxExtractions}`);
  assert.equal(maxRunning, 2, `expected two concurrent run promises, saw ${maxRunning}`);
  assert.equal(sawQueuedBehindRunning, true, 'third task should be observed queued behind two active tasks');
  if (process.env.RETAINPDF_TASKS_VERBOSE) console.error('CHECKPOINT assertions basic');
  for (const job of [jobA, jobB, jobC]) {
    assert.equal(job.status, 'done', `${job.filename}: ${job.error || job.progress?.message}`);
    assert.ok(job.stats?.translatedBlocks >= 1);
    assert.ok(job.stats?.elapsedMs >= 0);
    assert.ok(job.completedAt > 0);
    const art = await first.artifact(job.id, 'pdf');
    assert.ok(art?.file && (await fs.stat(art.file)).size > 500, `${job.filename} PDF artifact must exist`);
    assert.equal((await fs.readFile(path.join(job.dir, 'meta.json'), 'utf8')).includes('并行历史任务中文译文'), true, 'meta.json must persist translations for history preview');
    if (process.env.RETAINPDF_TASKS_VERBOSE) console.error('CHECKPOINT artifacts checked', job.filename);
  }
  const order = [...first.jobs.values()].sort((a, b) => a.completedAt - b.completedAt).map((j) => j.id);
  const oldest = order[0];
  const middle = order[1];
  const newest = order[2];
  assert.ok(oldest && middle && newest);

  // Dispose must retain completed history and artifacts.
  await first.dispose();
  if (process.env.RETAINPDF_TASKS_VERBOSE) console.error('CHECKPOINT disposed first');
  const saved = newManager({ maxHistoryJobs: 10 });
  await saved.ready;
  if (process.env.RETAINPDF_TASKS_VERBOSE) console.error('CHECKPOINT loaded saved');
  const restored = await saved.listJobs();
  assert.equal(restored.length, 3, 'completed jobs must reload from disk after plugin dispose/restart');
  assert.ok(restored.every((j) => j.status === 'done' && j.resultReady), 'restored jobs must be viewable as completed');
  for (const entry of restored) {
    const job = saved.jobs.get(entry.id);
    const result = saved.result(job);
    assert.ok(result && result.pages.length >= 1, 'historical result must expose layout pages');
    assert.ok(result.pages[0].blocks.some((b) => b.translation.includes('并行历史任务中文译文')), 'historical preview must include translations');
    assert.ok(result.downloads.pdf && result.downloads.markdown && result.downloads.word, 'historical files must remain downloadable');
    const art = await saved.artifact(entry.id, 'pdf');
    assert.ok(art && (await fs.readFile(art.file)).subarray(0, 5).toString('latin1') === '%PDF-');
    const md = await saved.artifact(entry.id, 'markdown');
    assert.match(await fs.readFile(md.file, 'utf8'), /并行历史任务中文译文/);
    const docx = await saved.artifact(entry.id, 'word');
    assert.ok(docx && (await fs.stat(docx.file)).size > 500);
  }
  const png = await saved.preview(newest, 1, 'target');
  if (process.env.RETAINPDF_TASKS_VERBOSE) console.error('CHECKPOINT preview done');
  assert.ok(png && png.subarray(1, 4).toString('latin1') === 'PNG', 'history preview must render on demand after reload');

  // An in-flight task interrupted by unload becomes an explicit failed history row.
  const slow = await saved.createFromBytes(bytesA, meta('interrupted-slow.pdf', { model: 'slow-chat' }));
  await waitFor(() => slow.status === 'extracting' || slow.status === 'translating' || slowCalls > 0, 'slow task started', 15000);
  await saved.dispose();
  assert.equal(slow.status, 'error', 'unloaded running job must be marked interrupted');
  assert.match(slow.error, /中断/);
  assert.equal((await saved.listJobs()).length, 4);

  // Retention by count, then remove one finished task, reject deleting an active one, cancel and clear.
  const limited = newManager({ maxHistoryJobs: 2 });
  await limited.ready;
  const kept = await limited.listJobs();
  assert.equal(kept.length, 2, 'history limit must bound persisted tasks');
  assert.ok(kept.some((j) => j.id === slow.id), 'most recently interrupted job should be retained');
  assert.ok(!(await fspExists(path.join(historyDir, oldest))), 'evicted oldest history directory must be removed');
  const doneKept = kept.find((j) => j.status === 'done');
  assert.ok(doneKept, 'one completed task should remain alongside interrupted newest task');
  assert.equal(await limited.deleteJob(doneKept.id), true);
  assert.equal(await limited.deleteJob(doneKept.id), false);
  assert.ok(!(await fspExists(path.join(historyDir, doneKept.id))));

  const active = await limited.createFromBytes(bytesB, meta('active-cancel-delete.pdf'));
  await waitFor(() => active.status === 'extracting' || active.status === 'translating', 'active task started', 15000);
  await assert.rejects(() => limited.deleteJob(active.id), (error) => error.status === 409 && error.code === 'active');
  assert.equal(await limited.cancel(active.id), true);
  await waitFor(() => !limited.running.has(active.id), 'cancelled task worker stopped', 30000);
  assert.ok(['cancelled', 'error'].includes(active.status));
  // If cancellation won just before dispose, the row is cancelled; otherwise an aborted
  // pipeline error is still terminal history. In normal operation it is cancelled.
  await waitFor(() => limited.running.size === 0, 'all canceled', 10000);
  assert.equal(active.status, 'cancelled', 'explicit cancel should produce cancelled status');
  const removed = await limited.clearHistory();
  assert.ok(removed >= 2, `clearHistory should remove all terminal rows, removed=${removed}`);
  const left = await limited.listJobs();
  assert.ok(left.every((j) => ['done', 'error', 'cancelled'].includes(j.status) === false), 'only active jobs may survive clearHistory');
  const remainingDirs = (await fs.readdir(historyDir)).filter((name) => /^[a-f0-9]{16}$/i.test(name));
  assert.equal(remainingDirs.length, 0, 'clearHistory must remove persisted job directories');

  console.log('tasks smoke ok: peak parallel=2, three-job queue, completed history reload, on-demand preview, DOCX/PDF/Markdown downloads, interrupted-task history, count retention, delete/cancel/clear passed.');
} finally {
  for (const manager of managers) {
    try { await manager.dispose(); } catch {}
  }
  if (process.env.RETAINPDF_TASKS_VERBOSE || process.env.RETAINPDF_TASKS_KEEP) console.error('tasks smoke temp kept at', tempDir);
  else await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
}

async function fspExists(target) {
  try { await fs.access(target); return true; } catch { return false; }
}
