import { describe, expect, it } from 'vitest';
import { BLUE_SIDE, blueNoise } from './blue-noise';
import { MAX_CURVE_POINTS, STRAIGHT, curveTable, formatCurve, parseCurve } from './curve';

describe('tone curves', () => {
  it('reads and writes points, sorted and held inside the plot', () => {
    expect(parseCurve('200,300;0,10;90,-4')).toEqual([[0, 10], [90, 0], [200, 255]]);
    expect(formatCurve([[0, 10], [90, 0]])).toBe('0,10;90,0');
    expect(formatCurve(parseCurve(STRAIGHT))).toBe(STRAIGHT);
  });
  it('falls back to a straight line, and keeps one point per input and twelve at most', () => {
    for (const bad of [undefined, '', '5,5', 'a,b;c,d']) expect(formatCurve(parseCurve(bad))).toBe(STRAIGHT);
    expect(parseCurve('0,0;0,90;255,255')).toEqual([[0, 0], [255, 255]]);
    expect(parseCurve(Array.from({ length: 30 }, (_v, i) => `${i * 8},${i}`).join(';')).length).toBe(MAX_CURVE_POINTS);
  });
  it('passes through every point and changes nothing when straight', () => {
    const straight = curveTable(parseCurve(STRAIGHT));
    for (const x of [0, 1, 77, 128, 255]) expect(straight[x]).toBeCloseTo(x, 3);
    const bent = curveTable(parseCurve('0,20;64,40;190,220;255,240'));
    expect([bent[0], bent[64], bent[190], bent[255]].map(Math.round)).toEqual([20, 40, 220, 240]);
  });
  it('never overshoots between two points, however steep', () => {
    const steep = curveTable(parseCurve('0,0;120,10;130,245;255,250'));
    for (let x = 1; x < 256; x++) expect(steep[x]).toBeGreaterThanOrEqual(steep[x - 1] - 1e-4);
    expect(Math.min(...steep)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steep)).toBeLessThanOrEqual(250.001);
  });
  it('stays flat outside the first and last point', () => {
    const table = curveTable(parseCurve('50,30;200,180'));
    expect([table[0], table[49], table[201], table[255]].map(Math.round)).toEqual([30, 30, 180, 180]);
  });
});

describe('blue noise', () => {
  const map = blueNoise();
  it('uses every threshold once', () => {
    expect(map.length).toBe(BLUE_SIDE * BLUE_SIDE);
    expect(new Set(map).size).toBe(map.length);
    expect(Math.min(...map)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...map)).toBeLessThanOrEqual(1);
  });
  it('spreads a tenth of the dots without letting two touch, across the edges too', () => {
    const on = (x: number, y: number) => map[((y + BLUE_SIDE) % BLUE_SIDE) * BLUE_SIDE + ((x + BLUE_SIDE) % BLUE_SIDE)] < 0.1;
    let dots = 0;
    let touching = 0;
    for (let y = 0; y < BLUE_SIDE; y++) {
      for (let x = 0; x < BLUE_SIDE; x++) {
        if (!on(x, y)) continue;
        dots++;
        if (on(x + 1, y) || on(x, y + 1) || on(x - 1, y) || on(x, y - 1)) touching++;
      }
    }
    expect(dots).toBeGreaterThan(390);
    // Plain random dots would touch about a third of the time.
    expect(touching / dots).toBeLessThan(0.02);
  });
});
