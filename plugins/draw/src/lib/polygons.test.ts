import { describe, expect, it } from 'vitest';
import { DEFAULT_POLYGONS, MAX_POINTS, areaOf, drawPolygons, grown, polygonSvg, readPolygons, usableCell, type Picture, type PointKind, type PolygonOptions, type ShapeKind } from './polygons';
import { hexOf, labOf, rampAt, shaded } from './polygons/colour';
import { coverOf, edgesOf, meanUnder, type Pixels } from './polygons/picture';
import { FRAME_SIZES, POLYGON_PRESETS, PRESET_GROUPS, presetFor } from './polygons/presets';

const opts = (over: Partial<PolygonOptions> = {}): PolygonOptions => ({ ...DEFAULT_POLYGONS, ...over });

/** Left half one colour, right half another, with a clear strip along the bottom when asked for. */
function halves(w: number, h: number, left: number[], right: number[], clearFrom = h): Picture {
  const data: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.push(...(x < w / 2 ? left : right), y >= clearFrom ? 0 : 255);
  const pixels: Pixels = { w, h, data };
  return { pixels, edges: edgesOf(pixels) };
}

const covered = (art: ReturnType<typeof drawPolygons>): number => art.shapes.reduce((sum, s) => sum + areaOf(s.xy), 0);

describe('covering the frame', () => {
  const shapes: ShapeKind[] = ['triangles', 'cells', 'grid'];
  const points: PointKind[] = ['jitter', 'even', 'random', 'rings', 'edges'];
  const picture = halves(60, 40, [20, 40, 60], [230, 220, 200]);

  for (const shape of shapes)
    for (const kind of shape === 'grid' ? points.slice(0, 1) : points)
      it(`${shape} over ${kind} points leave no gap and no overlap`, () => {
        for (const [w, h] of [[600, 400], [320, 900], [90, 40]])
          for (const variance of [0, 50, 100])
            for (const cell of [38, 160]) {
              const art = drawPolygons(opts({ shape, points: kind, variance, cell, seed: 11 + variance }), w, h, picture);
              expect(art.shapes.length, `${w} ${h} ${variance} ${cell}`).toBeGreaterThan(0);
              expect(Math.abs(covered(art) - w * h) / (w * h), `${w} ${h} ${variance} ${cell}`).toBeLessThan(2e-4);
              for (const s of art.shapes) for (let i = 0; i < s.xy.length; i += 2) expect(s.xy[i] >= -1e-6 && s.xy[i] <= w + 1e-6 && s.xy[i + 1] >= -1e-6 && s.xy[i + 1] <= h + 1e-6).toBe(true);
            }
      });

  it('draws the same thing from the same seed and another from the next', () => {
    const draw = (seed: number) => polygonSvg(drawPolygons(opts({ seed }), 400, 300), opts());
    expect(draw(5)).toBe(draw(5));
    expect(draw(5)).not.toBe(draw(6));
  });

  it('makes more shapes from smaller cells', () => {
    const count = (cell: number) => drawPolygons(opts({ cell }), 1200, 800).shapes.length;
    expect(count(40)).toBeGreaterThan(count(80) * 3);
    expect(count(80)).toBeGreaterThan(count(200) * 3);
  });

  it('raises the cell size on a frame that would need too many points, and stays quick', () => {
    expect(usableCell(opts({ cell: 100 }), 1920, 1080)).toBe(100);
    for (const shape of shapes) {
      const start = Date.now();
      const art = drawPolygons(opts({ shape, cell: 12, points: 'even', variance: 100 }), 8000, 8000);
      expect(art.cell).toBeGreaterThan(12);
      expect(art.shapes.length).toBeLessThan(MAX_POINTS * 2.6);
      expect(covered(art) / 64e6).toBeCloseTo(1, 3);
      expect(Date.now() - start).toBeLessThan(20000);
    }
  });
});

