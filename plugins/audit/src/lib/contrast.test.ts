import { describe, expect, it } from 'vitest';
import { contrastRatio, hexToRgb, rgbToHex, type RGB } from '@ofp/shared';
import {
  checkPair,
  flattenPaints,
  formatLc,
  formatRatio,
  measure,
  nearestPassing,
  requiredAt,
  resolveColors,
  sortRows,
  suggestFix,
  summarize,
  worstRun,
  type Backdrop,
  type ContrastRow,
  type LayerPaint,
} from './contrast';

const rgb = (hex: string): RGB => {
  const c = hexToRgb(hex)!;
  return { r: c.r, g: c.g, b: c.b };
};
const solid = (hex: string, opacity = 1): LayerPaint => ({ kind: 'solid', color: rgb(hex), opacity });
const level = (paints: LayerPaint[], opacity = 1): Backdrop => ({ paints, opacity });
const BLACK = rgb('#000000');
const WHITE = rgb('#FFFFFF');
const PAGE = rgb('#F5F5F5');

describe('requiredAt', () => {
  it('gives the WCAG 2 thresholds for each level and text size', () => {
    expect(requiredAt('aa', false)).toBe(4.5);
    expect(requiredAt('aa', true)).toBe(3);
    expect(requiredAt('aaa', false)).toBe(7);
    expect(requiredAt('aaa', true)).toBe(4.5);
  });

  it('agrees with measure about what AA needs', () => {
    const black = { r: 0, g: 0, b: 0 };
    const white = { r: 1, g: 1, b: 1 };
    expect(measure(black, white, 14, 400).required).toBe(requiredAt('aa', false));
    expect(measure(black, white, 24, 400).required).toBe(requiredAt('aa', true));
  });
});

describe('flattenPaints', () => {
  it('returns a single opaque paint as it is', () => {
    expect(flattenPaints([solid('#6A4366')])).toEqual({ ok: true, color: rgb('#6A4366'), alpha: 1 });
  });

  it('keeps the alpha of a lone translucent paint', () => {
    const out = flattenPaints([solid('#FF0000', 0.5)]);
    expect(out).toEqual({ ok: true, color: { r: 1, g: 0, b: 0 }, alpha: 0.5 });
  });

  it('blends a translucent paint over the one below', () => {
    const out = flattenPaints([solid('#FF0000', 0.5), solid('#0000FF')]);
    expect(out.ok && rgbToHex(out.color)).toBe('#800080');
    expect(out.ok && out.alpha).toBe(1);
  });

  it('refuses a gradient or image that shows', () => {
    expect(flattenPaints([{ kind: 'gradient' }])).toEqual({ ok: false, reason: 'gradient' });
    expect(flattenPaints([solid('#FFFFFF', 0.4), { kind: 'image' }])).toEqual({ ok: false, reason: 'image' });
  });

  it('ignores a gradient hidden under an opaque paint', () => {
    expect(flattenPaints([solid('#12181F'), { kind: 'gradient' }])).toEqual({ ok: true, color: rgb('#12181F'), alpha: 1 });
  });

  it('reports an empty stack', () => {
    expect(flattenPaints([])).toEqual({ ok: false, reason: 'none' });
  });
});

describe('resolveColors', () => {
  const hexes = (text: { color: RGB; alpha: number }, chain: Backdrop[], page = PAGE) => {
    const out = resolveColors(text, chain, page);
    if (!out.ok) throw new Error(out.reason);
    return { fg: rgbToHex(out.fg), bg: rgbToHex(out.bg), weight: out.weight };
  };

  it('reads opaque text on its frame fill', () => {
    expect(hexes({ color: BLACK, alpha: 1 }, [level([solid('#FFFFFF')])])).toEqual({ fg: '#000000', bg: '#FFFFFF', weight: 1 });
  });

  it('falls back to the page when no ancestor is filled', () => {
    expect(hexes({ color: BLACK, alpha: 1 }, [level([]), level([])])).toEqual({ fg: '#000000', bg: '#F5F5F5', weight: 1 });
  });

  it('blends translucent text into what is behind it', () => {
    expect(hexes({ color: BLACK, alpha: 0.5 }, [level([solid('#FFFFFF')])])).toEqual({ fg: '#808080', bg: '#FFFFFF', weight: 0.5 });
  });

  it('composites a translucent card over the levels outside it', () => {
    const chain = [level([solid('#FFFFFF', 0.5)]), level([solid('#000000')])];
    expect(hexes({ color: WHITE, alpha: 1 }, chain)).toEqual({ fg: '#FFFFFF', bg: '#808080', weight: 1 });
  });

  it('fades the text when a parent group is faded', () => {
    const chain = [level([], 0.5), level([solid('#FFFFFF')])];
    expect(hexes({ color: BLACK, alpha: 1 }, chain)).toEqual({ fg: '#808080', bg: '#FFFFFF', weight: 0.5 });
  });

  it('fades a filled parent together with its text', () => {
    // A white card at 50% over a black page: the card turns mid grey, black text on it stays black.
    const out = hexes({ color: BLACK, alpha: 1 }, [level([solid('#FFFFFF')], 0.5)], BLACK);
    expect(out).toEqual({ fg: '#000000', bg: '#808080', weight: 0.5 });
  });

  it('stops at a gradient or image that shows through', () => {
    expect(resolveColors({ color: BLACK, alpha: 1 }, [level([solid('#FFFFFF', 0.5), { kind: 'gradient' }])], PAGE)).toEqual({ ok: false, reason: 'gradient' });
    expect(resolveColors({ color: BLACK, alpha: 1 }, [level([]), level([{ kind: 'image' }])], PAGE)).toEqual({ ok: false, reason: 'image' });
  });

  it('ignores a gradient behind an opaque fill', () => {
    const chain = [level([solid('#12181F')]), level([{ kind: 'gradient' }])];
    expect(hexes({ color: WHITE, alpha: 1 }, chain)).toEqual({ fg: '#FFFFFF', bg: '#12181F', weight: 1 });
  });
});

