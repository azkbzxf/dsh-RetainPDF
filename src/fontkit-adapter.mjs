/**
 * Compatibility bridge between pdf-lib 1.x and modern fontkit.
 *
 * @pdf-lib/fontkit 1.1.1 has a broken TrueType subsetter for large CJK fonts:
 * it drops most glyph outlines while keeping the PDF's ToUnicode map, so text
 * extracts correctly but renders as blank or wrong characters. fontkit 3.x
 * subsets correctly; this adapter exposes its synchronous `encode()` through
 * the tiny stream interface pdf-lib's CustomFontSubsetEmbedder expects.
 */
import { EventEmitter } from 'node:events';
import * as fontkit from 'fontkit';

function adaptSubset(subset) {
  return {
    includeGlyph(glyph) {
      return subset.includeGlyph(glyph);
    },
    get cff() {
      return Boolean(subset.cff);
    },
    encodeStream() {
      const stream = new EventEmitter();
      queueMicrotask(() => {
        try {
          const bytes = subset.encode();
          stream.emit('data', Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
          stream.emit('end');
        } catch (error) {
          stream.emit('error', error);
        }
      });
      return stream;
    },
  };
}

function adaptFont(font) {
  if (!font || typeof font.createSubset !== 'function') return font;
  const createSubset = font.createSubset.bind(font);
  return new Proxy(font, {
    get(target, property, receiver) {
      if (property === 'createSubset') return () => adaptSubset(createSubset());
      return Reflect.get(target, property, receiver);
    },
  });
}

export const pdfFontkit = {
  ...fontkit,
  async create(fontData) {
    return adaptFont(await fontkit.create(fontData));
  },
};
