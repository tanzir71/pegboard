import { describe, expect, it } from 'vitest';
import { HIGHLIGHT, diffImages, diffRows, mismatchPercent, percentLabel, planCompare, sizeNote, toleranceFromPercent } from './diff';

type Px = [number, number, number, number];
const WHITE: Px = [255, 255, 255, 255];
const BLACK: Px = [0, 0, 0, 255];
const RED: Px = [255, 0, 0, 255];

const image = (...pixels: Px[]): Uint8ClampedArray => new Uint8ClampedArray(pixels.reduce<number[]>((out, p) => out.concat(p), []));
const pixel = (data: Uint8ClampedArray, index: number): number[] => Array.from(data.subarray(index * 4, index * 4 + 4));
const MAGENTA = [...HIGHLIGHT, 255];

describe('diffImages', () => {
  it('finds no difference between identical images', () => {
    const a = image(WHITE, BLACK, RED, WHITE);
    const result = diffImages(a, 2, a, 2, 2, { tolerance: 0 });
    expect(result.mismatched).toBe(0);
    expect(result.total).toBe(4);
    expect(result.percent).toBe(0);
  });

  it('counts and paints the pixels that differ', () => {
    const a = image(WHITE, BLACK, RED, WHITE);
    const b = image(WHITE, WHITE, RED, BLACK);
    const result = diffImages(a, 2, b, 2, 2, { tolerance: 0 });
    expect(result.mismatched).toBe(2);
    expect(result.percent).toBe(50);
    expect(pixel(result.pixels, 1)).toEqual(MAGENTA);
    expect(pixel(result.pixels, 3)).toEqual(MAGENTA);
  });

  it('shows matching pixels as a faded grey copy of the design', () => {
    const a = image(WHITE, BLACK, RED, [0, 0, 255, 255]);
    const result = diffImages(a, 2, a, 2, 2, { tolerance: 0 });
    // White stays white. Black keeps a quarter of its contrast: 255 - 255 * 0.25 = 191.
    expect(pixel(result.pixels, 0)).toEqual([255, 255, 255, 255]);
    expect(pixel(result.pixels, 1)).toEqual([191, 191, 191, 255]);
    // Red has a luma of 0.299 * 255 = 76.2: 255 - (255 - 76.2) * 0.25 = 210.
    expect(pixel(result.pixels, 2)).toEqual([210, 210, 210, 255]);
    // Blue: 0.114 * 255 = 29.1, faded to 199.
    expect(pixel(result.pixels, 3)).toEqual([199, 199, 199, 255]);
  });

  it('ignores differences within the tolerance', () => {
    const a = image([100, 100, 100, 255], [100, 100, 100, 255], [100, 100, 100, 255]);
    const b = image([110, 100, 100, 255], [100, 111, 100, 255], [100, 100, 90, 255]);
    expect(diffImages(a, 1, b, 1, 3, { tolerance: 10 }).mismatched).toBe(1);
    expect(diffImages(a, 1, b, 1, 3, { tolerance: 9 }).mismatched).toBe(3);
    expect(diffImages(a, 1, b, 1, 3, { tolerance: 11 }).mismatched).toBe(0);
    expect(pixel(diffImages(a, 1, b, 1, 3, { tolerance: 10 }).pixels, 1)).toEqual(MAGENTA);
  });

  it('compares transparent pixels as if drawn on white', () => {
    const clear = image([0, 0, 0, 0], [255, 0, 0, 128]);
    const solid = image(WHITE, [255, 127, 127, 255]);
    expect(diffImages(clear, 1, solid, 1, 2, { tolerance: 0 }).mismatched).toBe(0);
    expect(diffImages(clear, 1, image(BLACK, [255, 127, 127, 255]), 1, 2, { tolerance: 0 }).mismatched).toBe(1);
  });

  it('counts rows that only one image has as different', () => {
    const a = image(WHITE, WHITE);
    const b = image(WHITE, WHITE, WHITE, WHITE, WHITE, WHITE);
    const result = diffImages(a, 1, b, 3, 2, { tolerance: 0 });
    expect(result.height).toBe(3);
    expect(result.total).toBe(6);
    expect(result.mismatched).toBe(4);
    expect(pixel(result.pixels, 0)).toEqual([255, 255, 255, 255]);
    expect(pixel(result.pixels, 2)).toEqual(MAGENTA);
    expect(pixel(result.pixels, 5)).toEqual(MAGENTA);
    // The same holds when the design is the taller one.
    expect(diffImages(b, 3, a, 1, 2, { tolerance: 0 }).mismatched).toBe(4);
  });

  it('paints in another colour when asked', () => {
    const result = diffImages(image(WHITE), 1, image(BLACK), 1, 1, { tolerance: 0, highlight: [0, 200, 80] });
    expect(pixel(result.pixels, 0)).toEqual([0, 200, 80, 255]);
  });

  it('refuses data that does not match the stated size', () => {
    expect(() => diffImages(image(WHITE), 2, image(WHITE), 1, 1, { tolerance: 0 })).toThrow('Both images must be RGBA and as wide as stated.');
  });
});

