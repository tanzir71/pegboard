import { describe, expect, it } from 'vitest';
import { hexToRgb } from '@ofp/shared';
import { colourDistance, deltaE2000, rgbToLab } from './perceptual';

describe('rgbToLab', () => {
  it('puts white at 100, 0, 0 and red at its known place', () => {
    const white = rgbToLab({ r: 1, g: 1, b: 1 });
    expect(white.L).toBeCloseTo(100, 3);
    expect(Math.abs(white.a)).toBeLessThan(0.01);
    expect(Math.abs(white.b)).toBeLessThan(0.01);
    const red = rgbToLab({ r: 1, g: 0, b: 0 });
    expect(red.L).toBeCloseTo(53.24, 1);
    expect(red.a).toBeCloseTo(80.09, 1);
    expect(red.b).toBeCloseTo(67.2, 1);
  });
});

describe('deltaE2000', () => {
  // Published test pairs for the formula (Sharma, Wu and Dalal 2005): blue turn, hue wrap, greys, near black.
  const PAIRS: Array<[number[], number[], number]> = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];
  it('matches the published pairs to four decimals', () => {
    for (const [p, q, want] of PAIRS) {
      const a = { L: p[0], a: p[1], b: p[2] };
      const b = { L: q[0], a: q[1], b: q[2] };
      expect(deltaE2000(a, b)).toBeCloseTo(want, 4);
      expect(deltaE2000(b, a)).toBeCloseTo(want, 4);
    }
  });

  it('is zero for the same colour and large for black on white', () => {
    const c = hexToRgb('#6A4366')!;
    expect(colourDistance(c, c)).toBe(0);
    expect(colourDistance(hexToRgb('#000000')!, hexToRgb('#FFFFFF')!)).toBeCloseTo(100, 1);
  });
});
