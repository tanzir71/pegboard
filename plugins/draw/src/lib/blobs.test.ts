import { describe, expect, it } from 'vitest';
import {
  blobPath,
  blobPolar,
  blobSpline,
  gradientLine,
  mixColours,
  peakKnots,
  peakPaths,
  pictureSvg,
  rampLayers,
  ringPaths,
  scatterPaths,
  shapeSvg,
  waveKnots,
  wavePaths,
  type BlobOptions,
  type ScatterOptions,
  type WaveOptions,
} from './blobs';
import { splineBounds } from './geometry';

const BLOB: BlobOptions = { seed: 7, complexity: 6, contrast: 0.5, size: 200 };
const WAVE: WaveOptions = { seed: 7, width: 800, height: 200, layers: 3, amplitude: 30, frequency: 3 };

/** The numbers of a path, in order. */
const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) || []).map(Number);

describe('blobPolar', () => {
  it('repeats for a seed and changes with it', () => {
    expect(blobPolar(7, 6, 0.5)).toEqual(blobPolar(7, 6, 0.5));
    expect(blobPolar(7, 6, 0.5)).not.toEqual(blobPolar(8, 6, 0.5));
  });

  it('makes one point per step of complexity, within limits', () => {
    expect(blobPolar(1, 6, 0.5)).toHaveLength(6);
    expect(blobPolar(1, 1, 0.5)).toHaveLength(3);
    expect(blobPolar(1, 99, 0.5)).toHaveLength(14);
  });

  it('is a plain circle at zero contrast', () => {
    const polar = blobPolar(3, 8, 0);
    polar.forEach((p, i) => {
      expect(p.radius).toBe(1);
      expect(p.angle).toBeCloseTo((i / 8) * Math.PI * 2, 10);
    });
  });

  it('pulls radii in by at most 70 percent at full contrast, with angles in order', () => {
    const polar = blobPolar(11, 12, 1);
    for (let i = 0; i < polar.length; i++) {
      expect(polar[i].radius).toBeGreaterThan(0.3 - 1e-9);
      expect(polar[i].radius).toBeLessThanOrEqual(1);
      if (i > 0) expect(polar[i].angle).toBeGreaterThan(polar[i - 1].angle);
    }
  });
});

describe('blobPath', () => {
  it('is a closed path of cubic curves, one per point', () => {
    const d = blobPath(BLOB);
    expect(d.startsWith('M ')).toBe(true);
    expect(d.endsWith(' Z')).toBe(true);
    expect(d.split('C').length - 1).toBe(6);
    expect(/^[MCZ0-9 .\-]+$/.test(d)).toBe(true);
  });

  it('fits the size box exactly on its longer side', () => {
    for (const seed of [1, 7, 42, 999]) {
      for (const size of [64, 200, 512]) {
        const box = splineBounds(blobSpline({ ...BLOB, seed, size }), 48);
        expect(Math.max(box.w, box.h)).toBeCloseTo(size, 0);
        expect(box.x).toBeGreaterThan(-0.5);
        expect(box.y).toBeGreaterThan(-0.5);
        expect(box.x + box.w).toBeLessThan(size + 0.5);
        expect(box.y + box.h).toBeLessThan(size + 0.5);
      }
    }
  });

  it('gives the same path for the same seed and a new one after a shuffle', () => {
    expect(blobPath(BLOB)).toBe(blobPath({ ...BLOB }));
    expect(blobPath(BLOB)).not.toBe(blobPath({ ...BLOB, seed: 8 }));
  });

  it('is round at zero contrast', () => {
    const box = splineBounds(blobSpline({ ...BLOB, contrast: 0, complexity: 8 }), 48);
    expect(box.w).toBeCloseTo(200, 0);
    expect(box.h).toBeCloseTo(200, 0);
  });
});

