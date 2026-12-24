/**
 * Validation and defaults for the upstream RetainPDF knobs exposed by the
 * workbench. Values mirror the pinned upstream contracts (translation.rs,
 * RENDER_OPTIONS_CONTRACT.md and RenderStageSpec) so a typo in metadata can
 * never silently switch to a different upstream mode.
 */
export const TRANSLATION_DEFAULTS = Object.freeze({
  engine: 'legacy',
  mode: 'sci',
  preparation: 'off',
  contextMode: 'needed',
  glossaryMode: 'matched',
  memoryMode: 'matched',
  workers: 50,
  batchSize: 8,
  refine: 'off',
  refineMaxItems: 300,
  refineMaxTokens: 400000,
  tables: 'keep',
  toc: 'agent',
});

export const RENDER_DEFAULTS = Object.freeze({
  // Only the original Typst layout engine is exposed by this plugin.
  engine: 'typst',
  mode: 'auto',
  fontFamily: 'Source Han Serif SC',
  bodyFontSizeFactor: 0.95,
  bodyLeadingFactor: 1.08,
  fontUnifyMode: 'role_min',
  sourceCleanupStrategy: 'pikepdf_text_strip',
  pdfCompressDpi: 0,
  compileWorkers: 8,
});

const TRANSLATION_MODES = ['fast', 'sci'];
const PREPARATION_MODES = ['off', 'artifacts_only', 'terms', 'terms+style', 'editorial'];
const CONTEXT_MODES = ['needed', 'all', 'off'];
const GLOSSARY_MODES = ['matched', 'all', 'off'];
const MEMORY_MODES = ['matched', 'broad', 'off'];
const REFINE_MODES = ['off', 'review_only', 'review_and_fix', 'editorial'];
const RENDER_ENGINES = ['typst'];
const RENDER_MODES = ['auto', 'overlay', 'typst', 'typst_visual', 'dual'];
const FONT_UNIFY_MODES = ['role_min', 'off'];
const SOURCE_CLEANUP = ['pikepdf_text_strip', 'typst_fill', 'bbox_text_strip', 'legacy', 'redact_restore_formulas'];
const TRANSLATION_ENGINES = ['legacy', 'agent'];
const TABLE_MODES = ['keep', 'translate'];
const TOC_MODES = ['agent', 'translate'];

function pick(value, allowed, fallback) {
  return typeof value === 'string' && allowed.includes(value) ? value : fallback;
}

function numberIn(value, minimum, maximum, fallback, { integer = false } = {}) {
  if (value === undefined || value === null || value === '' || typeof value === 'boolean') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) return fallback;
  if (integer && !Number.isInteger(parsed)) return fallback;
  return parsed;
}

export function normalizeTranslationOptions(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const d = TRANSLATION_DEFAULTS;
  return {
    engine: pick(source.engine, TRANSLATION_ENGINES, d.engine),
    mode: pick(source.mode, TRANSLATION_MODES, d.mode),
    preparation: pick(source.preparation, PREPARATION_MODES, d.preparation),
    contextMode: pick(source.contextMode, CONTEXT_MODES, d.contextMode),
    glossaryMode: pick(source.glossaryMode, GLOSSARY_MODES, d.glossaryMode),
    memoryMode: pick(source.memoryMode, MEMORY_MODES, d.memoryMode),
    workers: numberIn(source.workers, 1, 128, d.workers, { integer: true }),
    batchSize: numberIn(source.batchSize, 1, 32, d.batchSize, { integer: true }),
    refine: pick(source.refine, REFINE_MODES, d.refine),
    refineMaxItems: numberIn(source.refineMaxItems, 0, 10000, d.refineMaxItems, { integer: true }),
    refineMaxTokens: numberIn(source.refineMaxTokens, 0, 5000000, d.refineMaxTokens, { integer: true }),
    tables: pick(source.tables, TABLE_MODES, d.tables),
    toc: pick(source.toc, TOC_MODES, d.toc),
  };
}

export function normalizeRenderOptions(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const d = RENDER_DEFAULTS;
  return {
    engine: pick(source.engine, RENDER_ENGINES, d.engine),
    mode: pick(source.mode, RENDER_MODES, d.mode),
    fontFamily: d.fontFamily,
    bodyFontSizeFactor: numberIn(source.bodyFontSizeFactor, 0.5, 1.5, d.bodyFontSizeFactor),
    bodyLeadingFactor: numberIn(source.bodyLeadingFactor, 0.7, 1.8, d.bodyLeadingFactor),
    fontUnifyMode: pick(source.fontUnifyMode, FONT_UNIFY_MODES, d.fontUnifyMode),
    sourceCleanupStrategy: pick(source.sourceCleanupStrategy, SOURCE_CLEANUP, d.sourceCleanupStrategy),
    pdfCompressDpi: numberIn(source.pdfCompressDpi, 0, 600, d.pdfCompressDpi, { integer: true }),
    compileWorkers: numberIn(source.compileWorkers, 0, 32, d.compileWorkers, { integer: true }),
  };
}

export function normalizeUpstreamOptions(meta = {}) {
  return {
    translation: normalizeTranslationOptions(meta.translation),
    render: normalizeRenderOptions(meta.render),
  };
}
