/**
 * Layout analysis shared by text-layer PDFs and OCR pages.
 *
 * Coordinates are PDF points with the origin at the bottom-left corner.
 * A line is one visual line; a block is a semantic paragraph or heading made
 * of one or more consecutive visual lines in the same column.
 */

const LETTER = /\p{L}/u;
const CJK = /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/u;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

export function cleanText(value) {
  return String(value ?? '')
    .replace(CONTROL, '')
    .replace(/\u00ad/g, '')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isCjkText(text) {
  let cjk = 0;
  let total = 0;
  for (const ch of text) {
    if (/\s/.test(ch)) continue;
    total += 1;
    if (CJK.test(ch)) cjk += 1;
  }
  return total > 0 && cjk / total >= 0.28;
}

function isPunctuation(ch) {
  return /[,.;:!?，。；：！？、）)\]}]/.test(ch);
}

/**
 * Turn a sequence of pdf.js text items (in content-stream order) into visual
 * lines. `hasEOL` is the primary signal; geometry is the fallback for PDFs
 * whose producer never emitted EOL markers.
 */
export function linesFromPdfItems(items, { offsetX = 0, offsetY = 0 } = {}) {
  const raw = [];
  let current = [];
  let lastItem = null;
  const flush = () => {
    if (current.length > 0) {
      const line = buildLine(current);
      if (line) raw.push(line);
    }
    current = [];
    lastItem = null;
  };
  for (const item of items) {
    const str = cleanText(item.str);
    if (!str || item.width <= 0) {
      if (item.hasEOL) flush();
      continue;
    }
    const [a, b, c, d, e, f] = item.transform;
    // Skip rotated glyphs: they are usually journal spines, figure axis
    // labels or watermarks and cannot be reflowed by this overlay engine.
    if (Math.abs(b) > Math.abs(a) * 0.08 + 0.05 || Math.abs(c) > Math.abs(d) * 0.08 + 0.05 || a <= 0) {
      if (item.hasEOL) flush();
      continue;
    }
    const fontSize = Math.max(1, item.height || Math.hypot(c, d) || Math.hypot(a, b));
    // Normalise raw PDF user-space coordinates to the visible crop box so the
    // text-layer path and OCR path share the same origin (bottom-left of the
    // rendered page). pdfout adds the crop origin back when drawing.
    const x0 = e - offsetX;
    const x1 = e + item.width - offsetX;
    const baseline = f - offsetY;
    if (current.length > 0 && lastItem) {
      const dy = Math.abs(baseline - lastItem.baseline);
      // A big baseline jump or a large backward x jump with no EOL marker is
      // a new line; within a line x increases (allowing for superscripts).
      if (dy > Math.max(2.2, Math.max(fontSize, lastItem.fontSize) * 0.48) || x0 < lastItem.x1 - Math.max(3, fontSize * 1.5)) flush();
    }
    const part = { str, x0, x1, baseline, fontSize };
    if (current.length > 0) {
      const gap = x0 - lastItem.x1;
      const prev = current[current.length - 1].str;
      if (gap > Math.max(1.4, fontSize * 0.19) && !/\s$/.test(prev) && !isPunctuation(str[0])) part.spaceBefore = true;
    }
    current.push(part);
    lastItem = part;
    if (item.hasEOL) flush();
  }
  flush();
  return raw;
}

function buildLine(parts) {
  parts.sort((a, b) => a.x0 - b.x0);
  let text = '';
  for (const part of parts) {
    if (text && part.spaceBefore) text += ' ';
    text += part.str;
  }
  text = cleanText(text);
  if (!text) return null;
  const dominant = dominantFontSize(parts);
  const x0 = Math.min(...parts.map((p) => p.x0));
  const x1 = Math.max(...parts.map((p) => p.x1));
  const baselines = parts.map((p) => p.baseline).sort((a, b) => a - b);
  const baseline = baselines[Math.floor(baselines.length / 2)];
  // The layout box follows the dominant run, so a decorative drop cap does
  // not make the line look taller than its neighbours. The redaction rect
  // still covers every part, including the tall initial.
  const yTop = baseline + dominant * 0.9;
  const yBottom = baseline - dominant * 0.25;
  let rectTop = yTop;
  let rectBottom = yBottom;
  for (const p of parts) {
    rectTop = Math.max(rectTop, p.baseline + p.fontSize * 0.92);
    rectBottom = Math.min(rectBottom, p.baseline - p.fontSize * 0.28);
  }
  return {
    text,
    x0,
    x1,
    y0: yBottom,
    y1: yTop,
    baseline,
    fontSize: dominant,
    rect: { x0, y0: rectBottom, x1, y1: rectTop },
  };
}