describe('measure', () => {
  it('gives the textbook ratios', () => {
    expect(measure(BLACK, WHITE, 16, 400).ratio).toBeCloseTo(21, 5);
    expect(measure(rgb('#767676'), WHITE, 16, 400).ratio).toBeCloseTo(4.54, 2);
    expect(measure(rgb('#777777'), WHITE, 16, 400).ratio).toBeCloseTo(4.48, 2);
  });

  it('applies the normal-text thresholds', () => {
    const pass = measure(rgb('#767676'), WHITE, 16, 400);
    expect([pass.large, pass.aa, pass.aaa, pass.required]).toEqual([false, true, false, 4.5]);
    const fail = measure(rgb('#777777'), WHITE, 16, 400);
    expect([fail.aa, fail.aaa]).toEqual([false, false]);
    const strong = measure(rgb('#595959'), WHITE, 12, 400);
    expect([strong.aa, strong.aaa]).toEqual([true, true]);
  });

  it('applies the large-text thresholds', () => {
    // #949494 on white is 3.03 : 1. Enough for large text, not for body text.
    const large = measure(rgb('#949494'), WHITE, 24, 400);
    expect([large.large, large.aa, large.aaa, large.required]).toEqual([true, true, false, 3]);
    expect(measure(rgb('#949494'), WHITE, 19, 700).aa).toBe(true);
    expect(measure(rgb('#949494'), WHITE, 19, 400).aa).toBe(false);
    expect(measure(rgb('#767676'), WHITE, 32, 400).aaa).toBe(true);
  });

  it('signs APCA by polarity', () => {
    expect(measure(BLACK, WHITE, 16, 400).lc).toBeCloseTo(106.04, 1);
    expect(measure(WHITE, BLACK, 16, 400).lc).toBeCloseTo(-107.88, 1);
  });
});

describe('formatting', () => {
  it('cuts ratios instead of rounding them up', () => {
    expect(formatRatio(2.9)).toBe('2.9 : 1');
    expect(formatRatio(4.499)).toBe('4.49 : 1');
    expect(formatRatio(4.5)).toBe('4.5 : 1');
    expect(formatRatio(4.35)).toBe('4.35 : 1');
    expect(formatRatio(21)).toBe('21 : 1');
    expect(formatRatio(12.634)).toBe('12.63 : 1');
  });

  it('writes Lc with one decimal', () => {
    expect(formatLc(63.06)).toBe('Lc 63.1');
    expect(formatLc(-78.44)).toBe('Lc -78.4');
    expect(formatLc(0)).toBe('Lc 0');
  });
});

