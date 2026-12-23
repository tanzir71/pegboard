import { describe, expect, it } from 'vitest';
import { paintAt } from '../testing/paintAt';
import { MAX_MARKS, PATTERNS, PATTERN_GROUPS, cellOf, cssBackground, defaultsFor, fillSvg, patternOf, readOptions, readSettings, thumbSvg, tileSvg, type MeasureKey, type PatternOptions } from './patterns';
import { cover, layers, tileOf, uprightBox } from './patterns/cover';
import { inset, markBounds, pen, scaled, shape, turned, disc, line, rect, type Mark } from './patterns/marks';
import { contours, field, patchesFor, relaxed, spreadPoints, voronoi } from './patterns/torus';
import { penroseRhombs } from './patterns/woven';
import { createRandom } from './random';

const areaOf = (pts: ReadonlyArray<number>): number => {
  let sum = 0;
  for (let i = 0; i < pts.length; i += 2) {
    const j = (i + 2) % pts.length;
    sum += pts[i] * pts[j + 1] - pts[j] * pts[i + 1];
  }
  return Math.abs(sum) / 2;
};

/** A pattern at its own settings, at both ends of its sliders, and from other seeds. */
function variants(id: string): PatternOptions[] {
  const def = patternOf(id);
  const base = defaultsFor(id);
  const ends = (which: 1 | 2): PatternOptions => {
    const out = { ...base };
    for (const key of Object.keys(def.uses) as MeasureKey[]) {
      const range = def.uses[key]!;
      // Halfway to the end, where the shapes still look like themselves but the numbers are not round.
      out[key] = range[0] + (range[which] - range[0]) * 0.37;
    }
    return out;
  };
  const out = [base, ends(1), { ...ends(2), zoom: 73 }];
  if (def.seeded) out.push({ ...base, seed: 2 }, { ...base, seed: 77 }, { ...base, seed: 4021 });
  return out;
}

describe('the library', () => {
  it('has at least 90 patterns with their own ids and names, in named groups', () => {
    expect(PATTERNS.length).toBeGreaterThanOrEqual(90);
    expect(new Set(PATTERNS.map((p) => p.id)).size).toBe(PATTERNS.length);
    expect(new Set(PATTERNS.map((p) => p.label)).size).toBe(PATTERNS.length);
    for (const group of PATTERN_GROUPS) expect(PATTERNS.filter((p) => p.group === group).length, group).toBeGreaterThanOrEqual(4);
    expect(PATTERNS.every((p) => PATTERN_GROUPS.includes(p.group))).toBe(true);
  });

  it('keeps the ids that were saved before', () => {
    for (const id of ['dots', 'grid', 'lines', 'diagonal', 'crosses', 'zigzag', 'checker', 'triangles', 'hexagons', 'plus']) expect(patternOf(id).id).toBe(id);
  });

  it('gives every pattern two to four colours and draws with each of them', () => {
    for (const p of PATTERNS) {
      expect(p.colors.length, p.id).toBeGreaterThanOrEqual(2);
      expect(p.colors.length, p.id).toBeLessThanOrEqual(4);
      const used = new Set<number | null>();
      for (const m of cellOf(defaultsFor(p.id)).marks) used.add(m.fill).add(m.stroke);
      for (let role = 1; role < 4; role++) expect(used.has(role), `${p.id} role ${role}`).toBe(role < p.colors.length);
    }
  });

  it('starts inside its own slider ranges', () => {
    for (const p of PATTERNS) {
      for (const [key, range] of Object.entries(p.uses)) {
        expect(range![0], `${p.id} ${key}`).toBeGreaterThanOrEqual(range![1]);
        expect(range![0], `${p.id} ${key}`).toBeLessThanOrEqual(range![2]);
      }
    }
  });

  it('makes only finite numbers, even at the ends of the sliders', () => {
    for (const p of PATTERNS) {
      for (const which of [1, 2] as const) {
        const o = defaultsFor(p.id);
        for (const key of Object.keys(p.uses) as MeasureKey[]) o[key] = p.uses[key]![which];
        const cell = cellOf(o);
        expect(cell.w > 0 && cell.h > 0, p.id).toBe(true);
        for (const m of cell.marks) {
          const b = markBounds(m);
          expect(Number.isFinite(b.x0 + b.y0 + b.x1 + b.y1), p.id).toBe(true);
        }
      }
    }
  });

  it('draws the same thing from the same seed and another from the next', () => {
    for (const p of PATTERNS.filter((k) => k.seeded)) {
      const o = defaultsFor(p.id);
      expect(tileSvg(o).svg, p.id).toBe(tileSvg({ ...o }).svg);
      expect(tileSvg({ ...o, seed: 2 }).svg, p.id).not.toBe(tileSvg(o).svg);
    }
  });
});

