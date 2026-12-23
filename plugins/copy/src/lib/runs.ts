// Text with more than one style in it, written so that a model can move the styles with the words:
//   "Read the <x1>terms of use</x1> first"
// The style most of the text has is left unmarked. Every other style gets a number, and the same style the same number.

/** A stretch of characters in one style. `key` is anything that is the same for the same style. */
export interface StyledPiece {
  start: number;
  end: number;
  key: string;
}

export interface Marked {
  /** The text with marks around every stretch that is not in the main style. */
  text: string;
  /** The key of each style: index 0 is the main one, index n is the one marked <xn>. */
  keys: string[];
  /** The stretches in reading order, as indexes into `keys`. */
  pieces: MarkedPiece[];
}

export interface MarkedPiece {
  start: number;
  end: number;
  style: number;
}

const MARK = /<(\/?)x(\d+)>/g;
/** Text with more styles than this is decoration, a letter at a time. Marks would only confuse the model. */
const MAX_STYLES = 9;

export function stripMarks(text: string): string {
  return text.replace(MARK, '');
}

/** The marked text, or null when there is one style throughout, too many of them, or something that looks like a mark already. */
export function markText(text: string, styled: ReadonlyArray<StyledPiece>): Marked | null {
  if (stripMarks(text) !== text) return null;
  const merged: StyledPiece[] = [];
  for (const piece of styled) {
    if (piece.end <= piece.start) continue;
    const last = merged[merged.length - 1];
    // Nobody sees the style of a space. It goes with the words before it.
    if (last && (last.key === piece.key || text.slice(piece.start, piece.end).trim() === '')) last.end = piece.end;
    else merged.push({ ...piece });
  }
  const size = new Map<string, number>();
  for (const p of merged) size.set(p.key, (size.get(p.key) || 0) + text.slice(p.start, p.end).replace(/\s/g, '').length);
  if (size.size < 2 || size.size > MAX_STYLES + 1) return null;
  let main = merged[0].key;
  size.forEach((n, key) => {
    if (n > (size.get(main) as number)) main = key;
  });
  const keys = [main];
  const pieces: MarkedPiece[] = [];
  let out = '';
  for (const p of merged) {
    if (keys.indexOf(p.key) === -1) keys.push(p.key);
    const style = keys.indexOf(p.key);
    const part = text.slice(p.start, p.end);
    out += style === 0 ? part : `<x${style}>${part}</x${style}>`;
    pieces.push({ start: p.start, end: p.end, style });
  }
  return { text: out, keys, pieces };
}

export interface Unmarked {
  text: string;
  pieces: MarkedPiece[];
  /** Styles of the source that the reply no longer has. */
  missing: number;
}

/** Read marks back. Null when they are broken: not closed, inside each other, unknown, or all gone. */
export function readMarks(marked: string, styles: number): Unmarked | null {
  const pieces: MarkedPiece[] = [];
  const seen: Record<number, boolean> = {};
  let text = '';
  let at = 0;
  let open = 0;
  const add = (part: string) => {
    if (part === '') return;
    const last = pieces[pieces.length - 1];
    if (last && last.style === open) last.end += part.length;
    else pieces.push({ start: text.length, end: text.length + part.length, style: open });
    text += part;
  };
  const re = new RegExp(MARK.source, 'g');
  for (let m = re.exec(marked); m; m = re.exec(marked)) {
    add(marked.slice(at, m.index));
    at = m.index + m[0].length;
    const style = Number(m[2]);
    if (style < 1 || style >= styles) return null;
    if (m[1] === '') {
      if (open !== 0) return null;
      open = style;
      seen[style] = true;
    } else {
      if (open !== style) return null;
      open = 0;
    }
  }
  if (open !== 0) return null;
  add(marked.slice(at));
  const found = Object.keys(seen).length;
  if (found === 0) return null;
  return { text, pieces, missing: styles - 1 - found };
}

/**
 * The new text of each old stretch, when the new stretches come in the same order as the old ones: the styles can then
 * stay where they are and only the words change. Null when the order is different.
 */
export function alignPieces(before: ReadonlyArray<MarkedPiece>, after: ReadonlyArray<MarkedPiece>, text: string): string[] | null {
  const out = before.map(() => '');
  let from = 0;
  for (const piece of after) {
    while (from < before.length && before[from].style !== piece.style) from++;
    if (from === before.length) return null;
    out[from++] = text.slice(piece.start, piece.end);
  }
  return out;
}