describe('suggestFix', () => {
  const onWhite = [level([solid('#FFFFFF')])];

  it('darkens grey text on white just far enough', () => {
    const fix = suggestFix({ color: rgb('#999999'), paintOpacity: 1, layerOpacity: 1, chain: onWhite, page: PAGE, target: 4.5 })!;
    expect(fix.hex).toBe('#767676');
    expect(fix.opacity).toBe(1);
    expect(fix.opacityRaised).toBe(false);
    expect(fix.ratio).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fix.color, WHITE)).toBeCloseTo(fix.ratio, 10);
  });

  it('lightens text on a dark background', () => {
    const chain = [level([solid('#12181F')])];
    const fix = suggestFix({ color: rgb('#4A525E'), paintOpacity: 1, layerOpacity: 1, chain, page: PAGE, target: 4.5 })!;
    expect(contrastRatio(fix.color, rgb('#12181F'))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fix.color, rgb('#12181F'))).toBeLessThan(4.8);
  });

  it('keeps the hue', () => {
    const fix = suggestFix({ color: rgb('#E08A8A'), paintOpacity: 1, layerOpacity: 1, chain: onWhite, page: PAGE, target: 4.5 })!;
    expect(fix.color.r).toBeGreaterThan(fix.color.g);
    expect(fix.color.g).toBeCloseTo(fix.color.b, 2);
  });

  it('solves for the paint when the text is translucent', () => {
    const input = { color: rgb('#808080'), paintOpacity: 0.8, layerOpacity: 1, chain: onWhite, page: PAGE, target: 4.5 };
    const fix = suggestFix(input)!;
    expect(fix.opacity).toBe(0.8);
    expect(fix.opacityRaised).toBe(false);
    // Put the suggested paint back through the same layers: it has to pass there, not just on its own.
    const after = resolveColors({ color: fix.color, alpha: 0.8 }, onWhite, PAGE);
    expect(after.ok && contrastRatio(after.fg, after.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('raises the paint opacity when no colour can pass through it', () => {
    const fix = suggestFix({ color: BLACK, paintOpacity: 0.3, layerOpacity: 1, chain: onWhite, page: PAGE, target: 4.5 })!;
    expect(fix.opacityRaised).toBe(true);
    expect(fix.opacity).toBe(1);
    expect(fix.hex).toBe('#000000');
  });

  it('gives up when nothing can reach the target', () => {
    const chain = [level([solid('#777777')])];
    expect(suggestFix({ color: rgb('#888888'), paintOpacity: 1, layerOpacity: 1, chain, page: PAGE, target: 7 })).toBeNull();
    expect(suggestFix({ color: BLACK, paintOpacity: 1, layerOpacity: 1, chain: [level([{ kind: 'image' }])], page: PAGE, target: 4.5 })).toBeNull();
  });

  it('tries the other direction on a mid-tone background', () => {
    // White on #777777 is 4.48 : 1, so lightening can never pass. Darkening can.
    const bg = rgb('#777777');
    const fixed = nearestPassing(rgb('#CCCCCC'), bg, 4.5)!;
    expect(contrastRatio(fixed, bg)).toBeGreaterThanOrEqual(4.5);
    expect(fixed.r).toBeLessThan(bg.r);
  });
});

describe('checkPair', () => {
  it('measures two hex colours', () => {
    const out = checkPair('#767676', 'fff')!;
    expect(out.ratio).toBeCloseTo(4.54, 2);
    expect(out.normal).toEqual({ aa: true, aaa: false });
    expect(out.large).toEqual({ aa: true, aaa: true });
    expect(out.lc).toBeGreaterThan(60);
  });

  it('flattens a translucent text colour first', () => {
    const out = checkPair('#00000080', '#FFFFFF')!;
    expect(rgbToHex(out.fg)).toBe('#7F7F7F');
    expect(out.normal.aa).toBe(false);
  });

  it('returns null for anything that is not a hex colour', () => {
    expect(checkPair('', '#FFFFFF')).toBeNull();
    expect(checkPair('#12', '#FFFFFF')).toBeNull();
    expect(checkPair('#000000', 'white')).toBeNull();
  });
});

describe('rows', () => {
  const row = (id: string, ratio: number, lc: number, aa: boolean, fix: boolean): ContrastRow => ({
    id,
    name: id,
    path: id,
    fontSize: 14,
    fontWeight: 400,
    fg: '#000000',
    bg: '#FFFFFF',
    ratio,
    lc,
    large: false,
    aa,
    aaa: ratio >= 7,
    required: 4.5,
    runs: 1,
    fix: fix ? { hex: '#4A525E', ratio: 4.6, opacityRaised: false } : null,
    fixAaa: null,
  });
  const rows = [row('body', 12.6, 90, true, false), row('caption', 2.9, 43, false, true), row('inverse', 3.4, -38, false, false), row('badge', 4.6, 62, true, false)];

  it('sorts worst first by ratio or by Lc', () => {
    expect(sortRows(rows, 'wcag').map((r) => r.id)).toEqual(['caption', 'inverse', 'badge', 'body']);
    expect(sortRows(rows, 'apca').map((r) => r.id)).toEqual(['inverse', 'caption', 'badge', 'body']);
    expect(rows[0].id).toBe('body');
  });

  it('summarises passes, failures and what can be fixed', () => {
    expect(summarize(rows)).toEqual({ total: 4, failing: 2, passing: 2, lowest: 2.9, fixable: ['caption'] });
    expect(summarize([])).toEqual({ total: 0, failing: 0, passing: 0, lowest: null, fixable: [] });
  });
});

describe('worstRun', () => {
  const white = hexToRgb('#FFFFFF') as RGB;
  const run = (hex: string, size: number) => ({ size, result: measure(hexToRgb(hex) as RGB, white, size, 400) });

  it('picks failing small text over a large heading with a lower ratio that passes', () => {
    const heading = run('#8A8A8A', 32); // about 3.45 to 1: passes for large text
    const body = run('#7A7A7A', 12); // about 4.29 to 1: fails for body text
    expect(heading.result.ratio).toBeLessThan(body.result.ratio);
    expect(heading.result.aa).toBe(true);
    expect(body.result.aa).toBe(false);
    expect(worstRun([heading, body])).toBe(body);
    expect(worstRun([body, heading])).toBe(body);
  });

  it('picks the same colour at the size that fails', () => {
    const large = run('#808080', 24);
    const small = run('#808080', 12);
    expect(worstRun([large, small])).toBe(small);
  });

  it('picks the lower ratio when both fail at the same size', () => {
    const worse = run('#BBBBBB', 12);
    expect(worstRun([run('#999999', 12), worse])).toBe(worse);
  });
});