describe('tiles join', () => {
  const rand = createRandom(9);
  const nudges = [[0, 0], [0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]];

  for (const group of PATTERN_GROUPS) {
    it(`${group}: a tile laid next to itself is the endless pattern`, { timeout: 30000 }, () => {
      for (const p of PATTERNS.filter((k) => k.group === group)) {
        variants(p.id).forEach((o, v) => {
          for (const rotation of v === 0 ? [0, 45, 30] : [0]) {
            const cell = cellOf(o);
            const t = tileOf(cell, rotation);
            const tile = t.placed.map((k) => k.mark);
            const wide = cover(cell, t.w * 2, t.h * 2, t.angle, 0, 0).marks.map((k) => k.mark);
            for (let i = 0; i < 12; i++) {
              // Two thirds of the points sit right at the edges, where a missing piece would show.
              const x = i % 3 === 0 ? rand() * 0.4 : i % 3 === 1 ? t.w - rand() * 0.4 : rand() * t.w;
              const y = i % 6 < 3 ? rand() * t.h : i % 2 === 0 ? rand() * 0.4 : t.h - rand() * 0.4;
              for (const [dx, dy] of [[t.w, 0], [0, t.h], [t.w, t.h]]) {
                // A point on the very edge of a shape may round either way, so its neighbours get a say.
                const same = nudges.some(([nx, ny]) => paintAt(tile, x + nx, y + ny) === paintAt(wide, x + nx + dx, y + ny + dy));
                expect(same, `${p.id} variant ${v} at ${rotation} degrees, point ${x.toFixed(2)}, ${y.toFixed(2)} of ${t.w.toFixed(1)} x ${t.h.toFixed(1)}`).toBe(true);
              }
            }
          }
        });
      }
    });

    it(`${group}: opposite edges have the same colours`, { timeout: 30000 }, () => {
      for (const p of PATTERNS.filter((k) => k.group === group)) {
        for (const o of variants(p.id)) {
          const t = tileOf(cellOf(o), 0);
          const marks = t.placed.map((k) => k.mark);
          for (let i = 0; i < 20; i++) {
            const x = ((i + 0.37) / 20) * t.w;
            const y = ((i + 0.37) / 20) * t.h;
            // Where an edge of a shape runs along the seam, the two sides meet there and only touching counts.
            const level = nudges.some(([, ny]) => [-0.02, 0, 0.02].some((e) => paintAt(marks, e, y + ny) === paintAt(marks, t.w + e, y + ny)));
            const upright = nudges.some(([nx]) => [-0.02, 0, 0.02].some((e) => paintAt(marks, x + nx, e) === paintAt(marks, x + nx, t.h + e)));
            const seam = marks.some((m) => m.t === 'path' && m.xy.some((q, k) => (k % 2 === 0 ? Math.abs(q) < 1e-6 || Math.abs(q - t.w) < 1e-6 : Math.abs(q) < 1e-6 || Math.abs(q - t.h) < 1e-6)));
            if (!seam) expect(level && upright, `${p.id} at ${i}`).toBe(true);
          }
        }
      }
    });
  }

  it('puts a mark that crosses an edge on the other side too', () => {
    const cell = { w: 10, h: 10, marks: [disc(9, 5, 2, 1)] };
    const xs = tileOf(cell, 0).placed.map((p) => (p.mark as Mark & { t: 'circle' }).cx);
    expect(xs.sort((a, b) => a - b)).toEqual([-1, 9]);
  });

  it('reaches marks that are far outside their own cell', () => {
    const cell = { w: 10, h: 10, marks: [disc(35, -22, 2, 1)] };
    const [p] = tileOf(cell, 0).placed;
    expect(p.mark).toMatchObject({ cx: 5, cy: 8 });
  });
});

