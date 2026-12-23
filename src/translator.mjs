/**
 * Translation through the model routes already configured in DeepSeek Harness.
 * The plugin never stores API keys and never calls a provider endpoint
 * directly: every request goes through `ctx.llm.stream()`.
 */
import { hasValidPlaceholders, protectText, restoreText } from './layout.mjs';

export const TARGET_LANGUAGES = {
  auto: '自动检测',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  ru: 'Русский',
  pt: 'Português',
};

const LANGUAGE_NAMES = {
  'zh-CN': 'Simplified Chinese (简体中文)',
  'zh-TW': 'Traditional Chinese (繁體中文)',
  en: 'English',
  ja: 'Japanese (日本語)',
  ko: 'Korean (한국어)',
  de: 'German (Deutsch)',
  fr: 'French (Français)',
  es: 'Spanish (Español)',
  ru: 'Russian (Русский)',
  pt: 'Portuguese (Português)',
};

/** Choose the target language, resolving "auto" from the document's script. */
export function resolveTargetLanguage(requested, blocks) {
  if (requested && requested !== 'auto') return TARGET_LANGUAGES[requested] ? requested : 'zh-CN';
  let cjk = 0, latin = 0;
  for (const block of blocks) {
    for (const ch of block.text) {
      if (/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/.test(ch)) cjk += 1;
      else if (/[A-Za-z\u00c0-\u024f]/.test(ch)) latin += 1;
    }
  }
  // CJK text is information-dense; 22% of characters is already a Chinese
  // document with English metadata/abstracts.
  return cjk > 0 && cjk / Math.max(1, cjk + latin) > 0.22 ? 'en' : 'zh-CN';
}

export async function listConfiguredModels(ctx, sessionId) {
  const llm = ctx.get('llm');
  if (!llm) return { available: false, models: [], default: null, reason: 'DSH LLM service is not mounted' };
  let providers = [];
  try { providers = llm.listProviders(); } catch {}
  const models = [];
  for (const provider of providers) {
    let list = [];
    try { list = await llm.listModels(provider.id); } catch {}
    for (const model of list) {
      // Provider catalogs can include image/audio/embedding endpoints. DSH's
      // catalog entry has no chat flag, so keep only likely text chat models.
      if (isNonChatModel(model)) continue;
      models.push({
        provider: provider.id,
        providerName: provider.name || provider.id,
        id: model.id,
        name: model.name || model.id,
        description: model.description || '',
        inputModalities: model.inputModalities || undefined,
      });
    }
  }
  let selected = null;
  try {
    const agent = sessionId ? ctx.get('agents')?.get(sessionId) : undefined;
    const current = agent?.model?.current?.();
    if (current?.provider && current?.model) selected = { provider: current.provider, model: current.model };
  } catch {}
  if (!selected) {
    try {
      const current = ctx.get('agentDefaultModel')?.currentSelection?.();
      if (current?.provider && current?.model) selected = { provider: current.provider, model: current.model };
    } catch {}
  }
  // If the live model is not advertised by its provider's catalog, still
  // include it so the model currently used by the session stays selectable.
  if (selected && !models.some((m) => m.provider === selected.provider && m.id === selected.model)) {
    models.unshift({ provider: selected.provider, providerName: selected.provider, id: selected.model, name: selected.model, description: 'Current DSH session model', unlisted: true });
  }
  if (!selected && models.length > 0) selected = { provider: models[0].provider, model: models[0].id };
  return { available: true, models, default: selected };
}

const NON_CHAT_ID = /(?:^|[-_/])(?:image(?:[-_]?(?:gen(?:eration)?|edit))?|imagen|dall-?e|flux|seedream|midjourney|stable-diffusion|tts|text-to-speech|speech|whisper|audio|voice|music|suno|embed(?:ding)?|rerank(?:er)?|moderation|ocr)(?:$|[-_/])/i;
const NON_CHAT_NAME = /(?:生图|图像生成|文生图|图片生成|语音合成|语音生成|文字转语音|配音|音乐生成|嵌入模型|重排序|文生视频|视频生成)/;