describe('colour', () => {
  it('goes there and back between hex and the mixing space', () => {
    for (const hex of ['#000000', '#FFFFFF', '#1E6F78', '#E8432E', '#7F7F7F']) expect(hexOf(labOf(hex))).toBe(hex);
    const stops = ['#000000', '#FF0000', '#FFFFFF'].map(labOf);
    expect(hexOf(rampAt(stops, 0.5))).toBe('#FF0000');
    expect(hexOf(rampAt(stops, 7))).toBe('#FFFFFF');
    expect(shaded(labOf('#808080'), 0.1)[0]).toBeGreaterThan(labOf('#808080')[0]);
  });

  it('runs a gradient along its angle and out from its centre', () => {
    const plain = opts({ colors: ['#000000', '#FFFFFF'], relief: 0, scatter: 0, cell: 30 });
    const light = (o: PolygonOptions, x: number, y: number): number => {
      const near = drawPolygons(o, 300, 300).shapes.map((s) => {
        const n = s.xy.length / 2;
        const [mx, my] = [s.xy.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0) / n, s.xy.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0) / n];
        return { d: Math.hypot(mx - x, my - y), l: labOf(s.fill)[0] };
      });
      return near.sort((a, b) => a.d - b.d)[0].l;
    };
    const right = { ...plain, angle: 0 };
    expect(light(right, 280, 150)).toBeGreaterThan(light(right, 20, 150) + 0.6);
    const down = { ...plain, angle: 90 };
    expect(light(down, 150, 280)).toBeGreaterThan(light(down, 150, 20) + 0.6);
    const out: PolygonOptions = { ...plain, ramp: 'radial', cx: 0, cy: 0 };
    expect(light(out, 5, 5)).toBeLessThan(0.2);
    expect(light(out, 290, 290)).toBeGreaterThan(0.85);
  });

  it('gives one flat colour without light and many shades with it', () => {
    const fills = (relief: number) => new Set(drawPolygons(opts({ source: 'single', base: '#2F6B5E', relief }), 600, 400).shapes.map((s) => s.fill));
    expect(Array.from(fills(0))).toEqual(['#2F6B5E']);
    expect(fills(60).size).toBeGreaterThan(20);
    // The background as a whole keeps the colour that was picked.
    const mean = drawPolygons(opts({ source: 'single', base: '#2F6B5E', relief: 50 }), 900, 700).shapes.reduce((sum, s, _i, all) => sum + labOf(s.fill)[0] / all.length, 0);
    expect(Math.abs(mean - labOf('#2F6B5E')[0])).toBeLessThan(0.06);
  });

  it('turns the light around', () => {
    const at = (light: number) => drawPolygons(opts({ source: 'single', relief: 60, light }), 300, 300).shapes.map((s) => s.fill);
    expect(at(0)).not.toEqual(at(180));
  });
});

describe('pictures', () => {
  it('takes the mean colour under each shape', () => {
    const picture = halves(80, 40, [200, 30, 30], [20, 60, 180]);
    const art = drawPolygons(opts({ source: 'picture', relief: 0, cell: 20 }), 400, 200, picture);
    for (const s of art.shapes) {
      const xs = s.xy.filter((_, i) => i % 2 === 0);
      if (Math.max(...xs) < 190) expect(s.fill).toBe('#C81E1E');
      if (Math.min(...xs) > 210) expect(s.fill).toBe('#143CB4');
    }
  });

  it('leaves clear parts of a picture clear', () => {
    const picture = halves(40, 40, [200, 30, 30], [20, 60, 180], 20);
    const art = drawPolygons(opts({ source: 'picture', cell: 20 }), 200, 200, picture);
    expect(covered(art) / 40000).toBeGreaterThan(0.42);
    expect(covered(art) / 40000).toBeLessThan(0.62);
  });

  it('covers a frame of another shape from the middle of the picture', () => {
    const px: Pixels = { w: 100, h: 50, data: [] };
    expect(coverOf(px, 200, 200)).toEqual({ scale: 0.25, dx: 25, dy: 0 });
    const solid = halves(100, 50, [10, 10, 10], [10, 10, 10]).pixels;
    const mean = meanUnder(solid, coverOf(solid, 200, 200), [0, 0, 200, 0, 200, 200, 0, 200]);
    expect(mean && mean[0]).toBeCloseTo(0.003, 3);
  });

  it('finds outlines and puts more points along them', () => {
    const picture = halves(120, 80, [10, 10, 10], [240, 240, 240]);
    const columns = new Set(picture.edges.ridge.map((i) => i % 120));
    expect(columns.size).toBeGreaterThan(0);
    for (const x of columns) expect(Math.abs(x - 59.5)).toBeLessThan(2);
    const art = drawPolygons(opts({ points: 'edges', cell: 60, variance: 80 }), 600, 400, picture);
    const mid = (s: { xy: number[] }) => (s.xy[0] + s.xy[2] + s.xy[4]) / 3;
    const near = art.shapes.filter((s) => Math.abs(mid(s) - 300) < 50).length;
    const far = art.shapes.filter((s) => Math.abs(mid(s) - 100) < 50).length;
    expect(near).toBeGreaterThan(far * 2);
    // Nothing to follow in a plain picture, so the points are spread evenly.
    expect(halves(40, 40, [9, 9, 9], [9, 9, 9]).edges.ridge).toEqual([]);
  });

  it('draws without a picture until one is chosen', () => {
    expect(drawPolygons(opts({ source: 'picture', points: 'edges' }), 300, 200).shapes.length).toBeGreaterThan(5);
  });
});

