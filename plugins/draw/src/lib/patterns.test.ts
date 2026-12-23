import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PATTERN,
  MAX_MARKS,
  PATTERNS,
  baseMarks,
  buildTile,
  clipLine,
  fillMarks,
  fillSvg,
  markBounds,
  markSvg,
  previewSvg,
  rotateMark,
  snapQuarter,
  tidyPattern,
  tileSize,
  tileSvg,
  translateMark,
  wrapMarks,
  type Mark,
  type PatternOptions,
} from './patterns';

const opts = (o: Partial<PatternOptions>): PatternOptions => ({ ...DEFAULT_PATTERN, ...o });

/** Whether a mark paints the point. Strokes are tested by distance to their segments. */
function covers(m: Mark, x: number, y: number): boolean {
  if (m.t === 'circle') return (x - m.cx) * (x - m.cx) + (y - m.cy) * (y - m.cy) <= m.r * m.r;
  const n = m.pts.length / 2;
  if (m.t === 'poly') {
    let inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = m.pts[i * 2];
      const yi = m.pts[i * 2 + 1];
      const xj = m.pts[j * 2];
      const yj = m.pts[j * 2 + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const last = m.closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const ax = m.pts[i * 2];
    const ay = m.pts[i * 2 + 1];
    const bx = m.pts[((i + 1) % n) * 2];
    const by = m.pts[((i + 1) % n) * 2 + 1];
    const len2 = (bx - ax) * (bx - ax) + (by - ay) * (by - ay);
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2));
    const dx = x - (ax + t * (bx - ax));
    const dy = y - (ay + t * (by - ay));
    if (dx * dx + dy * dy <= (m.sw / 2) * (m.sw / 2)) return true;
  }
  return false;
}

describe('pattern list', () => {
  it('offers the ten patterns', () => {
    expect(PATTERNS.map((p) => p.kind)).toEqual(['dots', 'grid', 'lines', 'diagonal', 'crosses', 'zigzag', 'checker', 'triangles', 'hexagons', 'plus']);
  });

  it('keeps sizes inside one tile', () => {
    const o = tidyPattern(opts({ tile: 20, mark: 99, stroke: 99 }));
    expect(o.mark).toBe(20);
    expect(o.stroke).toBe(10);
    expect(tidyPattern(opts({ tile: 0 })).tile).toBe(2);
    expect(tidyPattern(opts({ tile: NaN })).tile).toBe(DEFAULT_PATTERN.tile);
  });

  it('repeats hexagons on a taller tile', () => {
    expect(tileSize(opts({ kind: 'dots', tile: 24 }))).toEqual({ w: 24, h: 24 });
    const hex = tileSize(opts({ kind: 'hexagons', tile: 24 }));
    expect(hex.w).toBe(24);
    expect(hex.h).toBeCloseTo(24 * Math.sqrt(3), 10);
  });
});

