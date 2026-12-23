// Palette contrast without Figma: every text colour against every background, the level each pair reaches,
// which colours are likely text or background, the nearest colour that passes, and the exports.
import { apca, composite, contrastRatio, hexToRgb, hslToRgb, rgbToHex, rgbToHsl, toCsv, type RGB, type RGBA } from '@ofp/shared';
import { nameWords } from './targets';

export type Method = 'wcag' | 'apca';
/** From best to worst. The names differ per method, the order does not. */
export type PairLevel = 'best' | 'good' | 'large' | 'fail';
export const LEVELS: ReadonlyArray<PairLevel> = ['best', 'good', 'large', 'fail'];

export const LEVEL_TEXT: Record<Method, Record<PairLevel, string>> = {
  wcag: { best: 'AAA', good: 'AA', large: 'AA large', fail: 'Fail' },
  apca: { best: 'Body', good: 'Content', large: 'Large', fail: 'Fail' },
};
/** The lowest score that reaches a level. WCAG ratios, and lightness contrast (Lc) for APCA. */
export const LEVEL_MIN: Record<Method, Record<Exclude<PairLevel, 'fail'>, number>> = {
  wcag: { best: 7, good: 4.5, large: 3 },
  apca: { best: 75, good: 60, large: 45 },
};
export const LEVEL_HINT: Record<Method, Record<PairLevel, string>> = {
  wcag: { best: 'Passes AA and AAA at any size', good: 'Passes AA at any size', large: 'Passes AA from 24 px, or 19 px bold', fail: 'Under 3 to 1, too low for any text' },
  apca: { best: 'Lc 75 or more: fine for running text', good: 'Lc 60 or more: fine for short text from 16 px', large: 'Lc 45 or more: headlines and bold labels only', fail: 'Under Lc 45, too low for text' },
};

export interface PaletteColour {
  id: string;
  name: string;
  hex: string;
  /** 0 to 1. */
  alpha: number;
}

export interface Pair {
  text: PaletteColour;
  back: PaletteColour;
  /** The ratio, or Lc without its sign. */
  score: number;
  level: PairLevel;
}

const WHITE: RGB = { r: 1, g: 1, b: 1 };
const BLACK: RGB = { r: 0, g: 0, b: 0 };

/** A hex and an alpha as numbers. A damaged hex counts as black rather than breaking the whole grid. */
export const toColour = (c: Pick<PaletteColour, 'hex' | 'alpha'>): RGBA => ({ ...(hexToRgb(c.hex) || BLACK), a: c.alpha });

/** What the eye sees: a see-through background over `base`, and see-through text over that. */
export function seen(text: Pick<PaletteColour, 'hex' | 'alpha'>, back: Pick<PaletteColour, 'hex' | 'alpha'>, base: RGB = WHITE): { fg: RGB; bg: RGB } {
  const bg = composite(toColour(back), base);
  return { fg: composite(toColour(text), bg), bg };
}

export function scoreOf(fg: RGB, bg: RGB, method: Method): number {
  return method === 'wcag' ? contrastRatio(fg, bg) : Math.abs(apca(fg, bg));
}

export function levelOf(score: number, method: Method): PairLevel {
  const min = LEVEL_MIN[method];
  return score >= min.best ? 'best' : score >= min.good ? 'good' : score >= min.large ? 'large' : 'fail';
}

/** "4.52", cut and not rounded so 4.499 never reads as a pass. Lc has no decimals. */
export function scoreText(score: number, method: Method): string {
  if (method === 'apca') return String(Math.floor(score));
  const cut = Math.floor(score * 100 + 1e-6) / 100;
  return cut >= 10 ? (Math.floor(cut * 10) / 10).toFixed(1) : cut.toFixed(2);
}

/** Mode names such as "Dark" or "Night" sit on a dark page, so that is what shows through. */
export const baseFor = (mode: string): RGB => (nameWords(mode).some((w) => w === 'dark' || w === 'night' || w === 'dim' || w === 'black') ? BLACK : WHITE);

export function pairOf(text: PaletteColour, back: PaletteColour, method: Method, base: RGB): Pair {
  const { fg, bg } = seen(text, back, base);
  const score = scoreOf(fg, bg, method);
  return { text, back, score, level: levelOf(score, method) };
}

/** One row per text colour, one cell per background. */
export function buildGrid(texts: ReadonlyArray<PaletteColour>, backs: ReadonlyArray<PaletteColour>, method: Method, base: RGB): Pair[][] {
  return texts.map((t) => backs.map((b) => pairOf(t, b, method, base)));
}

export function countLevels(grid: ReadonlyArray<ReadonlyArray<Pair>>): Record<PairLevel, number> {
  const out: Record<PairLevel, number> = { best: 0, good: 0, large: 0, fail: 0 };
  for (const row of grid) for (const p of row) if (p.text.id !== p.back.id) out[p.level]++;
  return out;
}

/**
 * The pair to open on: on the first background that has a problem, the text closest to passing, as that is the one worth fixing.
 * When everything passes, the strongest pair there is.
 */
export function firstPair(grid: ReadonlyArray<ReadonlyArray<Pair>>): Pair | null {
  let any: Pair | null = null;
  const columns = grid.length > 0 ? grid[0].length : 0;
  for (let c = 0; c < columns; c++) {
    let near: Pair | null = null;
    for (const row of grid) {
      const p = row[c];
      if (p.text.id === p.back.id) continue;
      if (!any || p.score > any.score) any = p;
      if ((p.level === 'large' || p.level === 'fail') && (!near || p.score > near.score)) near = p;
    }
    if (near) return near;
  }
  return any;
}

