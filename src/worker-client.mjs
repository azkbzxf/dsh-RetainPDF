/**
 * Tiny promise RPC client for the document pipeline worker.
 */
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function abortError() {
  return new DOMException('Aborted', 'AbortError');
}

export class PipelineWorker {
  constructor({ onEvent } = {}) {
    const child = fork(fileURLToPath(new URL('./pipeline-worker.mjs', import.meta.url)), [], {
      execPath: process.env.RETAINPDF_NODE_BIN || process.execPath,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PYTHONDONTWRITEBYTECODE: '1' },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      windowsHide: true,
    });
    child.stderr?.on('data', () => {});
    // Worker-like facade around the isolated child process.
    this.worker = {
      on: (event, handler) => child.on(event, handler),
      once: (event, handler) => child.once(event, handler),
      onMessage: (handler) => child.on('message', handler),
      postMessage: (message) => {
        if (!child.connected) throw new Error('Document pipeline child process is disconnected.');
        child.send(message);
      },
      terminate: () => new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
        child.once('exit', () => resolve());
        try { child.kill(); } catch { resolve(); }
      }),
    };
    this.pending = new Map();
    this.nextId = 1;
    this.onEvent = onEvent;
    this.stopped = false;
    this.worker.onMessage((message) => this.handleMessage(message));
    this.worker.on('error', (error) => this.fail(error));
    this.worker.on('exit', (code) => {
      if (!this.stopped) this.fail(new Error(`Document pipeline worker exited unexpectedly (code ${code}).`));
    });
  }

  handleMessage(message) {
    if (!message) return;
    if (message.value && typeof message.value.pngBase64 === 'string') {
      message.value.png = Buffer.from(message.value.pngBase64, 'base64');
      delete message.value.pngBase64;
    }
    if (message.event) {
      try { this.onEvent?.(message); } catch {}
      return;
    }
    const entry = this.pending.get(message.id);
    if (!entry) return;
    this.pending.delete(message.id);
    if (message.ok) {
      entry.resolve(message.value);
      return;
    }
    const error = new Error(message.error?.message || 'Document pipeline failed.');
    if (message.error?.name) error.name = message.error.name;
    if (message.error?.stack) error.stack = message.error.stack;
    if (message.error?.code) error.code = message.error.code;
    entry.reject(error);
  }

  fail(error) {
    if (this.stopped) return;
    this.stopped = true;
    const reason = error instanceof Error ? error : new Error(String(error));
    for (const entry of this.pending.values()) entry.reject(reason);
    this.pending.clear();
  }

  request(method, args = {}) {
    if (this.stopped) return Promise.reject(new Error('Document pipeline worker has stopped.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.worker.postMessage({ id, method, args });
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  terminate(reason) {
    if (this.stopped) return Promise.resolve();
    this.stopped = true;
    const failure = reason || new Error('Document pipeline worker was terminated.');
    for (const entry of this.pending.values()) entry.reject(failure);
    this.pending.clear();
    return this.worker.terminate().then(() => undefined, () => undefined);
  }

  cancel() {
    // Prefer a graceful exit; if the worker is inside a long native OCR call
    // close() falls back to terminate() after the timeout.
    return this.close(1500);
  }

  /**
   * Graceful normal shutdown: close PDF.js documents, then let the worker
   * thread exit naturally. Forced worker.terminate() is only a timeout
   * fallback because terminating native canvas workers concurrently can
   * trigger an access violation in the Host process.
   */
  close(timeoutMs = 8000) {
    if (this.stopped) return Promise.resolve();
    this.stopped = true;
    const failure = new Error('Document pipeline worker was closed.');
    for (const entry of this.pending.values()) entry.reject(failure);
    this.pending.clear();
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.worker.terminate().then(finish, finish);
      }, timeoutMs);
      this.worker.once('exit', finish);
      try {
        this.worker.postMessage({ id: this.nextId++, method: 'shutdown', args: {} });
      } catch {
        this.worker.terminate().then(finish, finish);
      }
    });
  }
}