describe('baseMarks', () => {
  it('centres one dot in the tile', () => {
    expect(baseMarks(opts({ kind: 'dots', tile: 24, mark: 6 }))).toEqual([{ t: 'circle', cx: 12, cy: 12, r: 3 }]);
  });

  it('draws grid lines along the top and left edges', () => {
    expect(baseMarks(opts({ kind: 'grid', tile: 20, stroke: 2 }))).toEqual([
      { t: 'line', pts: [0, 0, 20, 0], sw: 2, closed: false },
      { t: 'line', pts: [0, 0, 0, 20], sw: 2, closed: false },
    ]);
  });

  it('draws two checker squares on the diagonal', () => {
    expect(baseMarks(opts({ kind: 'checker', tile: 20 }))).toEqual([
      { t: 'poly', pts: [0, 0, 10, 0, 10, 10, 0, 10] },
      { t: 'poly', pts: [10, 10, 20, 10, 20, 20, 10, 20] },
    ]);
  });

  it('draws a plus as one twelve-corner polygon and a cross as the same shape turned', () => {
    const plus = baseMarks(opts({ kind: 'plus', tile: 20, mark: 10, stroke: 2 }))[0];
    expect(plus).toEqual({ t: 'poly', pts: [9, 5, 11, 5, 11, 9, 15, 9, 15, 11, 11, 11, 11, 15, 9, 15, 9, 11, 5, 11, 5, 9, 9, 9] });
    const cross = baseMarks(opts({ kind: 'crosses', tile: 20, mark: 10, stroke: 2 }))[0];
    expect(cross.t).toBe('poly');
    const b = markBounds(cross);
    // The arms now reach the corners of a square 10·cos45 + 2·cos45 wide.
    expect(b.x1 - b.x0).toBeCloseTo(6 * Math.SQRT2, 6);
    expect((b.x0 + b.x1) / 2).toBeCloseTo(10, 6);
  });

  it('draws an upright equilateral triangle about the middle', () => {
    const m = baseMarks(opts({ kind: 'triangles', tile: 30, mark: 12 }))[0];
    expect(m.t).toBe('poly');
    if (m.t !== 'poly') return;
    const side = (i: number, j: number) => Math.hypot(m.pts[i * 2] - m.pts[j * 2], m.pts[i * 2 + 1] - m.pts[j * 2 + 1]);
    expect(side(0, 1)).toBeCloseTo(12, 6);
    expect(side(1, 2)).toBeCloseTo(12, 6);
    expect(side(2, 0)).toBeCloseTo(12, 6);
    expect((m.pts[1] + m.pts[3] + m.pts[5]) / 3).toBeCloseTo(15, 6);
  });

  it('draws two hexagons per tile, as wide as the tile', () => {
    const marks = baseMarks(opts({ kind: 'hexagons', tile: 24, stroke: 1 }));
    expect(marks).toHaveLength(2);
    const first = marks[0];
    expect(first.t === 'line' && first.closed).toBe(true);
    if (first.t !== 'line') return;
    expect(first.pts).toHaveLength(12);
    const xs = first.pts.filter((_, i) => i % 2 === 0);
    expect(Math.min(...xs)).toBeCloseTo(0, 6);
    expect(Math.max(...xs)).toBeCloseTo(24, 6);
  });

  it('draws one zigzag period plus half a period of overlap on each side', () => {
    const m = baseMarks(opts({ kind: 'zigzag', tile: 20, mark: 8, stroke: 2 }))[0];
    expect(m).toEqual({ t: 'line', pts: [-10, 6, 0, 14, 10, 6, 20, 14, 30, 6], sw: 2, closed: false });
  });
});

describe('markBounds', () => {
  it('boxes circles, polygons and strokes', () => {
    expect(markBounds({ t: 'circle', cx: 5, cy: 6, r: 2 })).toEqual({ x0: 3, y0: 4, x1: 7, y1: 8 });
    expect(markBounds({ t: 'poly', pts: [0, 0, 4, 0, 4, 3] })).toEqual({ x0: 0, y0: 0, x1: 4, y1: 3 });
    // A flat segment only spreads sideways.
    expect(markBounds({ t: 'line', pts: [0, 5, 10, 5], sw: 2, closed: false })).toEqual({ x0: 0, y0: 4, x1: 10, y1: 6 });
    expect(markBounds({ t: 'line', pts: [0, 0, 5, 5, 10, 0], sw: 2, closed: false })).toEqual({ x0: -2, y0: -2, x1: 12, y1: 7 });
  });

  it('moves and turns marks', () => {
    expect(translateMark({ t: 'circle', cx: 1, cy: 2, r: 3 }, 10, 20)).toEqual({ t: 'circle', cx: 11, cy: 22, r: 3 });
    const turned = rotateMark({ t: 'poly', pts: [10, 0, 20, 0] }, 90, 0, 0);
    expect(turned.t).toBe('poly');
    if (turned.t !== 'poly') return;
    // Clockwise on screen: a point to the right ends up below.
    expect(turned.pts[0]).toBeCloseTo(0, 10);
    expect(turned.pts[1]).toBeCloseTo(10, 10);
    expect(turned.pts[3]).toBeCloseTo(20, 10);
  });
});