describe('upright tiles for turned patterns', () => {
  it('finds the tile of a square grid at 45 degrees', () => {
    const box = uprightBox(24, 24, 45, 60);
    expect(box.angle).toBe(45);
    expect(box.cells).toBe(2);
    expect(box.w).toBeCloseTo(24 * Math.SQRT2);
    expect(box.h).toBeCloseTo(24 * Math.SQRT2);
  });

  it('swaps the sides at 90 degrees', () => {
    expect(uprightBox(10, 30, 90, 60)).toMatchObject({ w: 30, h: 10, angle: 90, cells: 1 });
    expect(uprightBox(10, 30, 270, 60)).toMatchObject({ w: 30, h: 10, angle: 270 });
    expect(uprightBox(10, 30, 180, 60)).toMatchObject({ w: 10, h: 30, angle: 180 });
  });

  it('comes close to other angles and says which one it took', () => {
    const box = uprightBox(24, 24, 30, 60);
    expect(Math.abs(box.angle - 30)).toBeLessThan(4);
    expect(box.cells).toBeLessThanOrEqual(60);
  });

  it('stays at a quarter turn when no small tile exists', () => {
    expect(uprightBox(24, 24 * 1.2345, 20, 1)).toMatchObject({ angle: 0, cells: 1 });
  });
});

describe('filled areas', () => {
  it('covers the whole area at any angle', () => {
    // A cell that is all ink has to leave no background anywhere.
    const cell = { w: 7, h: 11, marks: [rect(0, 0, 7, 11, 1)] };
    for (const angle of [0, 17, 45, 200]) {
      const marks = cover(cell, 60, 40, angle, 30, 20).marks.map((k) => k.mark);
      for (let i = 0; i < 40; i++) expect(paintAt(marks, (i * 7.3) % 60, (i * 3.7) % 40)).toBe('1');
    }
  });

  it('draws a line across the area as one piece', () => {
    const area = cover(cellOf(defaultsFor('lines')), 320, 64, 0, 0, 0);
    expect(area.marks.length).toBe(4);
    const first = area.marks[0].mark as Mark & { t: 'path' };
    expect(first.ops).toBe('ML');
    expect(first.xy[0]).toBeLessThan(0);
    expect(first.xy[2]).toBeGreaterThan(320);
  });

  it('gathers marks that look alike into one layer', () => {
    expect(fillSvg(defaultsFor('dots'), 240, 240)).toMatchObject({ layers: 1, count: 100, total: 100, capped: false });
    const mixed = cover({ w: 10, h: 10, marks: [disc(2, 2, 1, 1), disc(5, 5, 1, 2), disc(8, 8, 1, 1)] }, 10, 10, 0, 0, 0).marks;
    expect(layers(mixed).length).toBe(3);
    const loose = cover({ w: 10, h: 10, loose: true, marks: [disc(2, 2, 1, 1), disc(5, 5, 1, 2), disc(8, 8, 1, 1)] }, 10, 10, 0, 0, 0).marks;
    expect(layers(loose).map((l) => l.length)).toEqual([2, 1]);
  });

  it('does not gather shapes that run opposite ways, because one would cut a hole into the other', () => {
    const one = shape(pen().poly([0, 0, 4, 0, 4, 4]).z(), 1);
    const other = shape(pen().poly([0, 0, 4, 4, 4, 0]).z(), 1);
    expect(layers(cover({ w: 10, h: 10, marks: [one, other] }, 10, 10, 0, 0, 0).marks).length).toBe(2);
  });

  it('paints rows that overlap from the top down', () => {
    const area = cover(cellOf(defaultsFor('seigaiha')), 100, 100, 0, 0, 0).marks.map((k) => (k.mark as Mark & { t: 'circle' }).cy);
    for (let i = 1; i < area.length; i++) expect(area[i]).toBeGreaterThanOrEqual(area[i - 1] - 1e-6);
  });

  it('stops at the cap and says how many shapes it would take', () => {
    const cut = fillSvg({ ...defaultsFor('dots'), tile: 4, mark: 2 }, 800, 800, 500);
    expect(cut.capped).toBe(true);
    expect(cut.count).toBe(500);
    expect(cut.total).toBeGreaterThan(30000);
    expect(cut.total).toBeLessThan(50000);
    expect(MAX_MARKS).toBeGreaterThan(2000);
  });
});

