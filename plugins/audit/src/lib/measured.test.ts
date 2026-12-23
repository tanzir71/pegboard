import { describe, expect, it } from 'vitest';
import { adviseOver, cutsThrough, measureOver, readMeasured, shareUnder, type Pixels } from './measured';

type Px = [number, number, number, number];
function picture(width: number, height: number, at: (x: number, y: number) => Px): Pixels {
  const data: number[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.push(...at(x, y));
  return { data, width, height };
}
// Two bars, like the strokes of an H, in a 40 by 20 box.
const glyph = (x: number, y: number) => y > 4 && y < 15 && ((x > 5 && x < 10) || (x > 28 && x < 33));
const alone = picture(40, 20, (x, y) => (glyph(x, y) ? [255, 255, 255, 255] : [0, 0, 0, 0]));

describe('measureOver', () => {
  it('reads a flat background the way the formula does', () => {
    const seen = picture(40, 20, (x, y) => (glyph(x, y) ? [255, 255, 255, 255] : [118, 118, 118, 255]));
    const r = readMeasured(measureOver(alone, seen, 1)!);
    expect(r.low).toBeCloseTo(4.54, 2);
    expect(r.mid).toBeCloseTo(4.54, 2);
    expect([r.fg, r.bg]).toEqual(['#FFFFFF', '#767676']);
  });

  it('goes by the weakest part when the background changes', () => {
    // Dark on the left, light on the right.
    const seen = picture(40, 20, (x, y) => (glyph(x, y) ? [255, 255, 255, 255] : x < 20 ? [20, 20, 20, 255] : [200, 200, 200, 255]));
    const m = measureOver(alone, seen, 1)!;
    const r = readMeasured(m);
    expect(r.low).toBeCloseTo(1.67, 1);
    expect(r.bg).toBe('#C8C8C8');
    expect(shareUnder(m, 4.5)).toBeCloseTo(0.5, 1);
  });

  it('leaves pixels far from the glyphs out', () => {
    // The strip down the middle is white, but no glyph is near it.
    const seen = picture(40, 20, (x, y) => (glyph(x, y) ? [255, 255, 255, 255] : x > 14 && x < 24 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    expect(readMeasured(measureOver(alone, seen, 1)!).low).toBeCloseTo(21, 1);
  });

  it('reads see-through text by how it looks', () => {
    const half = picture(40, 20, (x, y) => (glyph(x, y) ? [255, 255, 255, 128] : [0, 0, 0, 0]));
    const seen = picture(40, 20, (x, y) => (glyph(x, y) ? [128, 128, 128, 255] : [0, 0, 0, 255]));
    expect(readMeasured(measureOver(half, seen, 1)!).fg).toBe('#808080');
  });

  it('leaves out letters that a frame cuts off, even when they have the colour of what is there', () => {
    // The frame ends in the middle. Past it the page is white, like the text.
    const seen = picture(40, 20, (x, y) => (x >= 20 || glyph(x, y) ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    expect(readMeasured(measureOver(alone, seen, 1)!).low).toBe(1);
    const place = { cuts: cutsThrough({ x: 100, y: 0, width: 40, height: 20 }, [{ transform: [[1, 0, 0], [0, 1, 0]], width: 120, height: 200 }], 1), fade: 1 };
    expect(readMeasured(measureOver(alone, seen, 1, place)!).low).toBeCloseTo(21, 1);
    expect(measureOver(alone, seen, 1, { cuts: [[0, 0, -1]], fade: 1 })).toBe(null);
  });

  it('leaves out letters under another layer, and tells that from faded ones', () => {
    const lid = picture(40, 20, (x, y) => (x >= 20 ? [225, 29, 72, 255] : glyph(x, y) ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    expect(readMeasured(measureOver(alone, lid, 1)!).low).toBeCloseTo(21, 1);
    // Inside a frame at half strength white over black is grey, and still the text.
    const faded = picture(40, 20, (x, y) => (glyph(x, y) ? [128, 128, 128, 255] : [0, 0, 0, 255]));
    expect(measureOver(alone, faded, 1)).toBe(null);
    expect(readMeasured(measureOver(alone, faded, 1, { cuts: [], fade: 0.5 })!).fg).toBe('#808080');
    // A blend mode can turn it into any colour, so nothing is ruled out.
    const blended = picture(40, 20, (x, y) => (glyph(x, y) ? [200, 0, 0, 255] : [0, 0, 0, 255]));
    expect(readMeasured(measureOver(alone, blended, 1, { cuts: [], fade: null })!).fg).toBe('#C80000');
  });

  it('says nothing when there is nothing to compare', () => {
    const empty = picture(40, 20, () => [0, 0, 0, 0]);
    expect(measureOver(empty, alone, 1)).toBe(null);
    expect(measureOver(alone, picture(80, 40, () => [0, 0, 0, 255]), 1)).toBe(null);
  });
});

describe('cutsThrough', () => {
  const box = { x: 50, y: 10, width: 100, height: 40 };
  const passes = (cuts: ReadonlyArray<readonly number[]>, x: number, y: number) => cuts.every(([a, b, c]) => a * x + b * y + c >= 0);
  it('keeps only the edges that run through the box, in pixels', () => {
    expect(cutsThrough(box, [{ transform: [[1, 0, 0], [0, 1, 0]], width: 400, height: 400 }], 2)).toEqual([]);
    const cuts = cutsThrough(box, [{ transform: [[1, 0, 0], [0, 1, 0]], width: 120, height: 400 }], 2);
    expect(cuts).toHaveLength(1);
    // The frame ends 70 px into the box, which is pixel 140.
    expect([passes(cuts, 139, 5), passes(cuts, 141, 5)]).toEqual([true, false]);
  });
  it('follows a turned frame', () => {
    // A quarter turn: the frame's width runs down the page, its height to the left.
    const cuts = cutsThrough(box, [{ transform: [[0, -1, 120], [1, 0, 0]], width: 30, height: 200 }], 1);
    expect([passes(cuts, 10, 10), passes(cuts, 80, 10), passes(cuts, 10, 30)]).toEqual([true, false, false]);
  });
});

describe('adviseOver', () => {
  const seen = picture(40, 20, (x, y) => (glyph(x, y) ? [255, 255, 255, 255] : [150, 150, 150, 255]));
  const m = measureOver(alone, seen, 1)!;
  it('finds the lightest veil that makes the text pass', () => {
    const { veil, text } = adviseOver(m, 4.5);
    expect(veil?.colour).toBe('black');
    // White on #969696 darkened by a quarter is #717171, 4.9 to 1. A fifth gives #787878, 4.4.
    expect(veil?.opacity).toBe(25);
    expect(text).toEqual({ colour: 'black', ratio: expect.closeTo(7.1, 0) });
  });
});