describe('wrapMarks', () => {
  it('leaves a mark inside the tile alone', () => {
    const dot: Mark = { t: 'circle', cx: 5, cy: 5, r: 2 };
    expect(wrapMarks([dot], 10, 10)).toEqual([dot]);
  });

  it('copies a mark crossing the left edge to the right edge', () => {
    const out = wrapMarks([{ t: 'circle', cx: 0, cy: 5, r: 2 }], 10, 10);
    expect(out).toEqual([
      { t: 'circle', cx: 0, cy: 5, r: 2 },
      { t: 'circle', cx: 10, cy: 5, r: 2 },
    ]);
  });

  it('copies a mark crossing the right edge to the left edge', () => {
    const out = wrapMarks([{ t: 'circle', cx: 9, cy: 5, r: 2 }], 10, 10);
    expect(out).toContainEqual({ t: 'circle', cx: -1, cy: 5, r: 2 });
    expect(out).toHaveLength(2);
  });

  it('copies a mark crossing the bottom edge to the top edge, and the other way', () => {
    expect(wrapMarks([{ t: 'circle', cx: 5, cy: 9, r: 2 }], 10, 10)).toContainEqual({ t: 'circle', cx: 5, cy: -1, r: 2 });
    expect(wrapMarks([{ t: 'circle', cx: 5, cy: 1, r: 2 }], 10, 10)).toContainEqual({ t: 'circle', cx: 5, cy: 11, r: 2 });
  });

  it('copies a mark on a corner to all four corners', () => {
    const out = wrapMarks([{ t: 'circle', cx: 0, cy: 0, r: 2 }], 10, 10);
    const centres = out.map((m) => (m.t === 'circle' ? `${m.cx},${m.cy}` : '')).sort();
    expect(centres).toEqual(['0,0', '0,10', '10,0', '10,10']);
  });

  it('wraps the grid lines on the top and left edges to the bottom and right', () => {
    const tile = buildTile(opts({ kind: 'grid', tile: 20, stroke: 2 }));
    expect(tile.marks).toEqual([
      { t: 'line', pts: [0, 0, 20, 0], sw: 2, closed: false },
      { t: 'line', pts: [0, 20, 20, 20], sw: 2, closed: false },
      { t: 'line', pts: [0, 0, 0, 20], sw: 2, closed: false },
      { t: 'line', pts: [20, 0, 20, 20], sw: 2, closed: false },
    ]);
  });

  it('does not copy marks that only touch an edge', () => {
    expect(buildTile(opts({ kind: 'checker', tile: 20 })).marks).toHaveLength(2);
  });

  it('makes every pattern seamless: the tile paints what the endless pattern paints', () => {
    for (const info of PATTERNS) {
      for (const size of [{ tile: 24, mark: 10, stroke: 3 }, { tile: 17, mark: 15, stroke: 6 }]) {
        const o = opts({ kind: info.kind, ...size });
        const tile = buildTile(o);
        const base = baseMarks(o);
        const lattice: Mark[] = [];
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const m of base) lattice.push(translateMark(m, i * tile.w, j * tile.h));
        let painted = 0;
        const n = 29;
        for (let a = 0; a < n; a++) {
          for (let b = 0; b < n; b++) {
            const x = ((a + 0.37) / n) * tile.w;
            const y = ((b + 0.61) / n) * tile.h;
            const inTile = tile.marks.some((m) => covers(m, x, y));
            const inPattern = lattice.some((m) => covers(m, x, y));
            if (inTile !== inPattern) throw new Error(`${info.kind} tile differs from the pattern at ${x.toFixed(2)}, ${y.toFixed(2)}`);
            if (inTile) painted++;
          }
        }
        // And it is a real pattern: some of the tile is painted, some is not.
        expect(painted).toBeGreaterThan(0);
        expect(painted).toBeLessThan(n * n);
      }
    }
  });

  it('gives every mark that crosses an edge a copy one tile away on the opposite edge', () => {
    const key = (m: Mark) => JSON.stringify(m, (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 + 0 : v));
    let crossing = 0;
    for (const info of PATTERNS) {
      for (const turns of [0, 1]) {
        const tile = buildTile(opts({ kind: info.kind, tile: 24, mark: 20, stroke: 4 }), turns);
        const keys = new Set(tile.marks.map(key));
        for (const m of tile.marks) {
          const b = markBounds(m);
          if (b.x0 < -0.001) {
            crossing++;
            expect(keys.has(key(translateMark(m, tile.w, 0)))).toBe(true);
          }
          if (b.x1 > tile.w + 0.001) {
            crossing++;
            expect(keys.has(key(translateMark(m, -tile.w, 0)))).toBe(true);
          }
          if (b.y0 < -0.001) {
            crossing++;
            expect(keys.has(key(translateMark(m, 0, tile.h)))).toBe(true);
          }
          if (b.y1 > tile.h + 0.001) {
            crossing++;
            expect(keys.has(key(translateMark(m, 0, -tile.h)))).toBe(true);
          }
        }
      }
    }
    // Grid, zigzag, hexagons and the oversized marks all cross.
    expect(crossing).toBeGreaterThan(20);
  });
});

