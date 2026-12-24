/**
 * OCR provider configuration adapter for dsh-RetainPDF.
 *
 * Provider catalog and option definitions are read from the pinned upstream
 * `backend/config/ocr_providers.json`. Execution is delegated to the upstream
 * Python OCR drivers in the sidecar; this module only stores the user's
 * selected provider, client-settable options and API tokens locally.
 *
 * Built-in PP-OCRv6 remains the offline default and never needs a token.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA = 'retainpdf_ocr_providers_v1';
const CATALOG_FILE = path.join(PLUGIN_ROOT, 'vendor', 'retain-pdf', 'backend', 'config', 'ocr_providers.json');
const MAX_TOKEN = 4096;

function plainObject(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function str(value, max = 256) { return String(value ?? '').trim().slice(0, max); }
function bool(value) { return value === true || value === 'true' || value === '1' || value === 1 || value === 'on'; }

function readUpstreamCatalog() {
  try { return JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8')); } catch { return { providers: {}, paddle: {} }; }
}

function optionDefaults(definition) {
  const out = {};
  for (const [key, spec] of Object.entries(plainObject(definition.options))) {
    if (spec && Object.prototype.hasOwnProperty.call(spec, 'default')) out[key] = spec.default;
  }
  return out;
}

function buildProviders() {
  const raw = readUpstreamCatalog();
  const entries = Object.entries(plainObject(raw.providers)).sort((a, b) => (a[1].rank ?? 99) - (b[1].rank ?? 99));
  const providers = [{
    id: 'builtin', name: '内置 PP-OCRv6（离线）', kind: 'bundled', docsUrl: '', description: '随插件内嵌的 PP-OCRv6 检测 + 识别模型，无需网络与 API Token；离线默认，也作为云端不可用时的兜底。',
    credential: null, options: [], defaults: {}, choices: {},
  }];
  for (const [key, def] of entries) {
    if (!def || def.kind === 'local_command') continue; // server-owned local command is not exposed in this UI.
    const options = [];
    const choices = {};
    for (const [name, spec] of Object.entries(plainObject(def.options))) {
      if (!spec || typeof spec !== 'object') continue;
      const type = ['boolean', 'number', 'string'].includes(spec.type) ? spec.type : 'string';
      const entry = { name, type, default: spec.default ?? (type === 'boolean' ? false : '') };
      if (Array.isArray(spec.choices) && spec.choices.length) { entry.choices = spec.choices.map(String); choices[name] = entry.choices; }
      options.push(entry);
    }
    providers.push({
      id: key, name: def.display_name || key, kind: def.kind || 'remote', docsUrl: def.docs_url || '', description: '',
      credential: def.credential ? { env: def.credential.env || '', required: true } : null,
      options, defaults: optionDefaults(def), choices,
    });
  }
  return { providers, paddleAliases: plainObject(plainObject(raw.paddle).model_aliases), paddleDefault: raw.paddle?.default_model || 'PaddleOCR-VL-1.6' };
}

const CATALOG = buildProviders();

export class OcrProviderStore {
  constructor({ config = {}, env = process.env, storageFile } = {}) {
    this.config = config;
    this.env = env;
    this.storageFile = path.resolve(storageFile || config.ocrProvidersFile || env.RETAINPDF_OCR_PROVIDERS_FILE || path.join(PLUGIN_ROOT, 'runtime', 'ocr-providers.json'));
    this.providers = CATALOG.providers;
    this.activeProvider = 'builtin';
    this.savedTokens = {};
    this.savedOptions = {};
    this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.storageFile, 'utf8'));
      if (raw?.schema === SCHEMA) {
        this.savedTokens = Object.fromEntries(Object.entries(plainObject(raw.tokens)).map(([k, v]) => [k, str(v, MAX_TOKEN)]).filter(([, v]) => v));
        for (const [id, opts] of Object.entries(plainObject(raw.options))) this.savedOptions[id] = plainObject(opts);
        if (typeof raw.activeProvider === 'string' && this.providers.some((p) => p.id === raw.activeProvider)) this.activeProvider = raw.activeProvider;
      }
    } catch { /* first run: offline built-in provider */ }
    if (!this.isReady(this.activeProvider)) this.activeProvider = 'builtin';
  }

  saveFile() {
    const target = this.storageFile;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ schema: SCHEMA, activeProvider: this.activeProvider, tokens: this.savedTokens, options: this.savedOptions, updatedAt: Date.now() }, null, 2), { encoding: 'utf8', mode: 0o600 });
    try { fs.chmodSync(tmp, 0o600); } catch {}
    try { fs.renameSync(tmp, target); } catch (error) { try { fs.unlinkSync(tmp); } catch {} throw error; }
  }

  definition(id) { return this.providers.find((p) => p.id === id) || null; }

  tokenFor(id) {
    const saved = str(this.savedTokens[id], MAX_TOKEN);
    if (saved) return saved;
    const def = this.definition(id);
    return def?.credential?.env ? str(this.env[def.credential.env], MAX_TOKEN) : '';
  }

  normalizeOptions(id, input = {}, strict = false) {
    const def = this.definition(id);
    if (!def) throw Object.assign(new Error(`未知的 OCR 提供方：${id}`), { status: 400, code: 'ocr-provider-unknown' });
    const result = { ...def.defaults };
    const choices = def.choices;
    for (const spec of def.options) {
      if (!Object.prototype.hasOwnProperty.call(input, spec.name)) continue;
      const raw = input[spec.name];
      if (raw === undefined || raw === null || raw === '') continue;
      if (spec.type === 'boolean') result[spec.name] = bool(raw);
      else if (spec.type === 'number') {
        const value = Number(raw);
        if (!Number.isFinite(value)) { if (strict) throw Object.assign(new Error(`参数 ${spec.name} 必须是数字`), { status: 400, code: 'ocr-option-invalid' }); continue; }
        result[spec.name] = value;
      } else {
        let value = str(raw, spec.name.includes('url') ? 1024 : 128);
        if (id === 'paddle' && spec.name === 'paddle_model' && CATALOG.paddleAliases[value.toLowerCase()]) value = CATALOG.paddleAliases[value.toLowerCase()];
        if (choices[spec.name] && !choices[spec.name].includes(value) && strict) throw Object.assign(new Error(`参数 ${spec.name} 的可选值为：${choices[spec.name].join(' / ')}`), { status: 400, code: 'ocr-option-invalid' });
        result[spec.name] = value;
      }
    }
    return result;
  }

  optionsFor(id) { return this.normalizeOptions(id, this.savedOptions[id] || {}); }

  isReady(id) {
    const def = this.definition(id);
    if (!def) return false;
    if (!def.credential) return true;
    return Boolean(this.tokenFor(id));
  }

  credentialSource(id) {
    const def = this.definition(id);
    if (!def?.credential) return 'none';
    if (str(this.savedTokens[id], MAX_TOKEN)) return 'saved';
    return this.env[def.credential.env] ? 'env' : 'none';
  }

  descriptor(def) {
    const options = this.optionsFor(def.id);
    const ready = this.isReady(def.id);
    return {
      id: def.id, name: def.name, kind: def.kind, docsUrl: def.docsUrl, description: def.description,
      credential: def.credential ? { env: def.credential.env, required: true, configured: ready, source: this.credentialSource(def.id), saved: Boolean(str(this.savedTokens[def.id], MAX_TOKEN)) } : null,
      options: def.options, values: options, ready,
      ...(def.id === 'builtin' ? {} : { envHint: def.credential?.env || '' }),
    };
  }

  catalog() {
    const active = this.definition(this.activeProvider) || this.providers[0];
    return {
      ok: true, schema: SCHEMA, activeProvider: this.activeProvider, activeName: active.name, activeReady: this.isReady(this.activeProvider),
      providers: this.providers.map((p) => this.descriptor(p)), tokensAreLocal: true,
    };
  }

  health() {
    return this.descriptor(this.definition(this.activeProvider) || this.providers[0]);
  }

  resolve(providerId) {
    const id = str(providerId, 64) || this.activeProvider || 'builtin';
    const def = this.definition(id);
    if (!def) throw Object.assign(new Error(`未知的 OCR 提供方：${id}`), { status: 400, code: 'ocr-provider-unknown' });
    if (!this.isReady(id)) {
      const envName = def.credential?.env || '';
      throw Object.assign(new Error(`${def.name} 尚未配置 API Token。请在“OCR 设置”中填写 Token${envName ? `，或设置环境变量 ${envName}` : ''}；也可以改用离线内置 PP-OCRv6。`), { status: 422, code: 'ocr-credential-missing' });
    }
    const options = this.optionsFor(id);
    return { providerId: id, providerName: def.name, kind: def.kind, options, label: this.label(id, options) };
  }

  label(id, options) {
    if (id === 'builtin') return 'PP-OCRv6 Medium（内置）';
    if (id === 'mineru') return `MinerU · ${options.model_version || 'vlm'}`;
    if (id === 'paddle') return `PaddleOCR 云端 · ${options.paddle_model || CATALOG.paddleDefault}`;
    if (id === 'glm_ocr') return 'GLM-OCR 云端';
    return id;
  }

  credentialFor(id) {
    if (!this.definition(id)?.credential) return '';
    return this.tokenFor(id);
  }

  save(input = {}) {
    const id = str(input.providerId || input.id, 64);
    const def = this.definition(id);
    if (!def || id === 'builtin') {
      if (id === 'builtin' && input.activate) { this.activeProvider = 'builtin'; this.saveFile(); return this.catalog(); }
      throw Object.assign(new Error('请选择可配置的云端 OCR 提供方。'), { status: 400, code: 'ocr-provider-unknown' });
    }
    const before = this.optionsFor(id);
    const merged = { ...before, ...(plainObject(input.options)) };
    const options = this.normalizeOptions(id, merged, true);
    if (Object.prototype.hasOwnProperty.call(input, 'token')) {
      const token = str(input.token, MAX_TOKEN);
      if (token) this.savedTokens[id] = token; else delete this.savedTokens[id];
      if (id === this.activeProvider && !this.isReady(id)) this.activeProvider = 'builtin';
    }
    this.savedOptions[id] = options;
    if (input.activate) {
      if (!this.isReady(id)) throw Object.assign(new Error(`${def.name} 需要先配置 API Token 才能设为默认。`), { status: 422, code: 'ocr-credential-missing' });
      this.activeProvider = id;
    }
    this.saveFile();
    return this.catalog();
  }

  activate(id) {
    const def = this.definition(str(id, 64));
    if (!def) throw Object.assign(new Error(`未知的 OCR 提供方：${id}`), { status: 404, code: 'ocr-provider-unknown' });
    if (!this.isReady(def.id)) throw Object.assign(new Error(`${def.name} 尚未配置 API Token，请先填写并保存 Token。`), { status: 422, code: 'ocr-credential-missing' });
    this.activeProvider = def.id;
    this.saveFile();
    return this.catalog();
  }
}