function isNonChatModel(model) {
  const id = String(model?.id || '');
  const name = String(model?.name || '');
  return NON_CHAT_ID.test(id) || NON_CHAT_ID.test(name) || /(?:^|[\s\-_/.])image(?:$|[\s\-_/.])/i.test(name) || NON_CHAT_NAME.test(name);
}

function cleanRawModelText(raw) {
  return String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function parseTranslationPayload(raw, expectedIds) {
  let text = cleanRawModelText(raw);
  // Remove a leading/trailing markdown fence while keeping the JSON payload.
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fence) text = fence[1].trim();
  const candidates = [text];
  for (const open of ['{', '[']) {
    const start = text.indexOf(open);
    const end = text.lastIndexOf(open === '{' ? '}' : ']');
    if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1));
  }
  const map = new Map();
  const expected = new Set(expectedIds.map(String));
  const consume = (value) => {
    if (!value) return false;
    if (Array.isArray(value)) {
      for (const entry of value) {
        if (!entry || typeof entry !== 'object') continue;
        const id = entry.id ?? entry.key ?? entry.blockId;
        const translated = entry.text ?? entry.translation ?? entry.translated ?? entry.target;
        if (id !== undefined && typeof translated === 'string') map.set(String(id), translated);
      }
      return map.size > 0;
    }
    if (typeof value === 'object') {
      if (Array.isArray(value.translations)) return consume(value.translations);
      if (Array.isArray(value.blocks)) return consume(value.blocks);
      if (Array.isArray(value.results)) return consume(value.results);
      let accepted = false;
      for (const [key, val] of Object.entries(value)) {
        if (!expected.has(key)) continue;
        if (typeof val === 'string') { map.set(key, val); accepted = true; }
        else if (val && typeof val === 'object' && typeof val.text === 'string') { map.set(key, val.text); accepted = true; }
      }
      return accepted;
    }
    return false;
  };
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (consume(parsed)) break;
    } catch {}
  }
  return map;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const onAbort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const MODEL_IDLE_TIMEOUT_MS = 90_000;
const MODEL_TOTAL_TIMEOUT_MS = 180_000;

function isTransientFailure(code) {
  return /^(RATE_LIMIT|TIMEOUT|NETWORK|OVERLOADED|UNAVAILABLE)$/.test(code || '') || /^HTTP_5\d\d$/.test(code || '');
}

function isTransientError(error) {
  const code = String(error?.code || '');
  if (isTransientFailure(code)) return true;
  if (/^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|EPIPE|UND_ERR_)/i.test(code)) return true;
  return /rate.?limit|too many requests|overloaded|temporarily unavailable|timed? ?out|network error|fetch failed|socket hang up/i.test(String(error?.message || ''));
}

