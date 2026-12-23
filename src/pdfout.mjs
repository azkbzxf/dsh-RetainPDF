/**
 * Draw translated text into the original PDF pages.
 *
 * The page itself is never reflowed: page geometry, images and untouched text
 * stay in place. For each translated block we cover the source glyph rows with
 * white patches and lay the target text out in the same box, shrinking the font
 * when needed. Rules or shading crossing a source glyph row are covered; see
 * the README for this and other layout limitations.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, rgb } from 'pdf-lib';
import { pdfFontkit } from './fontkit-adapter.mjs';
import { isCjkText } from './layout.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONT_PATH = path.resolve(__dirname, '..', 'assets', 'NotoSansSC-VF.ttf');
let cachedFontBytes = null;

function fontBytes() {
  if (!cachedFontBytes) cachedFontBytes = fs.readFileSync(FONT_PATH);
  return cachedFontBytes;
}

const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/;

// Last-resort plain-text equivalents for symbols a font may not cover.
const GLYPH_FALLBACKS = {
  '→': '->', '←': '<-', '↔': '<->', '⇒': '=>', '⇔': '<=>',
  '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '±': '+/-',
  '×': 'x', '÷': '/', '∞': 'infinity', '•': '·', '−': '-',
};

/**
 * Replace characters the embedded font has no outline for. Models sometimes
 * turn footnote markers into Unicode modifier letters such as "ᵃ" (U+1D43),
 * which Noto Sans SC does not contain; NFKC maps those back to plain "a".
 */
export function fitTextToFont(text, font) {
  const nativeFont = font?.embedder?.font;
  if (!nativeFont || typeof nativeFont.hasGlyphForCodePoint !== 'function') return String(text || '');
  let output = '';
  for (const ch of Array.from(String(text || ''))) {
    const cp = ch.codePointAt(0);
    if (/\s/.test(ch) || nativeFont.hasGlyphForCodePoint(cp)) {
      output += ch;
      continue;
    }
    const normalized = ch.normalize('NFKC');
    const usable = Array.from(normalized).every((part) => /\s/.test(part) || nativeFont.hasGlyphForCodePoint(part.codePointAt(0)));
    if (normalized !== ch && usable) {
      output += normalized;
      continue;
    }
    const plain = GLYPH_FALLBACKS[ch];
    if (plain && Array.from(plain).every((part) => nativeFont.hasGlyphForCodePoint(part.codePointAt(0)))) {
      output += plain;
      continue;
    }
    output += '?';
  }
  return output;
}

