import { describe, expect, it } from 'vitest';
import { cubeFaces, cubePreview, fitRects, flowPreview, fluidSvg } from './previews';

describe('fluidSvg', () => {
  it('swaps the fixed size for full width and a set height, keeping the viewBox', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360"/></svg>';
    expect(fluidSvg(svg)).toBe('<svg width="100%" height="180" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360"/></svg>');
    expect(fluidSvg(svg, 120).startsWith('<svg width="100%" height="120" ')).toBe(true);
  });
  it('leaves anything that is not an SVG alone', () => {
    expect(fluidSvg('')).toBe('');
    expect(fluidSvg('<p width="1">x</p>')).toBe('<p width="1">x</p>');
  });
});

describe('fitRects', () => {
  it('scales and centres layers inside the box', () => {
    const out = fitRects([{ x: 1000, y: 500, w: 200, h: 100 }, { x: 1400, y: 500, w: 200, h: 100 }], 328, 160);
    // 600 wide content into 296 px: scale 0.4933, centred top to bottom.
    expect(out[0].x).toBeCloseTo(16, 6);
    expect(out[1].x + out[1].w).toBeCloseTo(312, 6);
    expect(out[0].w).toBeCloseTo(200 * (296 / 600), 6);
    expect(out[0].y + out[0].h / 2).toBeCloseTo(80, 6);
  });
  it('returns nothing for nothing', () => {
    expect(fitRects([], 328, 160)).toEqual([]);
  });
});

describe('flowPreview', () => {
  const rects = [
    { x: 0, y: 0, w: 100, h: 60 },
    { x: 300, y: 0, w: 100, h: 60 },
    { x: 600, y: 0, w: 100, h: 60 },
  ];
  const style = { style: 'elbow' as const, start: 'none' as const, end: 'arrow' as const, weight: 2, color: '#6A4366', dashed: false };

  it('draws one outline per layer and one connector per pair', () => {
    const svg = flowPreview(rects, 'chain', style);
    expect(svg.split('<rect').length - 1).toBe(3);
    expect(svg.split('stroke="#6A4366" stroke-width="2"').length - 1).toBe(2);
    // One open arrowhead at the end of each connector, none at the start.
    expect(svg.split('stroke-width="1.5"').length - 1).toBe(2);
  });

  it('connects from the first layer in hub mode', () => {
    const chain = flowPreview(rects, 'chain', style);
    const hub = flowPreview(rects, 'hub', style);
    expect(hub).not.toBe(chain);
    expect(hub.split('stroke="#6A4366" stroke-width="2"').length - 1).toBe(2);
  });

  it('draws filled heads at both ends and dashes when asked', () => {
    const svg = flowPreview(rects.slice(0, 2), 'chain', { ...style, start: 'triangle', end: 'triangle', dashed: true, weight: 9 });
    expect(svg.split('fill="#6A4366"').length - 1).toBe(2);
    expect(svg.includes('stroke-dasharray="6 4"')).toBe(true);
    // Heavy strokes are drawn at 4 px at most, so the small preview stays readable.
    expect(svg.includes('stroke-width="4"')).toBe(true);
  });

  it('points the end arrow back along the line', () => {
    const svg = flowPreview(rects.slice(0, 2), 'chain', { ...style, style: 'straight' });
    // The connector runs left to right into the second box at x = 221.33, so both wings sit to the left of the tip.
    const head = /<path d="M ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+)" fill="none" stroke="#6A4366" stroke-width="1.5"\/>/.exec(svg)!;
    const tipX = Number(head[3]);
    expect(Number(head[1])).toBeLessThan(tipX);
    expect(Number(head[5])).toBeLessThan(tipX);
    expect(Number(head[2])).not.toBe(Number(head[6]));
  });
});

describe('cube preview', () => {
  it('builds three faces that share the front edge', () => {
    const faces = cubeFaces(100, 30, { x: 0, y: 0 });
    expect(faces.top[0]).toEqual({ x: 0, y: 0 });
    expect(faces.top[1].x).toBeCloseTo(86.6025, 3);
    expect(faces.top[1].y).toBeCloseTo(50, 6);
    expect(faces.top[2].x).toBeCloseTo(0, 6);
    expect(faces.top[2].y).toBeCloseTo(100, 6);
    expect(faces.top[3].x).toBeCloseTo(-86.6025, 3);
    // The left and right walls both hang from the front corner.
    expect(faces.left[1]).toEqual(faces.top[2]);
    expect(faces.right[0]).toEqual(faces.top[2]);
    expect(faces.left[2].y).toBeCloseTo(200, 6);
    expect(faces.right[2].y).toBeCloseTo(150, 6);
  });

  it('picks out only the chosen plane', () => {
    for (const plane of ['top', 'left', 'right'] as const) {
      const svg = cubePreview(plane, 30);
      expect(svg.split('<polygon').length - 1).toBe(3);
      expect(svg.split('var(--accent-signal)').length - 1).toBe(1);
    }
    const polys = cubePreview('left', 30).split('<polygon').slice(1);
    expect(polys[1].includes('var(--accent-signal)')).toBe(true);
  });
});