describe('output', () => {
  it('reaches over its neighbours, whichever way the corners run', () => {
    const square = [0, 0, 10, 0, 10, 10, 0, 10];
    expect(areaOf(grown(square, 0.5))).toBeCloseTo(121, 5);
    expect(areaOf(grown([0, 10, 10, 10, 10, 0, 0, 0], 0.5))).toBeCloseTo(121, 5);
    const spike = grown([0, 0, 100, 1, 0, 2], 0.4);
    expect(spike[2]).toBeLessThan(101.3);
  });

  it('writes one path per shape and one for all the lines, each side once', () => {
    const o = opts({ shape: 'grid', variance: 0, cell: 50, lines: true, lineWidth: 2 });
    const art = drawPolygons(o, 200, 173);
    const svg = polygonSvg(art, o);
    expect((svg.match(/<path/g) || []).length).toBe(art.shapes.length + 1);
    expect(svg).toContain('stroke-width="2"');
    const sides = new Set<string>();
    for (let i = 0; i < art.lines.length; i += 4) {
      const ends = [`${art.lines[i].toFixed(1)},${art.lines[i + 1].toFixed(1)}`, `${art.lines[i + 2].toFixed(1)},${art.lines[i + 3].toFixed(1)}`].sort().join(' ');
      expect(sides.has(ends)).toBe(false);
      sides.add(ends);
    }
    expect(sides.size).toBeGreaterThan(20);
    expect(svg).not.toMatch(/NaN|Infinity/);
  });
});

describe('presets and settings', () => {
  it('has many presets in named groups, all different', () => {
    expect(POLYGON_PRESETS.length).toBeGreaterThanOrEqual(40);
    expect(PRESET_GROUPS.length).toBe(8);
    expect(new Set(POLYGON_PRESETS.map((p) => p.id)).size).toBe(POLYGON_PRESETS.length);
    const drawings = POLYGON_PRESETS.map((p) => polygonSvg(drawPolygons(presetFor(p, 640, 360), 640, 360), presetFor(p, 640, 360)));
    expect(new Set(drawings).size).toBe(POLYGON_PRESETS.length);
  });

  it('keeps presets within what the settings allow', () => {
    for (const p of POLYGON_PRESETS) {
      const o = presetFor(p, 1920, 1080);
      expect(readPolygons({ options: o }).options, p.id).toEqual(o);
      for (const z of FRAME_SIZES) expect(drawPolygons(presetFor(p, z.w, z.h), z.w, z.h).shapes.length, `${p.id} ${z.id}`).toBeLessThan(3000);
    }
  });

  it('mends saved settings', () => {
    expect(readPolygons(null)).toEqual({ options: DEFAULT_POLYGONS, preset: '', width: 1920, height: 1080, place: 'vectors' });
    const odd = readPolygons({ options: { shape: 'x', cell: -4, colors: ['#fff'], seed: 'a', base: 'red' }, width: 1e9, place: 'pdf' });
    expect(odd).toMatchObject({ width: 8000, place: 'vectors', options: { shape: 'triangles', cell: 12, colors: DEFAULT_POLYGONS.colors, base: DEFAULT_POLYGONS.base } });
    expect(readPolygons({ options: { colors: ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777'] } }).options.colors).toHaveLength(6);
  });
});