describe('saved settings', () => {
  it('reads the older shape with one colour and a background', () => {
    const o = readOptions({ kind: 'zigzag', tile: 32, mark: 10, stroke: 4, rotation: 15, fg: '#ff0000', bg: '#00ff00' });
    expect(o).toMatchObject({ kind: 'zigzag', tile: 32, mark: 10, stroke: 4, rotation: 15, gap: 0, zoom: 100, seed: 1, clear: false });
    expect(o.colors).toEqual(['#00FF00', '#FF0000']);
  });

  it('reads an older see-through background', () => {
    const o = readOptions({ kind: 'dots', tile: 24, mark: 6, stroke: 2, rotation: 0, fg: '#123456', bg: null });
    expect(o.clear).toBe(true);
    expect(o.colors).toEqual(['#FFFFFF', '#123456']);
  });

  it('keeps what it wrote itself', () => {
    const o = { ...defaultsFor('terrazzo'), seed: 88, zoom: 150, rotation: 90, colors: ['#111111', '#222222', '#333333', '#444444'] };
    expect(readOptions(JSON.parse(JSON.stringify(o)))).toEqual(o);
  });

  it('reads a whole saved panel from before', () => {
    const old = { options: { kind: 'grid', tile: 24, mark: 6, stroke: 2, rotation: 0, fg: '#12181F', bg: null }, lastBg: '#ffeecc', width: 640, height: 480, scale: 4 };
    expect(readSettings(old)).toMatchObject({ width: 640, height: 480, scale: 4, place: 'fill', options: { kind: 'grid', clear: true, colors: ['#FFEECC', '#12181F'] } });
    expect(readSettings({})).toEqual({ options: defaultsFor('dots'), width: 800, height: 600, scale: 2, place: 'fill' });
  });

  it('mends numbers that are missing, wrong or out of range', () => {
    expect(readOptions(undefined)).toEqual(defaultsFor('dots'));
    expect(readOptions({ kind: 'gone', tile: 9999, rotation: -90, colors: ['red', 5] })).toMatchObject({ kind: 'dots', tile: 128, rotation: 270, colors: ['#FFFFFF', '#12181F'] });
    expect(readOptions({ kind: 'dots', tile: NaN, mark: 'x' })).toMatchObject({ tile: 24, mark: 6 });
  });
});