function dominantFontSize(parts) {
  const weights = new Map();
  for (const part of parts) {
    const key = Math.round(part.fontSize * 2) / 2;
    weights.set(key, (weights.get(key) || 0) + part.str.length + 1);
  }
  let best = parts[0].fontSize;
  let bestWeight = -1;
  for (const [size, weight] of weights) {
    if (weight > bestWeight) {
      best = size;
      bestWeight = weight;
    }
  }
  return best;
}

/** Convert OCR engine (top-left pixel) boxes to PDF-point lines. */
export function linesFromOcr(ocrLines, pageHeight, scaleX, scaleY) {
  return ocrLines.map((line) => {
    const x0 = line.box.x0 / scaleX;
    const x1 = line.box.x1 / scaleX;
    const y1 = pageHeight - line.box.y0 / scaleY;
    const y0 = pageHeight - line.box.y1 / scaleY;
    const h = y1 - y0;
    const fontSize = Math.max(4, h * 0.8);
    return {
      text: cleanText(line.text),
      x0,
      x1,
      y0,
      y1,
      baseline: y0 + h * 0.22,
      fontSize,
      rect: { x0, y0, x1, y1 },
      ocrConfidence: line.confidence,
    };
  }).filter((line) => line.text && LETTER.test(line.text));
}

