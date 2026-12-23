/**
 * DSH model catalog helpers and result formatting.
 *
 * Translation itself is not implemented here: upstream RetainPDF constructs
 * its own prompts and validates/formats responses. DSH models are exposed to
 * that upstream engine through dsh-gateway.mjs using ctx.get('llm').stream().
 */
export const TARGET_LANGUAGES = {
  auto: '自动检测',
  'zh-CN': '简体中文',
};

/** Upstream RetainPDF's classic engine currently emits Simplified Chinese. */
export function resolveTargetLanguage(requested) {
  if (requested && requested !== 'auto' && requested !== 'zh-CN') return requested;
  return 'zh-CN';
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

export function buildBilingualMarkdown({ docName, pages, targetCode, modelLabel }) {
  const lines = [];
  lines.push(`# ${docName.replace(/\.pdf$/i, '')} · 双语对照`);
  lines.push('');
  lines.push(`> RetainPDF 上游引擎 · 目标语言：${TARGET_LANGUAGES[targetCode] || targetCode} · DSH 模型：${modelLabel || 'DSH'} · 由 dsh-RetainPDF 生成`);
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
  lines.push('译文由固定版本的原版 RetainPDF 翻译引擎（MIT）通过 DSH 模型路由生成；OCR 使用本地 PP-OCRv6 模型。请对照原文核对专业术语、公式和引用。');
  lines.push('');
  return lines.join('\n');
}
