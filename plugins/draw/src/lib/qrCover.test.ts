import { describe, expect, it } from 'vitest';
import { encodeQr } from './qr';
import { alignmentPlaces, blockOf, capacityH, codewordMap, isFixed, placeLogo } from './qrCover';
import { makeCode } from './qrMake';

describe('the grid of a code', () => {
  it('knows where the alignment squares are', () => {
    expect(alignmentPlaces(1)).toEqual([]);
    expect(alignmentPlaces(2)).toEqual([6, 18]);
    expect(alignmentPlaces(7)).toEqual([6, 22, 38]);
    expect(alignmentPlaces(32)).toEqual([6, 34, 60, 86, 112, 138]);
    expect(alignmentPlaces(40)).toEqual([6, 30, 58, 86, 114, 142, 170]);
  });

  it('counts the codewords the standard gives each version', () => {
    // ISO/IEC 18004, table 1.
    expect([1, 2, 7, 14, 25, 40].map((v) => codewordMap(v).total)).toEqual([26, 44, 196, 581, 1588, 3706]);
  });

  it('agrees with the encoder on how much every version holds at the highest recovery', () => {
    for (let version = 1; version <= 40; version++) {
      const most = capacityH(version);
      expect(encodeQr('a'.repeat(most), 'H').version, `version ${version}`).toBe(version);
      if (version < 40) expect(encodeQr('a'.repeat(most + 1), 'H').version, `past version ${version}`).toBe(version + 1);
      else expect(encodeQr('a'.repeat(most + 1), 'H').error).not.toBe('');
    }
  });

  it('deals every codeword to a block, with sizes that differ by one at most', () => {
    for (const version of [1, 5, 13, 40]) {
      const { total } = codewordMap(version);
      const owner = blockOf(version, total);
      expect(owner).toHaveLength(total);
      const sizes = owner.reduce<Record<number, number>>((sum, b) => ({ ...sum, [b]: (sum[b] || 0) + 1 }), {});
      expect(Math.max(...Object.values(sizes)) - Math.min(...Object.values(sizes))).toBeLessThanOrEqual(1);
    }
  });

  it('treats eyes, timing lines and version marks as fixed', () => {
    expect([isFixed(7, 0, 0), isFixed(7, 6, 20), isFixed(7, 0, 35), isFixed(7, 22, 22), isFixed(7, 12, 12)]).toEqual([true, true, true, true, false]);
  });
});

describe('placeLogo', () => {
  const style = { share: 0.2, pad: 0.5, area: 'square' as const };

  it('clears whole modules around the middle', () => {
    const p = placeLogo(25, 1, style);
    expect([p.x, p.y, p.w, p.h]).toEqual([10, 10, 5, 5]);
    // Five modules plus half a one on each side touches seven.
    expect(p.cleared[12].filter(Boolean)).toHaveLength(7);
    expect(p.covered).toBeCloseTo(49 / 625, 6);
    expect(placeLogo(25, 1, { ...style, area: 'circle' }).covered).toBeLessThan(p.covered);
  });

  it('keeps the area of a wide logo the same', () => {
    const p = placeLogo(41, 4, style);
    expect(p.w / p.h).toBeCloseTo(4, 6);
    expect(p.w * p.h).toBeCloseTo((41 * 0.2) ** 2, 6);
  });

  it('uses up more of the repair the larger it gets, and goes past the limit', () => {
    const used = [0.1, 0.2, 0.3, 0.4].map((share) => placeLogo(25, 1, { ...style, share }).used);
    for (let i = 1; i < used.length; i++) expect(used[i]).toBeGreaterThan(used[i - 1]);
    expect(used[0]).toBeLessThan(0.5);
    expect(used[3]).toBeGreaterThan(1);
  });

  it('never clears an eye, however large it is', () => {
    const p = placeLogo(21, 1, { share: 0.4, pad: 3, area: 'square' });
    for (let i = 0; i < 7; i++) expect([p.cleared[6][i], p.cleared[6][20 - i], p.cleared[20 - i][6]]).toEqual([false, false, false]);
  });

  it('raises the recovery to the highest level and refuses a logo the code cannot carry', () => {
    const text = 'https://example.com';
    expect(makeCode(text, 'L', null).qr.version).toBeLessThan(makeCode(text, 'L', { aspect: 1, style }).qr.version);
    expect(makeCode(text, 'L', { aspect: 1, style }).problem).toBe('');
    expect(makeCode(text, 'L', { aspect: 1, style: { ...style, share: 0.4 } }).problem).toBe('logo');
    expect(makeCode('', 'M', null).problem).toBe('empty');
    expect(makeCode('a'.repeat(1300), 'L', { aspect: 1, style }).problem).toBe('long');
  });
});