function overlap(a0, a1, b0, b1) {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

function canContinue(block, line, pageWidth) {
  const prev = block.lines[block.lines.length - 1];
  const fs = Math.max(prev.fontSize, line.fontSize);
  const gap = prev.y0 - line.y1;
  // Lines within a paragraph are close; a blank gap separates paragraphs,
  // headings, captions and footnotes.
  if (gap < -fs * 0.35 || gap > Math.max(1.6, fs * 0.62)) return false;
  const sizeRatio = Math.max(prev.fontSize, line.fontSize) / Math.min(prev.fontSize, line.fontSize);
  if (sizeRatio > 1.3) return false;
  const widthPrev = prev.x1 - prev.x0;
  const widthLine = line.x1 - line.x0;
  const blockWidth = block.x1 - block.x0;
  const ov = overlap(prev.x0, prev.x1, line.x0, line.x1);
  if (ov < Math.min(widthPrev, widthLine) * 0.42) return false;
  // A line that stops well short of the column edge ends its paragraph (or is
  // a one-line heading), so its continuation is never the next visual line.
  if (blockWidth > fs * 4 && widthPrev < blockWidth * 0.72) return false;
  // A large backward indent (or a shifted continuation) usually begins a new
  // paragraph. The first-line indent of a paragraph is handled by the reverse:
  // a continuation line starts at the old margin.
  // Returning to the block's original left margin after a drop cap (or a
  // hanging first line) is continuation, not a backward-indented paragraph.
  if (prev.x0 - line.x0 > fs * 1.2 && Math.abs(line.x0 - block.x0) > fs * 0.5) return false;
  // If the new line is visibly indented while the previous line reached the
  // column's right edge, it starts a new paragraph.
  // A raised drop cap intentionally pushes the following line right; do not
  // mistake that hanging indent for a new paragraph.
  const hasDropCap = prev.rect && prev.rect.y1 - prev.y1 > prev.fontSize * 0.34;
  if (!hasDropCap && line.x0 - prev.x0 > Math.max(2.2, fs * 0.55) && widthPrev > widthLine * 0.82 && block.lines.length >= 1) return false;
  // Do not merge across a detected column gutter: overlap already prevents
  // most of it, this guards against unusually wide inter-column spacing.
  if (block.lines.length >= 1) {
    const columnMid = (block.x0 + block.x1) / 2;
    if (columnMid < pageWidth * 0.47 && line.x0 > pageWidth * 0.5) return false;
    if (block.x0 > pageWidth * 0.5 && line.x0 < pageWidth * 0.5) return false;
    if (block.x1 < pageWidth * 0.49 && line.x0 >= pageWidth * 0.49) return false;
  }
  return true;
}

function dehyphenateJoin(previous, next) {
  if (!previous) return next;
  if (isCjkText(previous) && isCjkText(next)) return previous + next;
  const m = /([A-Za-z])[\-‐‑–—]\s*$/.exec(previous);
  if (m && /^[a-zà-öø-ÿ]/.test(next)) return previous.slice(0, -1) + next;
  return previous + (isCjkText(previous) || isCjkText(next) ? '' : ' ') + next;
}

function blockIsWorthTranslating(text) {
  const letters = (text.match(/\p{L}/gu) || []).length;
  if (letters < 2) return false;
  const compact = text.replace(/\s+/g, '');
  if (/^(https?:\/\/|www\.)/i.test(compact)) return false;
  if (/^[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}$/.test(compact)) return false;
  if (/^(doi:|10\.\d{4,9}\/)\S+$/i.test(compact)) return false;
  const math = (text.match(/[=<>≤≥≈∑∫√∞∂∆±×÷^_{}\\]/g) || []).length;
  if (math / Math.max(1, letters) > 0.32 && letters < 35) return false;
  // Single Latin letters surrounded by math punctuation are equation labels.
  if (letters <= 3 && math > 0) return false;
  // Source-code and markup blocks are kept verbatim instead of being sent to
  // the translator, as machine identifiers and syntax are not prose.
  const codeSignals = (text.match(/=>|->|::|===?|!==?|&&|\|\||;\s|[{}[\]]|\(\)|[A-Za-z_]\w*\(/g) || []).length;
  const codeKeyword = /\b(?:function|def|class|const|let|var|return|import|from|public|private|static|void|console|printf|include|SELECT|INSERT|UPDATE|DELETE)\b/.test(text);
  if ((codeKeyword && codeSignals >= 2) || (codeSignals / Math.max(1, letters) > 0.14 && letters < 160)) return false;
  return true;
}

/**
 * Group lines into paragraphs/headings and return blocks in a stable reading
 * order (top-to-bottom, then left column before right column).
 */
export function buildBlocks(lines, pageWidth, pageHeight) {
  const usable = mergeSameBaseline(lines.filter((line) => line.text && LETTER.test(line.text)), pageWidth);
  const sorted = [...usable].sort((a, b) => (b.y1 - a.y1) || (a.x0 - b.x0));
  const blocks = [];
  for (const line of sorted) {
    let target = null;
    let bestGap = Infinity;
    // Prefer the nearest preceding paragraph in the same column.
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      const block = blocks[i];
      if (block.y0 > line.y1 + Math.max(3, line.fontSize * 1.5)) continue;
      if (canContinue(block, line, pageWidth)) {
        const prev = block.lines[block.lines.length - 1];
        const gap = Math.abs(prev.y0 - line.y1);
        if (gap < bestGap) { target = block; bestGap = gap; }
      }
    }
    if (target) {
      target.lines.push(line);
      target.x0 = Math.min(target.x0, line.x0);
      target.x1 = Math.max(target.x1, line.x1);
      target.y0 = Math.min(target.y0, line.y0);
      target.y1 = Math.max(target.y1, line.y1);
      target.text = dehyphenateJoin(target.text, line.text);
      target.fontSize = Math.max(target.fontSize, line.fontSize);
    } else {
      blocks.push({
        lines: [line],
        text: line.text,
        x0: line.x0, x1: line.x1, y0: line.y0, y1: line.y1,
        fontSize: line.fontSize,
      });
    }
  }
  // Body font size is the character-weighted median, resisting headings and
  // tiny footnotes when deciding what counts as a heading.
  const histogram = new Map();
  for (const line of usable) {
    const key = Math.round(line.fontSize * 2) / 2;
    histogram.set(key, (histogram.get(key) || 0) + line.text.length);
  }
  const sizes = [...histogram.entries()].sort((a, b) => a[0] - b[0]);
  const totalChars = sizes.reduce((sum, [, weight]) => sum + weight, 0);
  let running = 0;
  let bodyFontSize = sorted[0]?.fontSize || 10;
  for (const [size, weight] of sizes) {
    running += weight;
    if (running >= totalChars * 0.5) { bodyFontSize = size; break; }
  }

  let id = 0;
  const result = [];
  for (const block of blocks) {
    // NFKC turns full-width Chinese-journal Latin, ligatures and stylised
    // digits into the characters a translation model reads best.
    const text = cleanText(block.text.normalize('NFKC'));
    if (!blockIsWorthTranslating(text)) continue;
    const center = (block.x0 + block.x1) / 2;
    const width = block.x1 - block.x0;
    const heading = block.fontSize >= bodyFontSize * 1.14;
    const centered = Math.abs(center - pageWidth / 2) < pageWidth * 0.045 && width < pageWidth * 0.82;
    result.push({
      id: `b${id++}`,
      text,
      lines: block.lines,
      bbox: { x0: block.x0, y0: block.y0, x1: block.x1, y1: block.y1 },
      fontSize: block.fontSize,
      kind: heading ? 'heading' : 'paragraph',
      align: centered && heading ? 'center' : 'left',
      originalLineCount: block.lines.length,
    });
  }

  // Reading order: columns are inferred from block centers. Full-width blocks
  // (titles, wide tables) are anchored by their top edge; everything else is
  // ordered by column then top-to-bottom. This keeps context coherent for the
  // translator without changing where anything is drawn.
  const mid = pageWidth / 2;
  const keyed = result.map((block) => {
    const wide = block.bbox.x0 < mid - pageWidth * 0.08 && block.bbox.x1 > mid + pageWidth * 0.08;
    const column = wide ? 0 : (block.bbox.x0 + block.bbox.x1) / 2 < mid ? 1 : 2;
    return { block, wide, column, top: block.bbox.y1 };
  });
  // Build a sequence of vertical bands: a full-width block closes a band; the
  // following columnar blocks are read left then right within their spans.
  keyed.sort((a, b) => b.top - a.top);
  const ordered = [];
  let pendingLeft = [], pendingRight = [];
  const flushColumns = () => {
    pendingLeft.sort((a, b) => b.top - a.top);
    pendingRight.sort((a, b) => b.top - a.top);
    for (const k of pendingLeft) ordered.push(k.block);
    for (const k of pendingRight) ordered.push(k.block);
    pendingLeft = []; pendingRight = [];
  };
  for (const item of keyed) {
    if (item.wide) {
      flushColumns();
      ordered.push(item.block);
    } else if (item.column === 1) pendingLeft.push(item);
    else pendingRight.push(item);
  }
  flushColumns();
  // Renumber ids in final reading order.
  ordered.forEach((block, index) => { block.id = `b${index}`; });
  return ordered;
}

/**
 * Some publishers place every author/hospital name in its own text box with
 * an EOL flag. They still form one visual line. Join boxes sharing a baseline
 * when they are close, except across the central column gutter.
 */
function mergeSameBaseline(lines, pageWidth) {
  const sorted = [...lines].sort((a, b) => (b.baseline - a.baseline) || (a.x0 - b.x0));
  const out = [];
  for (const line of sorted) {
    let merged = false;
    for (let i = out.length - 1; i >= 0 && i >= out.length - 5; i -= 1) {
      const prev = out[i];
      const tol = Math.max(1.2, Math.min(prev.fontSize, line.fontSize) * 0.22);
      if (Math.abs(prev.baseline - line.baseline) > tol) continue;
      const gap = line.x0 - prev.x1;
      const fs = Math.max(prev.fontSize, line.fontSize);
      if (gap < -fs * 0.8 || gap > fs * 3.4) continue;
      const prevLeft = (prev.x0 + prev.x1) / 2 < pageWidth / 2;
      const nextLeft = (line.x0 + line.x1) / 2 < pageWidth / 2;
      const crossesCenter = prevLeft !== nextLeft;
      const sizeRatio = Math.max(prev.fontSize, line.fontSize) / Math.min(prev.fontSize, line.fontSize);
      // Wide text boxes on opposite sides of the page centre are the two
      // columns of an article, not two fragments of one centred line.
      const isDisplaySize = Math.min(prev.fontSize, line.fontSize) >= 11.5;
      const wideAcrossGutter = crossesCenter && !isDisplaySize && ((prev.x1 - prev.x0) > pageWidth * 0.11 || (line.x1 - line.x0) > pageWidth * 0.11);
      if (wideAcrossGutter || sizeRatio > 1.28) continue;
      prev.text = cleanText(prev.text + (gap > 0.5 ? ' ' : '') + line.text);
      prev.x1 = Math.max(prev.x1, line.x1);
      prev.x0 = Math.min(prev.x0, line.x0);
      prev.y0 = Math.min(prev.y0, line.y0);
      prev.y1 = Math.max(prev.y1, line.y1);
      prev.rect.x0 = Math.min(prev.rect.x0, line.rect.x0);
      prev.rect.x1 = Math.max(prev.rect.x1, line.rect.x1);
      prev.rect.y0 = Math.min(prev.rect.y0, line.rect.y0);
      prev.rect.y1 = Math.max(prev.rect.y1, line.rect.y1);
      merged = true;
      break;
    }
    if (!merged) out.push({ ...line, rect: { ...line.rect } });
  }
  return out;
}

/** Replace inline math, code, URLs and bracketed citations with placeholders. */
export function protectText(text) {
  const tokens = [];
  const patterns = [
    /```[\s\S]*?```/g,
    /\$\$[\s\S]*?\$\$/g,
    /\\begin\{([A-Za-z*]+)\}[\s\S]*?\\end\{\1\}/g,
    /\$[^$\n]+?\$/g,
    /\\\([\s\S]*?\\\)/g,
    /\\\[[\s\S]*?\\\]/g,
    // Bare LaTeX commands such as \alpha, \frac{a}{b} or \ce{CO2} that occur
    // without surrounding dollar signs in extracted academic text.
    /\\[A-Za-z]+(?:\s*\*?(?:\s*\[[^\]]*\])?(?:\s*\{[^{}]*\})*)?/g,
    /`[^`\n]+`/g,
    /https?:\/\/[^\s<>()]+/g,
    /\b10\.\d{4,9}\/[^\s]+/g,
    /\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g,
    /\[\s*\d+(?:\s*[,–\-]\s*\d+)*\s*\]/g,
  ];
  let masked = text;
  for (const re of patterns) {
    masked = masked.replace(re, (match) => {
      const index = tokens.length;
      tokens.push(match);
      return `⟦${index}⟧`;
    });
  }
  return { masked, tokens };
}

export function restoreText(text, tokens) {
  let restored = String(text ?? '');
  restored = restored.replace(/⟦\s*(\d+)\s*⟧/g, (match, index) => {
    const i = Number(index);
    return i >= 0 && i < tokens.length ? tokens[i] : match;
  });
  return restored;
}

export function missingTokens(text, tokenCount) {
  const missing = [];
  for (let i = 0; i < tokenCount; i += 1) {
    if (!new RegExp(`⟦\\s*${i}\\s*⟧`).test(text)) missing.push(i);
  }
  return missing;
}

/**
 * Protected material must appear exactly once and in the original order. A
 * model that reorders or duplicates placeholders gets one focused retry.
 */
export function hasValidPlaceholders(text, tokenCount) {
  const found = [...String(text ?? '').matchAll(/⟦\s*(\d+)\s*⟧/g)].map((m) => Number(m[1]));
  if (found.length !== tokenCount) return false;
  for (let i = 0; i < tokenCount; i += 1) if (found[i] !== i) return false;
  return true;
}