describe('wavePaths', () => {
  it('makes one wave per layer with stepped opacity, back to front', () => {
    const waves = wavePaths(WAVE);
    expect(waves).toHaveLength(3);
    expect(waves.map((w) => w.opacity)).toEqual([1 / 3, 2 / 3, 1]);
    expect(wavePaths({ ...WAVE, layers: 9 })).toHaveLength(5);
    expect(wavePaths({ ...WAVE, layers: 0 })).toHaveLength(1);
  });

  it('starts at the left edge and closes down to the baseline', () => {
    for (const wave of wavePaths(WAVE)) {
      expect(wave.d.startsWith('M 0 ')).toBe(true);
      expect(wave.d.endsWith(' L 800 200 L 0 200 Z')).toBe(true);
      // Two knots per crest, so twice the frequency in curves.
      expect(wave.d.split('C').length - 1).toBe(6);
    }
  });

  it('keeps every knot inside the box and reaches both edges', () => {
    for (let layer = 0; layer < 3; layer++) {
      const knots = waveKnots(WAVE, layer);
      expect(knots).toHaveLength(7);
      expect(knots[0].x).toBe(0);
      expect(knots[6].x).toBe(800);
      for (let i = 0; i < knots.length; i++) {
        expect(knots[i].y).toBeGreaterThan(0);
        expect(knots[i].y).toBeLessThan(200);
        if (i > 0) expect(knots[i].x).toBeGreaterThan(knots[i - 1].x);
      }
    }
  });

  it('alternates crests and troughs around a level that sinks with each layer', () => {
    const level = (layer: number) => 30 + (layer * (200 - 60)) / 3;
    for (let layer = 0; layer < 3; layer++) {
      const knots = waveKnots(WAVE, layer);
      for (let i = 1; i < knots.length; i++) {
        expect(Math.sign(knots[i].y - level(layer))).toBe(-Math.sign(knots[i - 1].y - level(layer)));
        expect(Math.abs(knots[i].y - level(layer))).toBeLessThanOrEqual(30 * 0.85 + 1e-9);
      }
    }
  });

  it('repeats for a seed and changes with it', () => {
    expect(wavePaths(WAVE)).toEqual(wavePaths({ ...WAVE }));
    expect(wavePaths(WAVE)[0].d).not.toBe(wavePaths({ ...WAVE, seed: 8 })[0].d);
  });

  it('limits the amplitude to half the height', () => {
    const waves = wavePaths({ ...WAVE, amplitude: 500, layers: 1 });
    const ys = numbers(waves[0].d).filter((_, i) => i % 2 === 1);
    for (const y of ys) {
      expect(y).toBeGreaterThanOrEqual(-20);
      expect(y).toBeLessThanOrEqual(220);
    }
  });
});

describe('ringPaths', () => {
  it('makes concentric rings with stepped opacity', () => {
    const rings = ringPaths({ ...BLOB, rings: 4 });
    expect(rings).toHaveLength(4);
    expect(rings.map((r) => r.opacity)).toEqual([0.25, 0.5, 0.75, 1]);
    expect(rings[0].d).toBe(blobPath(BLOB));
    expect(ringPaths({ ...BLOB, rings: 99 })).toHaveLength(8);
    expect(ringPaths({ ...BLOB, rings: 0 })).toHaveLength(2);
  });

  it('nests each ring inside the one before', () => {
    const box = (d: string) => {
      const n = numbers(d);
      const xs = n.filter((_, i) => i % 2 === 0);
      const ys = n.filter((_, i) => i % 2 === 1);
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    };
    for (const seed of [1, 7, 42]) {
      const rings = ringPaths({ ...BLOB, seed, contrast: 1, rings: 8 }).map((r) => box(r.d));
      for (let k = 1; k < rings.length; k++) {
        expect(rings[k].x1 - rings[k].x0).toBeLessThan(rings[k - 1].x1 - rings[k - 1].x0);
        expect(rings[k].y1 - rings[k].y0).toBeLessThan(rings[k - 1].y1 - rings[k - 1].y0);
      }
    }
  });
});

describe('shapeSvg', () => {
  it('writes one filled path per layer', () => {
    const svg = shapeSvg(800, 200, wavePaths(WAVE), { fill: '#6A4366' });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="200" viewBox="0 0 800 200">')).toBe(true);
    expect(svg.split('<path').length - 1).toBe(3);
    expect(svg.includes('fill-opacity="0.33"')).toBe(true);
    expect(svg.includes('fill-opacity="0.67"')).toBe(true);
    // The front wave is solid, so it carries no opacity at all.
    expect(svg.split('fill-opacity').length - 1).toBe(2);
  });

  it('writes outlines when asked', () => {
    const svg = shapeSvg(200, 200, ringPaths({ ...BLOB, rings: 3 }), { fill: '#6A4366', outline: true, strokeWidth: 3 });
    expect(svg.split('fill="none" stroke="#6A4366" stroke-width="3"').length - 1).toBe(3);
    expect(svg.includes('fill-opacity')).toBe(false);
  });
});

describe('the edge of a section', () => {
  it('turns waves over for the top without changing their outline', () => {
    const below = wavePaths(WAVE);
    const above = wavePaths({ ...WAVE, edge: 'top' });
    above.forEach((wave, k) => {
      expect(wave.d.endsWith(' L 800 0 L 0 0 Z')).toBe(true);
      const a = numbers(below[k].d);
      const b = numbers(wave.d);
      expect(b).toHaveLength(a.length);
      // Every x is the same and every y is measured from the other edge.
      a.forEach((v, i) => expect(b[i]).toBeCloseTo(i % 2 === 0 ? v : 200 - v, 1));
      expect(wave.opacity).toBe(below[k].opacity);
    });
  });
});

