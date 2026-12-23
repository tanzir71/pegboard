import { describe, expect, it } from 'vitest';
import { EXAMPLE, boxPreview, layerPreview, plainBox, slabPreview, slabShapes } from './isoPreview';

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

describe('the preview of real layers', () => {
  const card = { w: 200, h: 100, uri: 'data:image/png;base64,AA==', fill: '#FF0000' };
  it('lays the picture on the plane and paints the sides as the tool will', () => {
    const svg = layerPreview(card, 'top', 30, true, 24, null, 312, 176);
    expect(svg.match(/<image /g)).toHaveLength(1);
    expect((svg.match(/fill="#[0-9A-Fa-f]{6}"/g) || []).map((s) => s.toUpperCase())).toEqual(['FILL="#D10000"', 'FILL="#A30000"']);
    expect(svg).toContain('matrix(0.86603 0.5 -0.86603 0.5 0 0)');
    expect(layerPreview(card, 'top', 30, false, 24, null, 312, 176)).not.toContain('<rect');
  });
  it('turns the picture of a turned layer back', () => {
    // A quarter turn: the picture is 100 wide and 200 tall.
    const svg = layerPreview({ ...card, lean: [[0, 1], [-1, 0]] }, 'top', 30, false, 24, null, 312, 176);
    expect(svg).toContain('<g transform="matrix(0 1 -1 0 0 0)"><image x="0" y="-200" width="100" height="200"');
  });
  it('draws round sides as the tool does', () => {
    const svg = layerPreview({ ...card, round: [[20, 20], [20, 20], [20, 20], [20, 20]] }, 'left', 30, true, 24, null, 312, 176);
    expect(svg.match(/<path d="M[^"]*C[^"]*Z" fill="#/g)).toHaveLength(2);
    expect(svg).not.toContain('<rect');
  });
  it('shades the two sides of a box when asked', () => {
    const box = { w: 100, d: 100, h: 100 };
    expect(boxPreview([card, card, card], box, 30, true, 312, 176).match(/fill-opacity/g)).toHaveLength(2);
    expect(boxPreview([card, card, card], box, 30, false, 312, 176)).not.toContain('fill-opacity');
    // Round corners are filled in on a box.
    const round = [[20, 20], [20, 20], [20, 20], [20, 20]] as const;
    expect(boxPreview([{ ...card, round }, card, card], box, 30, false, 312, 176).match(/<rect /g)).toHaveLength(1);
    expect(plainBox(30, 312, 176).match(/<polygon/g)).toHaveLength(3);
  });
});
