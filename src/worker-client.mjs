/**
 * Tiny promise RPC client for the document pipeline worker.
 */
import { Worker } from 'node:worker_threads';

function abortError() {
  return new DOMException('Aborted', 'AbortError');
}

export class PipelineWorker {
  constructor({ onEvent } = {}) {
    this.worker = new Worker(new URL('./pipeline-worker.mjs', import.meta.url));
    this.pending = new Map();
    this.nextId = 1;
    this.onEvent = onEvent;
    this.stopped = false;
    this.worker.on('message', (message) => this.handleMessage(message));
    this.worker.on('error', (error) => this.fail(error));
    this.worker.on('exit', (code) => {
      if (!this.stopped) this.fail(new Error(`Document pipeline worker exited unexpectedly (code ${code}).`));
    });
  }

  handleMessage(message) {
    if (!message) return;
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
    return this.terminate(abortError());
  }
}