describe('peakPaths', () => {
  it('draws straight sides only, closed to the edge', () => {
    for (const layer of peakPaths(WAVE)) {
      expect(/^M 0 [\d.]+( L [\d.]+ [\d.]+)+ L 800 200 L 0 200 Z$/.test(layer.d)).toBe(true);
    }
    expect(peakPaths({ ...WAVE, edge: 'top' })[0].d.endsWith(' L 800 0 L 0 0 Z')).toBe(true);
    expect(peakPaths({ ...WAVE, layers: 9 })).toHaveLength(5);
  });

  it('runs from left to right inside the box, for any seed', () => {
    for (const seed of [1, 7, 42, 999]) {
      for (let layer = 0; layer < 3; layer++) {
        const knots = peakKnots({ ...WAVE, seed, frequency: 10 }, layer);
        expect([knots[0].x, knots[knots.length - 1].x]).toEqual([0, 800]);
        for (let i = 0; i < knots.length; i++) {
          expect(knots[i].y).toBeGreaterThanOrEqual(0);
          expect(knots[i].y).toBeLessThanOrEqual(200);
          if (i > 0) expect(knots[i].x).toBeGreaterThan(knots[i - 1].x);
        }
      }
    }
  });
});

describe('scatterPaths', () => {
  const scene: ScatterOptions = { seed: 7, width: 1200, height: 600, count: 9, largest: 0.4, complexity: 6, contrast: 0.5 };
  const sizes = (o: ScatterOptions) =>
    scatterPaths(o).map((l) => {
      const n = numbers(l.d);
      const xs = n.filter((_, i) => i % 2 === 0);
      const ys = n.filter((_, i) => i % 2 === 1);
      return { size: Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 };
    });

  it('starts with the largest blob and spreads them over the whole box', () => {
    const blobs = sizes(scene);
    expect(blobs).toHaveLength(9);
    expect(blobs[0].size).toBeLessThan(0.4 * 600 * 1.15);
    expect(blobs[0].size).toBeGreaterThan(blobs[8].size * 2);
    for (const b of blobs) {
      expect(b.x).toBeGreaterThan(-60);
      expect(b.x).toBeLessThan(1260);
    }
    // Blobs in all four quarters, whatever the seed.
    for (const seed of [1, 2, 3, 4, 5]) expect(new Set(sizes({ ...scene, seed, count: 14 }).map((b) => `${b.x > 600} ${b.y > 300}`)).size).toBe(4);
  });

  it('keeps to its limits and repeats for a seed', () => {
    expect(scatterPaths({ ...scene, count: 1 })).toHaveLength(2);
    expect(scatterPaths({ ...scene, count: 99 })).toHaveLength(24);
    expect(scatterPaths(scene)).toEqual(scatterPaths({ ...scene }));
  });
});

describe('colours', () => {
  it('steps from the back colour to the front one in solid layers', () => {
    const layers = rampLayers(wavePaths(WAVE), '#000000', '#FF8000');
    expect(layers.map((l) => l.fill!.toUpperCase())).toEqual(['#FF8000', '#804000', '#000000']);
    expect(layers.every((l) => l.opacity === 1)).toBe(true);
    expect(rampLayers(wavePaths({ ...WAVE, layers: 1 }), '#112233', '#FFFFFF')[0].fill).toBe('#112233');
    expect(mixColours('#102030', 'nonsense', 0.5)).toBe('#102030');
  });

  it('spans a gradient over the whole box at any angle', () => {
    expect(gradientLine(400, 200, 0)).toEqual({ x1: 0, y1: 100, x2: 400, y2: 100 });
    const down = gradientLine(400, 200, 90);
    expect([down.x1, down.x2, down.y2 - down.y1].map(Math.round)).toEqual([200, 200, 200]);
    const corner = gradientLine(200, 200, 45);
    expect(corner.x1).toBeCloseTo(0, 6);
    expect(corner.y2).toBeCloseTo(200, 6);
  });

  it('writes the gradient and the background only when they are asked for', () => {
    const svg = shapeSvg(200, 200, [{ d: blobPath(BLOB), opacity: 1 }], { fill: '#6A4366', gradientTo: '#E3A857', angle: 0, background: '#FFFFFF' });
    const id = /<linearGradient id="(\w+)"/.exec(svg)![1];
    expect(svg).toContain(`fill="url(#${id})"`);
    expect(svg).toContain('<rect width="200" height="200" fill="#FFFFFF"/>');
    // An outline is one colour.
    expect(shapeSvg(200, 200, [{ d: blobPath(BLOB), opacity: 1 }], { fill: '#6A4366', gradientTo: '#E3A857', outline: true })).not.toContain('Gradient');
  });

  it('covers the bounds of the blob with a picture, not the square around it', () => {
    const spline = blobSpline(BLOB);
    const box = splineBounds(spline, 48);
    const [, x, y, w, h] = /<image x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/.exec(pictureSvg(200, spline, 'blob:x'))!.map(Number);
    expect(x).toBeCloseTo(box.x, 1);
    expect(y).toBeCloseTo(box.y, 1);
    expect(w).toBeCloseTo(box.w, 1);
    expect(h).toBeCloseTo(box.h, 1);
  });
});