async function streamModelText(ctx, selection, system, user, signal) {
  const llm = ctx.get('llm');
  if (!llm) throw new Error('DSH LLM service is not available');
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    let text = '';
    const completedBlocks = [];
    let finish = null;
    let timedOut = false;
    const controller = new AbortController();
    const onOuterAbort = () => controller.abort();
    signal?.addEventListener('abort', onOuterAbort, { once: true });
    let idleTimer = null;
    let totalTimer = null;
    const armIdleTimeout = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { timedOut = true; controller.abort(); }, MODEL_IDLE_TIMEOUT_MS);
    };
    try {
      const options = {
        provider: selection.provider,
        model: selection.model,
        system,
        messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
        signal: controller.signal,
      };
      armIdleTimeout();
      totalTimer = setTimeout(() => { timedOut = true; controller.abort(); }, MODEL_TOTAL_TIMEOUT_MS);
      for await (const chunk of llm.stream(options)) {
        armIdleTimeout();
        if (chunk.type === 'text-delta') text += chunk.text;
        else if (chunk.type === 'block-end' && chunk.block?.type === 'text') completedBlocks.push(chunk.block.text);
        else if (chunk.type === 'finish') finish = chunk.reason;
      }
    } catch (error) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (timedOut) {
        lastError = Object.assign(new Error('TIMEOUT: the model response timed out'), { code: 'TIMEOUT' });
        if (attempt < 2) { await sleep(1200 * (attempt + 1), signal); continue; }
        throw lastError;
      }
      if (error?.name === 'AbortError') throw new DOMException('Aborted', 'AbortError');
      lastError = error;
      if (attempt < 2 && isTransientError(error)) { await sleep(1200 * (attempt + 1), signal); continue; }
      throw error;
    } finally {
      if (idleTimer) clearTimeout(idleTimer);
      if (totalTimer) clearTimeout(totalTimer);
      signal?.removeEventListener('abort', onOuterAbort);
    }
    if (finish?.kind === 'max-tokens') {
      const failure = new Error('MAX_TOKENS: the model output was truncated before the JSON payload finished');
      failure.code = 'MAX_TOKENS';
      throw failure;
    }
    if (finish?.kind === 'error' || finish?.kind === 'aborted') {
      const failure = finish.failure || { code: 'UNKNOWN', message: 'The model stream did not finish' };
      lastError = new Error(`${failure.code || 'LLM_ERROR'}: ${failure.message || 'model call failed'}`);
      lastError.code = failure.code;
      if (attempt < 2 && isTransientFailure(failure.code)) { await sleep(1200 * (attempt + 1), signal); continue; }
      throw lastError;
    }
    if (!text.trim() && completedBlocks.length) text = completedBlocks.join('');
    return text;
  }
  throw lastError || new Error('Model call failed');
}

function systemPrompt(targetCode, glossary, compact) {
  const target = LANGUAGE_NAMES[targetCode] || targetCode;
  const glossaryText = glossary && glossary.trim()
    ? `\nThe user supplied this terminology glossary; apply it consistently whenever a source term appears:\n${glossary.trim()}\n`
    : '';
  return [
    'You are a professional academic translator working inside a layout-preserving PDF translation plugin.',
    `Translate each source text block faithfully, naturally and fluently into ${target}.`,
    'Preserve the meaning, technical terminology, names, numbers and citation semantics.',
    'Keep variables, gene/protein names, chemical formulas, units, register or code identifiers and equations in their original form; translate surrounding prose but never invent results or explanations.',
    'Use standard academic style in the target language. A line fragment is part of a larger paragraph: translate it as a natural fragment, do not complete or merge it with other blocks.',
    'Write ordinary Unicode text without Markdown formatting. Do not turn footnote markers into superscript modifier letters such as ᵃ/ᵇ; keep them as plain ASCII letters or the original symbols.',
    'Placeholders of the form ⟦0⟧, ⟦1⟧, … are protected material (formulas, code, URLs, citations). Copy every placeholder exactly as-is, never translate, remove, reorder or explain it.',
    compact ? 'Keep each translation concise enough to fit the original paragraph or heading box in the PDF.' : '',
    'Do not add explanations, notes, prefixes, or commentary.',
    'Return ONLY valid JSON with exactly one entry per input block and the same ids: {"translations":[{"id":"b0","text":"translated text"}]}.',
    'Never omit a block and never merge two blocks.',
    glossaryText,
  ].filter(Boolean).join('\n');
}

function userPrompt(blocks, docName, pageNumber) {
  return `Document: ${docName || 'document.pdf'}\nPage: ${pageNumber ?? '?'}\nSource blocks (JSON array):\n${JSON.stringify(blocks)}`;
}

async function translateBatch(ctx, selection, batch, { targetCode, glossary, docName, pageNumber, signal }) {
  const system = systemPrompt(targetCode, glossary, true);
  const user = userPrompt(batch.map((b) => ({ id: b.id, type: b.kind, text: b.masked })), docName, pageNumber);
  const raw = await streamModelText(ctx, selection, system, user, signal);
  return parseTranslationPayload(raw, batch.map((b) => b.id));
}

