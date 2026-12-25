/**
 * Loopback OpenAI-compatible gateway backed by the model routes configured in
 * DeepSeek Harness. Upstream RetainPDF constructs its own prompts and speaks
 * OpenAI chat completions; every request is forwarded to ctx.get('llm').stream
 * so the plugin never needs an API key or a direct provider endpoint.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const MAX_BODY_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_MS = 240_000;

function textFromContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part === 'object') {
        if (typeof part.text === 'string') return part.text;
        if (typeof part.content === 'string') return part.content;
      }
      return '';
    }).join('');
  }
  return '';
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Upstream gateway request body is too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function collectModelText(ctx, selection, body, signal, onUsage) {
  const llm = ctx.get('llm');
  if (!llm) throw new Error('DSH LLM service is not available');
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const system = messages
    .filter((m) => m && m.role === 'system')
    .map((m) => textFromContent(m.content))
    .filter(Boolean)
    .join('\n\n');
  const conversation = messages
    .filter((m) => m && m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: [{ type: 'text', text: textFromContent(m.content) }],
    }));
  if (conversation.length === 0) conversation.push({ role: 'user', content: [{ type: 'text', text: '' }] });

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  signal?.addEventListener('abort', onAbort, { once: true });
  let totalTimer = null;
  let text = '';
  const completedBlocks = [];
  let finish = null;
  try {
    totalTimer = setTimeout(() => controller.abort(), MAX_TOTAL_MS);
    const options = {
      provider: selection.provider,
      model: selection.model,
      ...(system ? { system } : {}),
      messages: conversation,
      signal: controller.signal,
    };
    for await (const chunk of llm.stream(options)) {
      if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text;
      else if (chunk?.type === 'block-end' && chunk.block?.type === 'text' && typeof chunk.block.text === 'string') completedBlocks.push(chunk.block.text);
      else if (chunk?.type === 'usage' && chunk.usage) onUsage?.(chunk.usage);
      else if (chunk?.type === 'finish') finish = chunk.reason;
    }
  } finally {
    if (totalTimer) clearTimeout(totalTimer);
    signal?.removeEventListener('abort', onAbort);
  }
  if (finish?.kind === 'error' || finish?.kind === 'aborted') {
    const failure = finish.failure || {};
    throw Object.assign(new Error(`${failure.code || 'LLM_ERROR'}: ${failure.message || 'model call failed'}`), { code: failure.code });
  }
  if (finish?.kind === 'max-tokens') {
    throw Object.assign(new Error('MAX_TOKENS: upstream model response was truncated'), { code: 'MAX_TOKENS' });
  }
  if (!text.trim() && completedBlocks.length) text = completedBlocks.join('');
  return text;
}

function sendJson(res, status, value) {
  const payload = Buffer.from(JSON.stringify(value), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

/**
 * Start the loopback model gateway for one pipeline run.
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export async function startDshGateway(ctx, selection, options = {}) {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'GET' && (url.pathname === '/v1/models' || url.pathname === '/models')) {
        const modelId = `${selection.provider}/${selection.model}`;
        sendJson(res, 200, {
          object: 'list',
          data: [{ id: modelId, object: 'model', owned_by: selection.provider, created: Math.floor(Date.now() / 1000) }],
        });
        return;
      }
      if (req.method !== 'POST' || !(url.pathname === '/v1/chat/completions' || url.pathname === '/chat/completions')) {
        sendJson(res, 404, { error: { message: 'Not found', type: 'invalid_request_error' } });
        return;
      }
      const raw = await readBody(req);
      let body;
      try { body = JSON.parse(raw || '{}'); } catch { sendJson(res, 400, { error: { message: 'Invalid JSON body', type: 'invalid_request_error' } }); return; }
      const content = await collectModelText(ctx, selection, body, controller.signal, options.onUsage);
      if (controller.signal.aborted) { sendJson(res, 499, { error: { message: 'Aborted', type: 'abort' } }); return; }
      const id = `chatcmpl-${crypto.randomBytes(8).toString('hex')}`;
      const created = Math.floor(Date.now() / 1000);
      const model = `${selection.provider}/${selection.model}`;
      if (body.stream === true) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        const base = { id, object: 'chat.completion.chunk', created, model };
        res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      sendJson(res, 200, {
        id,
        object: 'chat.completion',
        created,
        model,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      });
    } catch (error) {
      if (res.headersSent) { try { res.end(); } catch {} return; }
      const aborted = error?.name === 'AbortError' || controller.signal.aborted;
      sendJson(res, aborted ? 499 : 502, {
        error: {
          message: error?.message || String(error),
          type: aborted ? 'abort' : 'upstream_error',
          code: error?.code || (aborted ? 'ABORTED' : 'LLM_GATEWAY_ERROR'),
        },
      });
    }
  });

  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Failed to bind local DSH model gateway');
  }
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    options.signal?.removeEventListener('abort', onExternalAbort);
    controller.abort();
    await new Promise((resolve) => server.close(() => resolve()));
  };
  return { url: `http://127.0.0.1:${address.port}/v1`, close };
}