describe('outputs', () => {
  it('writes a tile with its own size and background', () => {
    const t = tileSvg(defaultsFor('dots'));
    expect(t.svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" fill="#FFFFFF"\/>/);
    expect(t).toMatchObject({ w: 24, h: 24, angle: 0, marks: 1 });
  });

  it('names layers after their colour and keeps the background apart from them', () => {
    const fill = fillSvg(defaultsFor('dots-duo'), 80, 80);
    expect(fill.names).toEqual(['Colour 1', 'Colour 2']);
    expect(fill.ground).toBe('#FAF6EE');
    expect(fill.inks).not.toContain('<rect');
    expect((fill.inks.match(/<path/g) || []).length).toBe(2);
  });

  it('leaves the background out only where nothing is painted with it', () => {
    expect(tileSvg({ ...defaultsFor('dots'), clear: true })).toMatchObject({ ground: null });
    expect(tileSvg({ ...defaultsFor('dots'), clear: true }).svg).not.toContain('<rect');
    expect(tileSvg({ ...defaultsFor('seigaiha'), clear: true }).ground).toBe('#FAF6EE');
    expect(tileSvg({ ...defaultsFor('seigaiha'), clear: true }).svg).toContain('<rect');
  });

  it('writes a CSS background a browser can read', () => {
    const css = cssBackground(defaultsFor('polka'));
    expect(css).toContain('background-color: #B4452F;');
    expect(css).toContain('background-size: 40px 40px;');
    const uri = /url\("data:image\/svg\+xml,([^"]+)"\)/.exec(css)![1];
    expect(uri).not.toMatch(/[#<>]/);
    expect(decodeURIComponent(uri)).toMatch(/^<svg xmlns='http/);
  });

  it('draws every thumbnail small enough to show many at once', () => {
    for (const p of PATTERNS) expect(thumbSvg(p.id, 62, 48).length, p.id).toBeLessThan(160000);
  });
});

describe('shapes', () => {
  it('moves the sides of a polygon in', () => {
    expect(inset([0, 0, 10, 0, 10, 10, 0, 10], 2)).toEqual([2, 2, 8, 2, 8, 8, 2, 8]);
    expect(inset([0, 0, 0, 10, 10, 10, 10, 0], 2)).toEqual([2, 2, 2, 8, 8, 8, 8, 2]);
  });

  it('gives a point when nothing is left of a polygon', () => {
    expect(inset([0, 0, 10, 0, 10, 10, 0, 10], 6)).toEqual([5, 5, 5, 5, 5, 5]);
  });

  it('counts the stroke in the size of a mark', () => {
    expect(markBounds(disc(5, 5, 3, 1))).toEqual({ x0: 2, y0: 2, x1: 8, y1: 8 });
    expect(markBounds(line([0, 0, 10, 0], 4, 1))).toEqual({ x0: -2, y0: -2, x1: 12, y1: 2 });
  });

  it('turns clockwise and scales strokes with the shape', () => {
    const m = turned(line([1, 0, 2, 0], 1, 1), 90, 0, 0) as Mark & { t: 'path' };
    expect(m.xy.map((v) => Math.round(v * 1000) / 1000 + 0)).toEqual([0, 1, 0, 2]);
    expect(scaled(m, 3).sw).toBe(3);
  });

  it('draws arcs that stay on their circle', () => {
    const p = pen().arc(10, 10, 5, 30, 300);
    for (let i = 0; i < p.xy.length; i += 6) expect(Math.hypot(p.xy[i] - 10, p.xy[i + 1] - 10)).toBeCloseTo(5);
  });
});

describe('random things on a repeating cell', () => {
  it('splits the cell into areas that add up to it', () => {
    const cells = voronoi(relaxed(spreadPoints(20, 100, 60, createRandom(3)), 100, 60, 2), 100, 60);
    const sum = cells.reduce((t, c) => t + areaOf(c.reduce<number[]>((a, p) => a.concat(p.x, p.y), [])), 0);
    expect(sum).toBeCloseTo(6000, 4);
  });

  it('follows closed contours and ones that run around the cell', () => {
    const hill = contours((u, v) => Math.cos(2 * Math.PI * u) + Math.cos(2 * Math.PI * v), 1, 24);
    expect(hill.length).toBe(1);
    expect(hill[0].turn).toEqual([0, 0]);
    expect(hill[0].area).toBeGreaterThan(0);
    const bands = contours((u) => Math.cos(2 * Math.PI * u), 0, 24);
    expect(bands.length).toBe(2);
    expect(bands.map((b) => Math.abs(b.turn[1]))).toEqual([1, 1]);
  });

  it('repeats its height field', () => {
    const fn = field(createRandom(5), 3);
    expect(fn(0, 0.3)).toBeCloseTo(fn(1, 0.3));
    expect(fn(0.7, 0)).toBeCloseTo(fn(0.7, 1));
  });

  it('finds patches with closed edges for every seed', () => {
    for (let seed = 1; seed <= 30; seed++) expect(patchesFor(0.42, 3, 100, 100, createRandom(seed)).length, `seed ${seed}`).toBeGreaterThan(0);
  });

  it('fills its repeat with the two rhombs exactly, in nearly the golden ratio', () => {
    const { w, h, tiles } = penroseRhombs(3, 2);
    expect(tiles.reduce((t, k) => t + areaOf(k.pts), 0)).toBeCloseTo(w * h, 6);
    const thick = tiles.filter((k) => k.thick).length;
    expect(thick / (tiles.length - thick)).toBeGreaterThan(1.5);
    expect(thick / (tiles.length - thick)).toBeLessThan(1.75);
  });
});
