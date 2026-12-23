// Mixed styles inside a text layer: read them as marks, and put new words back under the styles they belong to.
import { loadFonts } from '@ofp/sandbox';
import { alignPieces, markText, readMarks, stripMarks, type Marked, type MarkedPiece } from '../lib/runs';
import { replaceRange, setText, type SetResult } from './text';

const FIELDS = ['fontName', 'fontSize', 'fills', 'textStyleId', 'fillStyleId', 'hyperlink', 'textDecoration', 'textCase', 'letterSpacing', 'lineHeight', 'boundVariables'] as const;
type Segment = Pick<StyledTextSegment, (typeof FIELDS)[number] | 'characters' | 'start' | 'end'>;

const keyOf = (s: Segment): string => JSON.stringify(FIELDS.map((f) => s[f]));
const segmentsOf = (node: TextNode): Segment[] => node.getStyledTextSegments(FIELDS as unknown as Array<(typeof FIELDS)[number]>) as unknown as Segment[];

/** True when words, not only spaces, are in more than one style. */
function isMixed(node: TextNode): boolean {
  const keys = segmentsOf(node)
    .filter((s) => s.characters.trim() !== '')
    .map(keyOf);
  return keys.some((key) => key !== keys[0]);
}

interface Styles {
  marked: Marked;
  /** One stretch of each style, in the order of marked.keys. */
  samples: Segment[];
}

function readStyles(node: TextNode): Styles | null {
  if (node.characters.length < 2) return null;
  const segments = segmentsOf(node);
  if (segments.length < 2) return null;
  const byKey = new Map<string, Segment>();
  const styled = segments.map((s) => {
    const key = keyOf(s);
    if (!byKey.has(key)) byKey.set(key, s);
    return { start: s.start, end: s.end, key };
  });
  const marked = markText(node.characters, styled);
  return marked && { marked, samples: marked.keys.map((key) => byKey.get(key) as Segment) };
}

/** The text with its styles marked, or null when the layer has one style. */
export function markedText(node: TextNode): string | null {
  const styles = readStyles(node);
  return styles && styles.marked.text;
}

/** Give a stretch of characters the style of `like`. A part that cannot be set, such as a style from a library that is gone, is passed over. */
async function applyStyle(node: TextNode, start: number, end: number, like: Segment): Promise<void> {
  const set = async (change: () => void | Promise<void>): Promise<boolean> => {
    try {
      await change();
      return true;
    } catch (_err) {
      return false;
    }
  };
  const shared = like.textStyleId !== '' && (await set(() => node.setRangeTextStyleIdAsync(start, end, like.textStyleId)));
  // A text style brings most of it along. What was set on top of it, such as the underline of a link, is put back too.
  const now = shared ? (node.getStyledTextSegments(FIELDS as unknown as Array<(typeof FIELDS)[number]>, start, end)[0] as unknown as Segment | undefined) : undefined;
  const put = async (field: (typeof FIELDS)[number], change: () => void): Promise<void> => {
    if (!now || JSON.stringify(now[field]) !== JSON.stringify(like[field])) await set(change);
  };
  await put('fontName', () => node.setRangeFontName(start, end, like.fontName));
  await put('fontSize', () => node.setRangeFontSize(start, end, like.fontSize));
  await put('letterSpacing', () => node.setRangeLetterSpacing(start, end, like.letterSpacing));
  await put('lineHeight', () => node.setRangeLineHeight(start, end, like.lineHeight));
  await put('textCase', () => node.setRangeTextCase(start, end, like.textCase));
  await put('textDecoration', () => node.setRangeTextDecoration(start, end, like.textDecoration));
  const bound = (like.boundVariables || {}) as Record<string, VariableAlias | undefined>;
  const kept = ((now && now.boundVariables) || {}) as Record<string, VariableAlias | undefined>;
  for (const field of Object.keys(bound)) {
    const alias = bound[field];
    const same = kept[field];
    const variable = alias && alias.id && !(same && same.id === alias.id) ? await figma.variables.getVariableByIdAsync(alias.id) : null;
    if (variable) await set(() => node.setRangeBoundVariable(start, end, field as VariableBindableTextField, variable));
  }
  if (like.fillStyleId === '' || !(await set(() => node.setRangeFillStyleIdAsync(start, end, like.fillStyleId)))) await set(() => node.setRangeFills(start, end, like.fills));
  await set(() => node.setRangeHyperlink(start, end, like.hyperlink));
}

async function rebuild(node: TextNode, text: string, pieces: ReadonlyArray<MarkedPiece>, samples: ReadonlyArray<Segment>): Promise<void> {
  replaceRange(node, 0, node.characters.length, text);
  for (const piece of pieces) await applyStyle(node, piece.start, piece.end, samples[piece.style]);
}

export interface MarkedResult {
  result: SetResult;
  /** none: the layer has one style. kept: every style is back on its words. lost: some or all of them are gone. */
  styles: 'none' | 'kept' | 'lost';
}

/**
 * Make the layer read `marked`, a text with the marks of markedText in it, and put its styles back on the marked words.
 * When the marks are broken the words are still used, in the main style of the layer.
 */
export async function setMarkedText(node: TextNode, marked: string): Promise<MarkedResult> {
  const styles = readStyles(node);
  if (!styles) {
    // One style, or so many that they were never marked: a colour per letter cannot follow a translation.
    const mixed = isMixed(node);
    const result = await setText(node, mixed ? marked : stripMarks(marked));
    return { result, styles: mixed && result === 'changed' ? 'lost' : 'none' };
  }
  if (marked === styles.marked.text) return { result: 'same', styles: 'kept' };
  const read = readMarks(marked, styles.marked.keys.length);
  if (!(await loadFonts(node))) return { result: 'font', styles: 'kept' };
  if (!read) {
    const text = stripMarks(marked);
    await rebuild(node, text, text === '' ? [] : [{ start: 0, end: text.length, style: 0 }], styles.samples);
    return { result: 'changed', styles: 'lost' };
  }
  const before = styles.marked.pieces;
  const words = alignPieces(before, read.pieces, read.text);
  if (words) for (let i = before.length - 1; i >= 0; i--) replaceRange(node, before[i].start, before[i].end, words[i]);
  else await rebuild(node, read.text, read.pieces, styles.samples);
  return { result: 'changed', styles: read.missing > 0 ? 'lost' : 'kept' };
}