describe('tiles', () => {
  it('rounds rotation to quarter turns for image tiles', () => {
    expect(snapQuarter(0)).toBe(0);
    expect(snapQuarter(44)).toBe(0);
    expect(snapQuarter(46)).toBe(1);
    expect(snapQuarter(180)).toBe(2);
    expect(snapQuarter(-90)).toBe(3);
    expect(snapQuarter(360)).toBe(0);
  });

  it('swaps width and height when a tall tile takes a quarter turn', () => {
    const o = opts({ kind: 'hexagons', tile: 24 });
    const upright = buildTile(o);
    const turned = buildTile(o, 1);
    expect(turned.w).toBeCloseTo(upright.h, 10);
    expect(turned.h).toBeCloseTo(upright.w, 10);
    expect(turned.marks).toHaveLength(upright.marks.length);
    const back = buildTile(o, 4);
    expect(back.w).toBe(upright.w);
  });

  it('turns horizontal lines into vertical ones with a quarter turn', () => {
    const tile = buildTile(opts({ kind: 'lines', tile: 20, stroke: 2 }), 1);
    expect(tile.marks).toEqual([{ t: 'line', pts: [10, 0, 10, 20], sw: 2, closed: false }]);
  });

  it('writes a tile as an SVG that clips to the tile', () => {
    const svg = tileSvg(opts({ kind: 'dots', tile: 24, mark: 6, fg: '#112233', bg: '#FFFFFF' }));
    expect(svg).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" fill="#FFFFFF"/><circle cx="12" cy="12" r="3" fill="#112233"/></svg>',
    );
    expect(tileSvg(opts({ kind: 'dots', bg: null })).includes('<rect')).toBe(false);
  });

  it('writes strokes and polygons', () => {
    expect(markSvg({ t: 'line', pts: [0, 0, 10, 0], sw: 2, closed: false }, '#000000')).toBe(
      '<path d="M 0 0 L 10 0" fill="none" stroke="#000000" stroke-width="2" stroke-linejoin="miter" stroke-miterlimit="10"/>',
    );
    expect(markSvg({ t: 'poly', pts: [0, 0, 10, 0, 10, 10] }, '#000000')).toBe('<path d="M 0 0 L 10 0 L 10 10 Z" fill="#000000"/>');
  });

  it('previews with an SVG pattern, turned about the middle', () => {
    const flat = previewSvg(opts({ kind: 'dots', tile: 24 }), 300, 150);
    expect(flat.includes('<pattern id="draw-pattern" width="24" height="24" patternUnits="userSpaceOnUse">')).toBe(true);
    expect(flat.includes('fill="url(#draw-pattern)"')).toBe(true);
    expect(previewSvg(opts({ kind: 'dots', rotation: 30 }), 300, 150).includes('patternTransform="rotate(30 150 75)"')).toBe(true);
  });
});

describe('clipLine', () => {
  const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
  it('trims a line to a box', () => {
    expect(clipLine([-5, 5, 15, 5], box)).toEqual([0, 5, 10, 5]);
    expect(clipLine([-5, -5, 15, 15], box)).toEqual([0, 0, 10, 10]);
    expect(clipLine([2, 2, 8, 8], box)).toEqual([2, 2, 8, 8]);
  });
  it('drops a line that misses the box', () => {
    expect(clipLine([-5, 20, 15, 20], box)).toBeNull();
    expect(clipLine([20, -5, 30, 5], box)).toBeNull();
  });
});