function validateTranslation(translated, block) {
  if (typeof translated !== 'string' || !translated.trim()) return false;
  if (block.tokens.length === 0) return true;
  return hasValidPlaceholders(translated, block.tokens.length);
}

/**
 * Translate an array of page blocks. Returns { translations: Map(id -> text),
 * warnings } and emits per-block progress through onProgress(done, total).
 */
export async function translateBlocks(ctx, selection, blocks, options) {
  const { targetLanguage = 'zh-CN', glossary = '', docName = '', pageNumber, signal, onProgress = () => {}, batchSize = 8, maxChars = 5200 } = options;
  const total = blocks.length;
  let done = 0;
  const result = new Map();
  const warnings = [];
  const prepared = blocks.map((b) => ({ ...b, ...protectText(b.text) }));
  // Build batches under both limits, keeping reading order intact.
  const batches = [];
  let current = [];
  let chars = 0;
  for (const block of prepared) {
    if (current.length >= batchSize || (current.length > 0 && chars + block.masked.length > maxChars)) {
      batches.push(current); current = []; chars = 0;
    }
    current.push(block);
    chars += block.masked.length;
  }
  if (current.length) batches.push(current);

  for (const batch of batches) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    let parsed = new Map();
    let batchError = null;
    try {
      parsed = await translateBatch(ctx, selection, batch, { targetCode: targetLanguage, glossary, docName, pageNumber, signal });
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw new DOMException('Aborted', 'AbortError');
      batchError = error;
    }
    if (batchError && parsed.size === 0) throw batchError;
    for (const block of batch) {
      let translated = parsed.get(block.id);
      let valid = validateTranslation(translated, block);
      if (!valid) {
        // One focused retry for a block the batch omitted or a placeholder it
        // damaged. A model that is fundamentally unreachable fails the job;
        // a locally malformed answer falls back to the source with a warning.
        try {
          const single = await translateBatch(ctx, selection, [block], { targetCode: targetLanguage, glossary, docName, pageNumber, signal });
          const retry = single.get(block.id);
          if (validateTranslation(retry, block)) { translated = retry; valid = true; }
        } catch (error) {
          if (signal?.aborted || error?.name === 'AbortError') throw new DOMException('Aborted', 'AbortError');
          if (batchError && !parsed.size) batchError = batchError || error;
        }
      }
      if (valid) {
        result.set(block.id, restoreText(translated.trim(), block.tokens));
      } else {
        result.set(block.id, block.text);
        warnings.push({ blockId: block.id, reason: batchError ? `Model call failed: ${batchError.message}` : 'Model response missed this block or altered a protected placeholder' });
      }
      done += 1;
      onProgress(done, total, block.id);
    }
  }
  return { translations: result, warnings };
}

export function buildBilingualMarkdown({ docName, pages, targetCode, modelLabel }) {
  const lines = [];
  lines.push(`# ${docName.replace(/\.pdf$/i, '')} · 双语对照`);
  lines.push('');
  lines.push(`> RetainPDF · 目标语言：${TARGET_LANGUAGES[targetCode] || targetCode} · 模型：${modelLabel || 'DSH'} · 由 dsh-RetainPDF 生成`);
  lines.push('');
  for (const page of pages) {
    lines.push(`## 第 ${page.pageNumber} 页${page.usedOcr ? ' · OCR' : ''}`);
    lines.push('');
    for (const block of page.blocks) {
      if (block.kind === 'heading') lines.push(`### ${block.translation || block.text}`);
      else lines.push(block.translation || block.text);
      lines.push('');
      lines.push(`> 原文：${block.text}`);
      lines.push('');
    }
  }
  lines.push('---');
  lines.push('译文由 DSH 中配置的模型生成，OCR 使用本地 PP-OCRv6 模型；请对照原文核对专业术语、公式和引用。');
  lines.push('');
  return lines.join('\n');
}
