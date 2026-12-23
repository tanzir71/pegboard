import { describe, expect, it } from 'vitest';
import { applyToPoint, type Matrix } from './geometry';
import { boundsThrough, pictureMatrix, redrawn, shownArea, svgSize } from './picture';

const picture = { width: 240, height: 160 };
const corner = (m: Matrix, x: number, y: number) => Object.values(applyToPoint(m, x, y)).map((n) => Math.round(n * 100) / 100);

describe('pictureMatrix', () => {
  it('fills and fits, centred', () => {
    const square = { width: 160, height: 160 };
    expect(corner(pictureMatrix({ scaleMode: 'FILL' }, picture, square), 0, 0)).toEqual([-40, 0]);
    expect(corner(pictureMatrix({ scaleMode: 'FIT' }, picture, square), 240, 160)).toEqual([160, 133.33]);
  });
  it('turns by quarters, clockwise', () => {
    const at = (rotation: number) => corner(pictureMatrix({ scaleMode: 'TILE', scalingFactor: 1, rotation }, picture, picture), 0, 0);
    expect([0, 90, 180, 270, -90].map(at)).toEqual([[0, 0], [160, 0], [240, 160], [0, 240], [0, 240]]);
  });
  it('undoes a crop, also one that stretches', () => {
    const crop: Matrix = [
      [0.5, 0, 0.25],
      [0, 1, 0],
    ];
    const m = pictureMatrix({ scaleMode: 'CROP', imageTransform: crop }, picture, { width: 100, height: 100 });
    // The middle half of the picture spans the layer.
    expect(corner(m, 60, 0)).toEqual([0, 0]);
    expect(corner(m, 180, 160)).toEqual([100, 100]);
  });
});

describe('shownArea', () => {
  it('is the part inside the layer, or everything when nothing shows', () => {
    const layer = { width: 100, height: 100 };
    expect(shownArea([[1, 0, 60], [0, 1, -20]], picture, layer)).toEqual({ x: 60, y: 0, width: 40, height: 100 });
    const away: Matrix = [
      [1, 0, 500],
      [0, 1, 0],
    ];
    expect(shownArea(away, picture, layer)).toEqual(boundsThrough(away, picture));
  });
});

describe('redrawn', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="16" viewBox="0 0 24 16"><path d="M 0 0 L 1 1" /></svg>';
  it('reads the size of an SVG', () => {
    expect(svgSize(svg)).toEqual({ width: 24, height: 16 });
    expect(svgSize('<p>')).toBeNull();
  });
  it('wraps the shapes in one transform, and leaves them alone when nothing moves', () => {
    expect(redrawn(svg, [[2, 0, -4], [0, 2, 0]], { width: 40, height: 32 })).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="32" viewBox="0 0 40 32"><g transform="matrix(2 0 0 2 -4 0)"><path d="M 0 0 L 1 1" /></g></svg>');
    expect(redrawn(svg, [[1, 0, 0], [0, 1, 0]], { width: 24, height: 16 })).toBe(svg);
  });
});