describe('fillMarks', () => {
  it('fills a frame with one dot per tile', () => {
    const fill = fillMarks(opts({ kind: 'dots', tile: 24, mark: 6 }), 240, 240);
    expect(fill.marks).toHaveLength(100);
    expect(fill.total).toBe(100);
    expect(fill.capped).toBe(false);
    expect(fill.marks[0]).toEqual({ t: 'circle', cx: 12, cy: 12, r: 3 });
    expect(fill.marks[99]).toEqual({ t: 'circle', cx: 228, cy: 228, r: 3 });
  });

  it('draws line patterns as long lines, one per row', () => {
    const fill = fillMarks(opts({ kind: 'lines', tile: 24, stroke: 2 }), 240, 240);
    expect(fill.marks).toHaveLength(10);
    expect(fill.marks[0]).toEqual({ t: 'line', pts: [0, 12, 240, 12], sw: 2, closed: false });
    const grid = fillMarks(opts({ kind: 'grid', tile: 24, stroke: 2 }), 240, 240);
    // Eleven lines each way, counting both edges.
    expect(grid.marks).toHaveLength(22);
  });

  it('caps the marks and says so', () => {
    const fill = fillMarks(opts({ kind: 'dots', tile: 4, mark: 2 }), 400, 400);
    expect(fill.marks).toHaveLength(MAX_MARKS);
    expect(fill.capped).toBe(true);
    expect(fill.total).toBe(10000);
    const custom = fillMarks(opts({ kind: 'dots', tile: 24 }), 240, 240, 30);
    expect(custom.marks).toHaveLength(30);
    expect(custom.total).toBe(100);
    expect(custom.capped).toBe(true);
  });

  it('estimates the total for a fill too large to count', () => {
    const fill = fillMarks(opts({ kind: 'dots', tile: 2, mark: 1 }), 4000, 4000);
    expect(fill.marks).toHaveLength(MAX_MARKS);
    expect(fill.capped).toBe(true);
    expect(fill.total).toBe(4000000);
  });

  it('turns the pattern about the middle and keeps only marks that touch the frame', () => {
    const fill = fillMarks(opts({ kind: 'dots', tile: 24, mark: 6, rotation: 45 }), 240, 240);
    expect(fill.marks.length).toBeGreaterThan(90);
    expect(fill.marks.length).toBeLessThan(120);
    for (const m of fill.marks) {
      const b = markBounds(m);
      expect(b.x1).toBeGreaterThan(0);
      expect(b.x0).toBeLessThan(240);
      expect(b.y1).toBeGreaterThan(0);
      expect(b.y0).toBeLessThan(240);
    }
    // A quarter turn of a square lattice in a square frame lands on the same dots.
    const quarter = fillMarks(opts({ kind: 'dots', tile: 24, mark: 6, rotation: 90 }), 240, 240);
    expect(quarter.marks).toHaveLength(100);
  });

  it('trims turned lines to the frame', () => {
    const fill = fillMarks(opts({ kind: 'lines', tile: 24, stroke: 2, rotation: 30 }), 240, 120);
    expect(fill.marks.length).toBeGreaterThan(5);
    for (const m of fill.marks) {
      if (m.t !== 'line') throw new Error('expected lines');
      for (let i = 0; i < m.pts.length; i += 2) {
        expect(m.pts[i]).toBeGreaterThanOrEqual(-2.001);
        expect(m.pts[i]).toBeLessThanOrEqual(242.001);
        expect(m.pts[i + 1]).toBeGreaterThanOrEqual(-2.001);
        expect(m.pts[i + 1]).toBeLessThanOrEqual(122.001);
      }
    }
  });

  it('covers the frame with every pattern', () => {
    for (const info of PATTERNS) {
      const fill = fillMarks(opts({ kind: info.kind, tile: 24, mark: 10, stroke: 2 }), 240, 240);
      expect(fill.marks.length).toBeGreaterThan(5);
      expect(fill.capped).toBe(false);
    }
  });

  it('writes the fill as SVG with one element per mark and no background', () => {
    const out = fillSvg(opts({ kind: 'dots', tile: 24, mark: 6 }), 240, 240);
    expect(out.count).toBe(100);
    expect(out.svg.split('<circle').length - 1).toBe(100);
    expect(out.svg.includes('<rect')).toBe(false);
    expect(out.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">')).toBe(true);
  });
});
