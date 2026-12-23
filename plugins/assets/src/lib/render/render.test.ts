import { describe, expect, it } from 'vitest';
import { DEVICES } from '../devices';
import { chain, direction, lookAt, ortho, point, rotateY, translate, type Vec3 } from './math';
import { MATERIAL_COUNT } from './materials';
import { STRIDE, flippedTriangles } from './mesh';
import { buildModel, sizeOf, stanceOf } from './models';
import { VIEWS, frameShot, jitter, lampDirection, lightSample, placeDevices, placedPoints, shadowReach, tileProjection, tiles, toWorld, viewCamera } from './scene';

const len = (v: Vec3) => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);

describe('matrices', () => {
  it('chain applies the last one first', () => {
    const p = point(chain(translate(10, 0, 0), rotateY(90)), [0, 0, 1]);
    expect(p[0]).toBeCloseTo(11, 6);
    expect(p[1]).toBeCloseTo(0, 6);
    expect(p[2]).toBeCloseTo(0, 6);
  });
  it('directions ignore the shift', () => {
    expect(direction(translate(5, 6, 7), [0, 1, 0])).toEqual([0, 1, 0]);
  });
  it('a camera looks down its own -z', () => {
    const p = point(lookAt([0, 0, 10], [0, 0, 0], [0, 1, 0]), [1, 2, 0]);
    expect(p[0]).toBeCloseTo(1, 6);
    expect(p[1]).toBeCloseTo(2, 6);
    expect(p[2]).toBeCloseTo(-10, 6);
  });
  it('ortho maps its box to -1..1', () => {
    const p = point(ortho(-2, 2, -1, 1, 1, 9), [2, -1, -9]);
    expect(p[0]).toBeCloseTo(1, 6);
    expect(p[1]).toBeCloseTo(-1, 6);
    expect(p[2]).toBeCloseTo(1, 6);
  });
});

describe('device solids', () => {
  for (const d of DEVICES) {
    it(`${d.kind} is a clean mesh around its picture`, () => {
      const m = buildModel(d.kind, d.sample.width / d.sample.height);
      const { vertices, indices } = m.mesh;
      expect(indices.length % 3).toBe(0);
      expect(indices.length / 3).toBeLessThan(120000);
      const n = vertices.length / STRIDE;
      let worst = 0;
      let bad = 0;
      let pictureOut = 0;
      for (let i = 0; i < n; i++) {
        const o = i * STRIDE;
        for (let k = 0; k < STRIDE; k++) if (!isFinite(vertices[o + k])) bad++;
        worst = Math.max(worst, Math.abs(len([vertices[o + 3], vertices[o + 4], vertices[o + 5]]) - 1));
        const mat = vertices[o + 8];
        if (mat < 0 || mat >= MATERIAL_COUNT || mat !== Math.round(mat)) bad++;
        if (vertices[o + 6] < -0.02 || vertices[o + 6] > 1.02 || vertices[o + 7] < -0.02 || vertices[o + 7] > 1.02) if (mat === 3 || mat === 8) pictureOut++;
      }
      expect(bad).toBe(0);
      expect(pictureOut).toBe(0);
      expect(worst).toBeLessThan(1e-3);
      let high = 0;
      for (let i = 0; i < indices.length; i++) high = Math.max(high, indices[i]);
      expect(high).toBeLessThan(n);
      expect(flippedTriangles(m.mesh)).toBe(0);
      // Things with a foot stand on the ground; the others are centred so they can be turned.
      const box = sizeOf(m.hull);
      if (m.stance === 'standing') expect(box.min[1]).toBeCloseTo(0, 0);
    });
  }
  it('knows how each one stands without building it', () => {
    for (const d of DEVICES) expect(stanceOf(d.kind)).toBe(buildModel(d.kind, 1).stance);
  });
  it('makes a slab thicker without bending its normals, and leaves the picture alone', () => {
    const thin = buildModel('phone', 0.46);
    const thick = buildModel('phone', 0.46, 2);
    const depth = (m: typeof thin) => sizeOf(m.hull).max[2] - sizeOf(m.hull).min[2];
    expect(depth(thick)).toBeCloseTo(depth(thin) * 2, 4);
    expect(flippedTriangles(thick.mesh)).toBe(0);
    expect(thick.screen).toEqual(thin.screen);
    expect(sizeOf(buildModel('laptop', 1.6, 2).hull)).toEqual(sizeOf(buildModel('laptop', 1.6).hull));
  });
  it('keeps the picture in the proportions asked for', () => {
    const m = buildModel('phone', 0.5);
    expect(m.screen.width / m.screen.height).toBeCloseTo(0.5, 6);
    expect(buildModel('watch-round', 0.5).screen.width).toBe(buildModel('watch-round', 2).screen.height);
  });
});

