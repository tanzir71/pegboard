import { describe, expect, it } from 'vitest';
import { DIMETRIC, aboutCentre, affineCentre, applyAffine, applyMatrix, axes, extrudeFaces, faceCorners, planeMatrix, sameMatrix, shade, type Plane } from './iso';

const COS = Math.cos(Math.PI / 6);
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('planeMatrix', () => {
  it('gives the standard 30 degree matrices', () => {
    const top = planeMatrix('top');
    close(top[0][0], COS);
    close(top[0][1], -COS);
    close(top[1][0], 0.5);
    close(top[1][1], 0.5);
    const left = planeMatrix('left');
    close(left[0][0], COS);
    close(left[0][1], 0);
    close(left[1][0], 0.5);
    close(left[1][1], 1);
    const right = planeMatrix('right');
    close(right[0][0], COS);
    close(right[0][1], 0);
    close(right[1][0], -0.5);
    close(right[1][1], 1);
  });

  it('keeps both axes at unit length, as a Figma transform must', () => {
    for (const angle of [30, DIMETRIC, 45]) {
      for (const plane of ['top', 'left', 'right'] as Plane[]) {
        const m = planeMatrix(plane, angle);
        close(Math.sqrt(m[0][0] * m[0][0] + m[1][0] * m[1][0]), 1);
        close(Math.sqrt(m[0][1] * m[0][1] + m[1][1] * m[1][1]), 1);
      }
    }
  });

  it('does not mirror the layer', () => {
    for (const plane of ['top', 'left', 'right'] as Plane[]) {
      const m = planeMatrix(plane);
      expect(m[0][0] * m[1][1] - m[0][1] * m[1][0]).toBeGreaterThan(0);
    }
  });

  it('uses a 2 to 1 slope for the dimetric angle', () => {
    const m = planeMatrix('left', DIMETRIC);
    expect(m[1][0] / m[0][0]).toBeCloseTo(0.5, 4);
  });

  it('maps a square on the top plane to a diamond', () => {
    const m = planeMatrix('top');
    const right = applyMatrix(m, { x: 100, y: 0 });
    const left = applyMatrix(m, { x: 0, y: 100 });
    const front = applyMatrix(m, { x: 100, y: 100 });
    close(right.x, 86.60254);
    close(right.y, 50);
    close(left.x, -86.60254);
    close(left.y, 50);
    close(front.x, 0);
    close(front.y, 100);
  });

  it('points the scene axes down-right, down-left and up', () => {
    const a = axes();
    close(a.x.x, COS);
    close(a.x.y, 0.5);
    close(a.y.x, -COS);
    close(a.y.y, 0.5);
    expect(a.z).toEqual({ x: 0, y: -1 });
  });
});

describe('aboutCentre', () => {
  it('keeps the middle of the layer where it was', () => {
    for (const plane of ['top', 'left', 'right'] as Plane[]) {
      const t = aboutCentre(planeMatrix(plane), 200, 120, { x: 340, y: 510 });
      const middle = affineCentre(t, 200, 120);
      close(middle.x, 340);
      close(middle.y, 510);
      expect(sameMatrix([[t[0][0], t[0][1]], [t[1][0], t[1][1]]], planeMatrix(plane))).toBe(true);
    }
  });

  it('works out the translation for a known case', () => {
    // Left plane, 100 by 100, middle at (50, 50): the middle maps to (43.3, 75) before the shift.
    const t = aboutCentre(planeMatrix('left'), 100, 100, { x: 50, y: 50 });
    close(t[0][2], 50 - 43.30127);
    close(t[1][2], -25);
    const origin = applyAffine(t, { x: 0, y: 0 });
    close(origin.x, 6.69873);
    close(origin.y, -25);
  });
});

describe('extrudeFaces', () => {
  const same = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    close(a.x, b.x);
    close(a.y, b.y);
  };

  it('hangs two faces from the front edges of a top-plane layer', () => {
    const w = 120;
    const h = 80;
    const d = 24;
    const m = planeMatrix('top');
    const p01 = applyMatrix(m, { x: 0, y: h });
    const p11 = applyMatrix(m, { x: w, y: h });
    const p10 = applyMatrix(m, { x: w, y: 0 });
    const [left, right] = extrudeFaces('top', w, h, d);
    expect(left.name).toBe('Left face');
    expect(right.name).toBe('Right face');
    const l = faceCorners(left);
    same(l[0], p01);
    same(l[1], p11);
    same(l[2], { x: p11.x, y: p11.y + d });
    same(l[3], { x: p01.x, y: p01.y + d });
    const r = faceCorners(right);
    same(r[0], p11);
    same(r[1], p10);
    same(r[2], { x: p10.x, y: p10.y + d });
    same(r[3], { x: p11.x, y: p11.y + d });
  });

  it('builds a top and a right face behind a left-plane layer', () => {
    const w = 120;
    const h = 80;
    const d = 24;
    const m = planeMatrix('left');
    const p10 = applyMatrix(m, { x: w, y: 0 });
    const p11 = applyMatrix(m, { x: w, y: h });
    const back = { x: COS * d, y: -0.5 * d };
    const [top, right] = extrudeFaces('left', w, h, d);
    expect([top.name, right.name]).toEqual(['Top face', 'Right face']);
    const t = faceCorners(top);
    same(t[0], back);
    same(t[1], { x: p10.x + back.x, y: p10.y + back.y });
    same(t[2], p10);
    same(t[3], { x: 0, y: 0 });
    const r = faceCorners(right);
    same(r[0], p10);
    same(r[1], { x: p10.x + back.x, y: p10.y + back.y });
    same(r[2], { x: p11.x + back.x, y: p11.y + back.y });
    same(r[3], p11);
  });

  it('builds a top and a left face behind a right-plane layer', () => {
    const w = 120;
    const h = 80;
    const d = 24;
    const m = planeMatrix('right');
    const p10 = applyMatrix(m, { x: w, y: 0 });
    const p01 = applyMatrix(m, { x: 0, y: h });
    const back = { x: -COS * d, y: -0.5 * d };
    const [top, left] = extrudeFaces('right', w, h, d);
    expect([top.name, left.name]).toEqual(['Top face', 'Left face']);
    const t = faceCorners(top);
    same(t[0], { x: p10.x + back.x, y: p10.y + back.y });
    same(t[1], p10);
    same(t[2], { x: 0, y: 0 });
    same(t[3], back);
    const l = faceCorners(left);
    same(l[0], back);
    same(l[1], { x: 0, y: 0 });
    same(l[2], p01);
    same(l[3], { x: back.x, y: back.y + h });
  });

  it('uses unit-axis matrices for every face and shades both darker', () => {
    for (const plane of ['top', 'left', 'right'] as Plane[]) {
      for (const face of extrudeFaces(plane, 50, 70, 10, DIMETRIC)) {
        close(Math.sqrt(face.matrix[0][0] ** 2 + face.matrix[1][0] ** 2), 1);
        close(Math.sqrt(face.matrix[0][1] ** 2 + face.matrix[1][1] ** 2), 1);
        expect(face.shade).toBeLessThan(1);
        expect(face.w).toBeGreaterThan(0);
        expect(face.h).toBeGreaterThan(0);
      }
    }
  });
});

describe('shade', () => {
  it('multiplies every channel and stays in range', () => {
    expect(shade({ r: 0.5, g: 1, b: 0.25 }, 0.8)).toEqual({ r: 0.4, g: 0.8, b: 0.2 });
    expect(shade({ r: 0.9, g: 0.9, b: 0.9 }, 2)).toEqual({ r: 1, g: 1, b: 1 });
  });
});