describe('diffRows', () => {
  it('gives the same result in slices as in one pass', () => {
    const width = 4;
    const height = 6;
    const a = new Uint8ClampedArray(width * height * 4);
    const b = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < a.length; i++) {
      a[i] = (i * 37) % 256;
      b[i] = i % 5 === 0 ? (i * 91) % 256 : a[i];
    }
    const whole = diffImages(a, height, b, height, width, { tolerance: 20 });
    const out = new Uint8ClampedArray(width * height * 4);
    let mismatched = 0;
    for (let row = 0; row < height; row += 2) mismatched += diffRows(a, height, b, height, width, out, row, row + 2, { tolerance: 20 });
    expect(mismatched).toBe(whole.mismatched);
    expect(Array.from(out)).toEqual(Array.from(whole.pixels));
    expect(whole.mismatched).toBeGreaterThan(0);
    expect(whole.mismatched).toBeLessThan(width * height);
  });

  it('leaves rows outside the slice untouched', () => {
    const a = image(WHITE, WHITE);
    const b = image(BLACK, BLACK);
    const out = new Uint8ClampedArray(8);
    expect(diffRows(a, 2, b, 2, 1, out, 1, 2, { tolerance: 0 })).toBe(1);
    expect(Array.from(out)).toEqual([0, 0, 0, 0, ...MAGENTA]);
  });
});

describe('labels', () => {
  it('turns a slider percentage into a channel difference', () => {
    expect(toleranceFromPercent(0)).toBe(0);
    expect(toleranceFromPercent(10)).toBe(26);
    expect(toleranceFromPercent(100)).toBe(255);
    expect(toleranceFromPercent(140)).toBe(255);
  });

  it('writes the mismatch for people', () => {
    expect(mismatchPercent(41203, 1296000)).toBeCloseTo(3.1792, 4);
    expect(mismatchPercent(1, 0)).toBe(0);
    expect(percentLabel(0)).toBe('0%');
    expect(percentLabel(0.04)).toBe('under 0.1%');
    expect(percentLabel(3.1792)).toBe('3.2%');
    expect(percentLabel(41.4)).toBe('41%');
    expect(percentLabel(100)).toBe('100%');
  });
});

describe('planCompare', () => {
  it('keeps both images when the widths already match', () => {
    expect(planCompare({ width: 1440, height: 900 }, { width: 1440, height: 990 })).toEqual({ width: 1440, heightA: 900, heightB: 990, scaledA: false, scaledB: false });
  });

  it('scales the wider image down to the narrower one', () => {
    expect(planCompare({ width: 1440, height: 900 }, { width: 2880, height: 1800 })).toEqual({ width: 1440, heightA: 900, heightB: 900, scaledA: false, scaledB: true });
    expect(planCompare({ width: 1440, height: 900 }, { width: 390, height: 844 })).toEqual({ width: 390, heightA: 244, heightB: 844, scaledA: true, scaledB: false });
  });

  it('never goes wider than the limit', () => {
    expect(planCompare({ width: 6000, height: 3000 }, { width: 6000, height: 3000 }, 4096).width).toBe(4096);
  });

  it('narrows both images when one would be too tall', () => {
    // A long page: 1440 x 20000 against a 1440 x 900 frame, with at most 8192 rows.
    const plan = planCompare({ width: 1440, height: 900 }, { width: 1440, height: 20000 }, 4096, 8192);
    expect(plan).toEqual({ width: 589, heightA: 368, heightB: 8181, scaledA: true, scaledB: true });
    expect(planCompare({ width: 1440, height: 900 }, { width: 1440, height: 8000 }, 4096, 8192).width).toBe(1440);
  });
});

describe('sizeNote', () => {
  it('says nothing when the sizes match', () => {
    const a = { width: 1440, height: 900 };
    expect(sizeNote(a, a, planCompare(a, a))).toBe('');
  });

  it('states a height difference', () => {
    const a = { width: 1440, height: 900 };
    const b = { width: 1440, height: 990 };
    expect(sizeNote(a, b, planCompare(a, b))).toBe('The build is 90 px taller than the design. The extra rows count as different.');
    expect(sizeNote(b, a, planCompare(b, a))).toBe('The build is 90 px shorter than the design. The extra rows count as different.');
  });

  it('states a width difference and the height that follows from it', () => {
    const a = { width: 1440, height: 900 };
    const b = { width: 2880, height: 1900 };
    expect(sizeNote(a, b, planCompare(a, b))).toBe(
      'The design is 1440 px wide and the build is 2880 px, so both are compared at 1440 px. At that width the build is 50 px taller than the design. The extra rows count as different.',
    );
    const same = { width: 2880, height: 1800 };
    expect(sizeNote(a, same, planCompare(a, same))).toBe('The design is 1440 px wide and the build is 2880 px, so both are compared at 1440 px.');
  });
});