// ---------- Text or background ----------

export type Role = 'text' | 'back' | 'both' | 'none';

const TEXT_WORDS = ['text', 'foreground', 'fg', 'ink', 'on', 'label', 'icon', 'content', 'heading', 'body', 'link', 'copy'];
const BACK_WORDS = ['background', 'bg', 'surface', 'fill', 'canvas', 'container', 'card', 'page', 'layer', 'base', 'overlay', 'paper'];
const LINE_WORDS = ['border', 'stroke', 'divider', 'outline', 'line', 'shadow', 'ring'];

/** What a colour is for, by its scopes and then its name. Nothing to go on means both. */
export function guessRole(name: string, scopes: ReadonlyArray<string>): Role {
  const has = (s: string) => scopes.indexOf(s) !== -1;
  if (scopes.length > 0 && !has('ALL_SCOPES') && !has('ALL_FILLS')) {
    const text = has('TEXT_FILL');
    const back = has('FRAME_FILL') || has('SHAPE_FILL');
    return text && back ? 'both' : text ? 'text' : back ? 'back' : 'none';
  }
  const w = nameWords(name);
  const hit = (list: ReadonlyArray<string>) => w.some((x) => list.indexOf(x) !== -1);
  // "bg/on-brand" is what goes on the brand colour, so text wins over background.
  if (hit(LINE_WORDS)) return 'none';
  if (w.indexOf('on') !== -1) return 'text';
  if (hit(BACK_WORDS)) return 'back';
  if (hit(TEXT_WORDS)) return 'text';
  return 'both';
}

/** The two lists for the grid. A palette with nothing on one side uses every colour there, so there is always a grid. */
export function splitRoles<T extends PaletteColour>(colours: ReadonlyArray<T>, roleFor: (c: T) => Role): { texts: T[]; backs: T[] } {
  const texts = colours.filter((c) => roleFor(c) === 'text' || roleFor(c) === 'both');
  const backs = colours.filter((c) => roleFor(c) === 'back' || roleFor(c) === 'both');
  return { texts, backs };
}

// ---------- The nearest colour that passes ----------

/** Move a colour's lightness, up or down, until the pair reaches the target. The smaller move wins. Null when neither way gets there. */
export function nearestPassing(pair: Pick<Pair, 'text' | 'back'>, change: 'text' | 'back', target: number, method: Method, base: RGB): string | null {
  const from = change === 'text' ? pair.text : pair.back;
  const { h, s, l } = rgbToHsl(toColour(from));
  const passes = (hex: string) => {
    const next = { hex, alpha: from.alpha };
    const { fg, bg } = change === 'text' ? seen(next, pair.back, base) : seen(pair.text, next, base);
    return scoreOf(fg, bg, method) >= target;
  };
  if (passes(from.hex)) return from.hex;
  for (let step = 1; step <= 200; step++) {
    const d = step / 200;
    // Rounded to the hex that will be stored before it is judged, so what is written down really passes.
    for (const light of [l - d, l + d]) {
      if (light < -0.005 || light > 1.005) continue;
      const hex = rgbToHex(hslToRgb(h, s, Math.min(1, Math.max(0, light))));
      if (passes(hex)) return hex;
    }
  }
  return null;
}

// ---------- Exports ----------

export function gridToCsv(texts: ReadonlyArray<PaletteColour>, backs: ReadonlyArray<PaletteColour>, base: RGB): string {
  const rows: unknown[][] = [['Text', 'Text hex', 'Background', 'Background hex', 'Ratio', 'WCAG', 'Lc', 'APCA']];
  for (const t of texts) {
    for (const b of backs) {
      if (t.id === b.id) continue;
      const w = pairOf(t, b, 'wcag', base);
      const a = pairOf(t, b, 'apca', base);
      rows.push([t.name, t.hex, b.name, b.hex, scoreText(w.score, 'wcag'), LEVEL_TEXT.wcag[w.level], scoreText(a.score, 'apca'), LEVEL_TEXT.apca[a.level]]);
    }
  }
  return toCsv(rows);
}

const cell = (s: string) => s.replace(/\|/g, '\\|');

export function gridToMarkdown(title: string, grid: ReadonlyArray<ReadonlyArray<Pair>>, method: Method): string {
  if (grid.length === 0 || grid[0].length === 0) return '';
  const backs = grid[0].map((p) => p.back);
  const lines = [`# ${title}`, '', `Text colours down, backgrounds across. ${method === 'wcag' ? 'WCAG 2 ratios.' : 'APCA lightness contrast (Lc).'}`, ''];
  lines.push(`| Text | ${backs.map((b) => `${cell(b.name)} ${b.hex}`).join(' | ')} |`, `| --- | ${backs.map(() => '---').join(' | ')} |`);
  for (const row of grid) lines.push(`| ${cell(row[0].text.name)} ${row[0].text.hex} | ${row.map((p) => (p.text.id === p.back.id ? '-' : `${scoreText(p.score, method)} ${LEVEL_TEXT[method][p.level]}`)).join(' | ')} |`);
  return `${lines.join('\n')}\n`;
}