function tokenize(text) {
  // Keep Latin words (including decimal numbers and hyphenated terms) as one
  // unit so line wrapping never splits them mid-word. CJK ideographs break
  // individually, which is how Chinese line breaking works.
  return text.match(/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]|[A-Za-z0-9\u00c0-\u024f]+(?:[.'’,\-/][A-Za-z0-9\u00c0-\u024f]+)*|\s+|./gu) || [];
}

export function wrapText(text, font, fontSize, maxWidth) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const tokens = tokenize(normalized);
  const lines = [];
  let line = '';
  const measure = (value) => font.widthOfTextAtSize(value, fontSize);
  for (const token of tokens) {
    if (/^\s+$/.test(token)) {
      if (line && !line.endsWith(' ')) line += ' ';
      continue;
    }
    // Hanging punctuation: never start a wrapped line with a closing mark.
    // Letting it overhang the box by one glyph reads better than pushing it to
    // the next line; the page-edge clamp below still keeps it inside the page.
    if (line && /^[，。、；：！？）】》」』,.!?;:)]$/.test(token) && measure(line + token) > maxWidth) {
      line += token;
      continue;
    }
    const candidate = line + token;
    if (line && measure(candidate) > maxWidth) {
      lines.push(line.trimEnd());
      line = token;
    } else {
      line = candidate;
    }
    // A single unbreakable unit wider than the box: break it by grapheme.
    while (line && measure(line) > maxWidth) {
      let cut = line.length - 1;
      while (cut > 1 && measure(line.slice(0, cut)) > maxWidth) cut -= 1;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

function ellipsizeLine(line, font, fontSize, maxWidth) {
  const measure = (value) => font.widthOfTextAtSize(value, fontSize);
  const normalized = line.trimEnd();
  const withEllipsis = normalized + '…';
  if (measure(withEllipsis) <= maxWidth) return withEllipsis;
  const chars = Array.from(normalized);
  while (chars.length > 0 && measure(chars.join('').trimEnd() + '…') > maxWidth) chars.pop();
  return chars.join('').trimEnd() + '…';
}

function nextBlockBelow(block, blocks) {
  let nearest = null;
  // OCR line boxes often touch or overlap the next paragraph by a point or two.
  // Treat such a block as lying below this one instead of skipping over it to
  // a farther block and drawing into the intervening paragraph.
  const tolerance = Math.max(2, block.fontSize * 0.25);
  for (const other of blocks) {
    if (other === block) continue;
    if (other.bbox.y1 > block.bbox.y0 + tolerance) continue;
    const overlapX = Math.min(block.bbox.x1, other.bbox.x1) - Math.max(block.bbox.x0, other.bbox.x0);
    if (overlapX <= 0) continue;
    if (!nearest || other.bbox.y1 > nearest.bbox.y1) nearest = other;
  }
  return nearest;
}

/**
 * Choose a font size and line breaks for a translated block.
 */
export function layoutTranslatedBlock(block, translation, font, blocks, pageWidth) {
  translation = fitTextToFont(translation, font);
  const originalHeight = Math.max(block.fontSize, block.bbox.y1 - block.bbox.y0);
  const below = nextBlockBelow(block, blocks);
  // A paragraph may use a small amount of empty vertical room beneath it,
  // but never runs into the next text block.
  const roomBelow = below ? Math.max(0, block.bbox.y0 - below.bbox.y1 - 1.5) : Math.max(block.fontSize * 1.2, 14);
  const maxExpand = Math.min(roomBelow, Math.max(block.fontSize * 1.6, 6));
  const maxHeight = originalHeight + maxExpand;
  const maxWidth = Math.min(pageWidth - 8, Math.max(8, block.bbox.x1 - block.bbox.x0 + (block.align === 'center' ? 0 : 1.5)));
  const cjkTarget = isCjkText(translation);
  const lineHeightRatio = cjkTarget ? 1.2 : 1.17;
  const base = block.fontSize;
  const minSize = Math.max(4.4, base * 0.58);
  let chosen = null;
  // Step down in half-point increments; prefer the original size when it fits.
  for (let size = base; size >= minSize - 0.001; size -= 0.5) {
    const lines = wrapText(translation, font, size, maxWidth);
    const lineHeight = size * lineHeightRatio;
    const height = lines.length * lineHeight;
    chosen = { size, lines, lineHeight, height };
    if (height <= maxHeight) break;
  }
  if (!chosen) {
    const lines = wrapText(translation, font, minSize, maxWidth);
    chosen = { size: minSize, lines, lineHeight: minSize * lineHeightRatio, height: lines.length * minSize * lineHeightRatio };
  }
  let truncated = false;
  if (chosen.height > maxHeight + 0.01) {
    // The smallest readable size still does not fit. Keep whole lines that fit
    // and mark the last visible line with an ellipsis instead of drawing over
    // the following block. The caller records a user-visible warning.
    const maxLines = Math.max(1, Math.floor(maxHeight / chosen.lineHeight + 1e-6));
    const kept = chosen.lines.slice(0, maxLines);
    if (kept.length > 0) {
      kept[kept.length - 1] = ellipsizeLine(kept[kept.length - 1], font, chosen.size, maxWidth);
      chosen = { ...chosen, lines: kept, height: kept.length * chosen.lineHeight };
      truncated = true;
    }
  }
  return { ...chosen, lineHeightRatio, maxWidth, truncated };
}

function overlapsSibling(block, blocks) {
  const a = block.bbox;
  if (!a) return false;
  for (const other of blocks) {
    if (other === block || !other.bbox) continue;
    const overlapX = Math.min(a.x1, other.bbox.x1) - Math.max(a.x0, other.bbox.x0);
    if (overlapX <= 1) continue;
    const overlapY = Math.min(a.y1, other.bbox.y1) - Math.max(a.y0, other.bbox.y0);
    const smallerHeight = Math.min(a.y1 - a.y0, other.bbox.y1 - other.bbox.y0);
    // Tiny boundary overlaps between consecutive OCR paragraphs are harmless;
    // only an overlap that eats a meaningful share of a block is ambiguous.
    if (overlapY > 0.5 && overlapY > Math.max(0.5, smallerHeight * 0.08)) return true;
  }
  return false;
}

function unionRect(lines) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const line of lines) {
    x0 = Math.min(x0, line.rect.x0); x1 = Math.max(x1, line.rect.x1);
    y0 = Math.min(y0, line.rect.y0); y1 = Math.max(y1, line.rect.y1);
  }
  return { x0, y0, x1, y1 };
}

/**
 * Produce a translated PDF from the original bytes and translated page data.
 *
 * @param {Uint8Array} originalBytes
 * @param {Array<{pageNumber:number, blocks:Array<{translation:string}>, width:number}>} pages
 * @param {{title?:string, author?:string, subject?:string}} meta
 * @returns {Promise<{bytes:Uint8Array, stats:object}>}
 */
export async function buildTranslatedPdf(originalBytes, pages, meta = {}) {
  const pdf = await PDFDocument.load(originalBytes, { ignoreEncryption: true, updateMetadata: false });
  pdf.registerFontkit(pdfFontkit);
  const font = await pdf.embedFont(fontBytes(), { subset: true });
  const ink = rgb(0.075, 0.086, 0.11);
  const stats = { blocks: 0, linesDrawn: 0, shrunk: 0, truncated: 0, skippedOverlap: 0, minScale: 1 };
  const warnings = [];
  for (const pageLayout of pages) {
    const pageIndex = pageLayout.pageNumber - 1;
    if (pageIndex < 0 || pageIndex >= pdf.getPageCount()) continue;
    const page = pdf.getPage(pageIndex);
    const box = page.getCropBox();
    const cropX = box.x || 0;
    const cropY = box.y || 0;
    const width = box.width;
    const height = box.height;
    const layoutBlocks = pageLayout.blocks.filter((block) => block.translation);
    // Interleaved tiny headers (for example a two-column license stamp) can
    // come out of text extraction as overlapping blocks. Painting a multiline
    // translation there would overwrite neighbouring blocks, so leave those
    // original blocks untouched and tell the user instead.
    const ambiguous = new Set(pageLayout.blocks.filter((block) => overlapsSibling(block, pageLayout.blocks)));
    // Cover source glyph rows first. Padding is deliberately small so nearby
    // rules, images and adjacent text remain intact.
    for (const block of layoutBlocks) {
      if (ambiguous.has(block)) continue;
      for (const line of block.lines) {
        const rect = line.rect || { x0: line.x0, y0: line.y0, x1: line.x1, y1: line.y1 };
        const padX = Math.min(1.2, block.fontSize * 0.11);
        const padY = Math.min(0.9, block.fontSize * 0.09);
        const x = Math.max(0, rect.x0 - padX);
        const y = Math.max(0, rect.y0 - padY);
        const w = Math.min(width - x, rect.x1 - rect.x0 + padX * 2);
        const h = Math.min(height - y, rect.y1 - rect.y0 + padY * 2);
        page.drawRectangle({ x: cropX + x, y: cropY + y, width: w, height: h, color: rgb(1, 1, 1), opacity: 1 });
      }
    }
    for (const block of layoutBlocks) {
      if (ambiguous.has(block)) {
        stats.skippedOverlap += 1;
        warnings.push({ pageNumber: pageLayout.pageNumber, blockId: block.id, reason: 'overlapping-block' });
        continue;
      }
      const fitted = layoutTranslatedBlock(block, block.translation, font, pageLayout.blocks, width);
      const blockTop = block.bbox.y1;
      // Slightly tighten glyphs on very long blocks while keeping breathing room.
      const lineHeight = fitted.lineHeight;
      let baseline = blockTop - fitted.size * 0.88;
      for (const textLine of fitted.lines) {
        const lineWidth = font.widthOfTextAtSize(textLine, fitted.size);
        let x = block.align === 'center'
          ? block.bbox.x0 + Math.max(0, (block.bbox.x1 - block.bbox.x0 - lineWidth) / 2)
          : block.bbox.x0;
        x = Math.max(4, Math.min(x, width - 4 - lineWidth));
        page.drawText(textLine, { x: cropX + x, y: cropY + baseline, size: fitted.size, font, color: ink, lineHeight });
        baseline -= lineHeight;
        stats.linesDrawn += 1;
      }
      stats.blocks += 1;
      if (fitted.size < block.fontSize - 0.01) stats.shrunk += 1;
      if (fitted.truncated) {
        stats.truncated += 1;
        warnings.push({ pageNumber: pageLayout.pageNumber, blockId: block.id, reason: 'translation-too-long' });
      }
      stats.minScale = Math.min(stats.minScale, fitted.size / block.fontSize);
    }
  }
  // Keep useful document metadata without copying author claims.
  pdf.setTitle(meta.title || 'RetainPDF translation');
  pdf.setSubject(meta.subject || 'Layout-preserving PDF translation generated by dsh-RetainPDF');
  pdf.setCreator('dsh-RetainPDF · RetainPDF-inspired layout translation for DeepSeek Harness');
  pdf.setProducer('dsh-RetainPDF');
  pdf.setModificationDate(new Date());
  const bytes = await pdf.save({ useObjectStreams: false, addDefaultPage: false });
  return { bytes, stats, warnings };
}