describe('views', () => {
  it('puts every device on or above the ground, one per place', () => {
    for (const d of DEVICES) {
      const m = buildModel(d.kind, d.sample.width / d.sample.height);
      for (const v of VIEWS) {
        const list = placeDevices(v.id, m.stance, m.hull, false);
        expect(list.length).toBe(v.devices);
        for (const one of list) expect(sizeOf(m.hull, one).min[1]).toBeGreaterThan(-0.05);
      }
    }
  });
  it('fits the devices inside the picture with a border on every side', () => {
    const m = buildModel('phone-pill', 0.461);
    for (const v of VIEWS) {
      const camera = viewCamera(v.id, m.stance);
      const pts = placedPoints(m.hull, placeDevices(v.id, m.stance, m.hull, false));
      const shot = frameShot(camera, pts, [], { aspect: 4 / 3, margin: 0.07, zoom: 100 });
      let edge = 0;
      for (const p of pts) {
        const c = point(shot.view, p);
        const x = c[0] / -c[2];
        const y = c[1] / -c[2];
        expect(-c[2]).toBeGreaterThan(shot.near);
        expect(-c[2]).toBeLessThan(shot.far);
        const nx = ((x - shot.window.l) / (shot.window.r - shot.window.l)) * 2 - 1;
        const ny = ((y - shot.window.b) / (shot.window.t - shot.window.b)) * 2 - 1;
        edge = Math.max(edge, Math.abs(nx), Math.abs(ny));
      }
      expect(edge).toBeLessThan(0.96);
      expect(edge).toBeGreaterThan(0.6);
    }
  });
  it('cuts a large picture into tiles that cover it once', () => {
    const list = tiles(4096, 3000, 2048);
    expect(list.reduce((sum, t) => sum + t.width * t.height, 0)).toBe(4096 * 3000);
    expect(list.every((t) => t.width <= 2048 && t.height <= 2048)).toBe(true);
  });
  it('draws the same point at the same place whether the picture is cut or whole', () => {
    const m = buildModel('phone', 0.46);
    const pts = placedPoints(m.hull, placeDevices('left', m.stance, m.hull, false));
    const shot = frameShot(viewCamera('left', m.stance), pts, [], { aspect: 1, margin: 0.07, zoom: 100 });
    const at = (list: ReturnType<typeof tiles>, size: number, p: Vec3) => {
      for (const t of list) {
        const c = point(shot.view, p);
        const proj = tileProjection(shot, size, size, t, 0, 0);
        const w = -c[2];
        const x = (proj[0] * c[0] + proj[8] * c[2]) / w;
        const y = (proj[5] * c[1] + proj[9] * c[2]) / w;
        if (x >= -1 && x < 1 && y > -1 && y <= 1) return [t.x + ((x + 1) / 2) * t.width, t.y + ((1 - y) / 2) * t.height];
      }
      return [];
    };
    const whole = at(tiles(1000, 1000, 1000), 1000, pts[3]);
    const cut = at(tiles(1000, 1000, 400), 1000, pts[3]);
    expect(whole.length).toBe(2);
    expect(cut[0]).toBeCloseTo(whole[0], 3);
    expect(cut[1]).toBeCloseTo(whole[1], 3);
  });
});

describe('light', () => {
  it('samples unit directions above the ground, half of them from the lamp', () => {
    const lamp = lampDirection('left', 10);
    let keys = 0;
    for (let i = 0; i < 64; i++) {
      const s = lightSample(i, lamp, 50);
      expect(len(s.direction)).toBeCloseTo(1, 5);
      expect(s.direction[1]).toBeGreaterThan(0);
      if (s.key) keys++;
    }
    expect(keys).toBe(32);
  });
  it('comes from the side it is asked to and turns with the camera', () => {
    expect(lampDirection('left', 10)[0]).toBeLessThan(0);
    expect(lampDirection('right', 10)[0]).toBeGreaterThan(0);
    const d = toWorld([0, 0, 1], 90);
    expect(d[0]).toBeCloseTo(1, 6);
  });
  it('shadows reach the ground on the side away from the lamp', () => {
    const reach = shadowReach([[0, 10, 0]], [-0.6, 0.8, 0]);
    expect(reach.length).toBeGreaterThan(0);
    for (const p of reach) {
      expect(p[1]).toBeCloseTo(0, 6);
      expect(p[0]).toBeGreaterThan(0);
    }
  });
  it('spreads the part-pixel offsets around the middle of the pixel', () => {
    let x = 0;
    let y = 0;
    for (let i = 0; i < 64; i++) {
      const [a, b] = jitter(i);
      expect(Math.abs(a)).toBeLessThanOrEqual(1);
      expect(Math.abs(b)).toBeLessThanOrEqual(1);
      x += a / 64;
      y += b / 64;
    }
    expect(Math.abs(x)).toBeLessThan(0.05);
    expect(Math.abs(y)).toBeLessThan(0.05);
  });
});
