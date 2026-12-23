import { describe, expect, it } from 'vitest';
import { EXAMPLE, slabPreview, slabShapes } from './isoPreview';

describe('slabShapes', () => {
  it('draws the layer and its blocks, sheared onto the plane', () => {
    const shapes = slabShapes('top', 30, false, 24);
    expect(shapes).toHaveLength(5);
    const layer = shapes[0].pts;
    expect(layer[0]).toEqual({ x: 0, y: 0 });
    // The top edge runs down to the right at 30 degrees and keeps its length.
    expect(layer[1].x).toBeCloseTo(EXAMPLE.w * Math.cos(Math.PI / 6), 6);
    expect(layer[1].y).toBeCloseTo(EXAMPLE.w / 2, 6);
    expect(shapes.filter((s) => s.style.indexOf('filter') !== -1)).toHaveLength(0);
  });

  it('adds two darker side faces when extruded, before the layer so it sits on top', () => {
    const shapes = slabShapes('left', 30, true, 40);
    expect(shapes).toHaveLength(7);
    expect(shapes[0].style).toBe('fill:var(--bg-brand);filter:brightness(0.82)');
    expect(shapes[1].style).toBe('fill:var(--bg-brand);filter:brightness(0.64)');
    expect(shapes[2].style).toBe('fill:var(--bg-brand)');
  });
});

describe('slabPreview', () => {
  const points = (svg: string) => (svg.match(/points="[^"]+"/g) || []).join(' ').match(/-?[\d.]+/g)!.map(Number);

  it('keeps every corner inside the box, for every plane, angle and depth', () => {
    for (const plane of ['top', 'left', 'right'] as const) {
      for (const angle of [30, 26.565]) {
        for (const depth of [1, 24, 200, 2000]) {
          const n = points(slabPreview(plane, angle, true, depth, 312, 144));
          n.forEach((v, i) => {
            expect(v).toBeGreaterThanOrEqual(-0.01);
            expect(v).toBeLessThanOrEqual((i % 2 === 0 ? 312 : 144) + 0.01);
          });
        }
      }
    }
  });

  it('grows downward as the depth goes up', () => {
    const tall = (depth: number) => {
      const ys = points(slabPreview('top', 30, true, depth)).filter((_, i) => i % 2 === 1);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(tall(60)).toBeGreaterThan(tall(10));
  });

  it('uses only theme variables for colour', () => {
    const svg = slabPreview('right', 30, true, 24);
    expect(/#[0-9a-fA-F]{3,6}|rgb\(/.test(svg)).toBe(false);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="312" height="144" viewBox="0 0 312 144">')).toBe(true);
  });
});
