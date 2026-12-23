import { describe, expect, it } from 'vitest';
import { hexToRgb, rgbToHsl } from '@ofp/shared';
import { DEFAULT_MESH, HARMONIES, HUE_JITTER, MAX_POINTS, MESH_PRESETS, MIN_POINTS, cleanMesh, cleanPoints, outputSize, planMesh, presetOf, randomMesh, renderMesh, renderMeshRows, softnessToPower, suggestPoint, type MeshPoint } from './mesh';

const pixel = (data: Uint8ClampedArray, width: number, x: number, y: number) => Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));

// Four points placed exactly on pixel centres of an 8 by 8 image.
const CORNERS: MeshPoint[] = [
  { x: 0.5 / 8, y: 0.5 / 8, color: '#FF0000' },
  { x: 7.5 / 8, y: 0.5 / 8, color: '#00FF00' },
  { x: 0.5 / 8, y: 7.5 / 8, color: '#0000FF' },
  { x: 7.5 / 8, y: 7.5 / 8, color: '#C7A4D6' },
];

describe('softnessToPower', () => {
  it('runs from a hard 6 to a soft 1.5', () => {
    expect(softnessToPower(0)).toBe(6);
    expect(softnessToPower(100)).toBe(1.5);
    expect(softnessToPower(60)).toBeCloseTo(3.3, 9);
    expect(softnessToPower(-20)).toBe(6);
    expect(softnessToPower(70)).toBeLessThan(softnessToPower(30));
  });
});

describe('renderMesh', () => {
  it('gives a pixel on a control point exactly that colour', () => {
    const data = renderMesh(CORNERS, 8, 8, 3);
    expect(pixel(data, 8, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(data, 8, 7, 0)).toEqual([0, 255, 0, 255]);
    expect(pixel(data, 8, 0, 7)).toEqual([0, 0, 255, 255]);
    expect(pixel(data, 8, 7, 7)).toEqual([199, 164, 214, 255]);
  });
  it('mixes in linear light: halfway between black and white is 188, not 128', () => {
    const points: MeshPoint[] = [
      { x: 0.5 / 5, y: 0.5, color: '#000000' },
      { x: 4.5 / 5, y: 0.5, color: '#FFFFFF' },
    ];
    const data = renderMesh(points, 5, 1, 2);
    expect(pixel(data, 5, 2, 0)).toEqual([188, 188, 188, 255]);
    expect(pixel(data, 5, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(data, 5, 4, 0)).toEqual([255, 255, 255, 255]);
  });
  it('weights by distance: three times closer with power 2 counts nine times as much', () => {
    const points: MeshPoint[] = [
      { x: 0.5 / 5, y: 0.5, color: '#000000' },
      { x: 4.5 / 5, y: 0.5, color: '#FFFFFF' },
    ];
    // Pixel 1 is 1 px from black and 3 px from white: white's share of the light is 1 / (1 + 9) = 0.1.
    const data = renderMesh(points, 5, 1, 2);
    const expected = Math.round((1.055 * Math.pow(0.1, 1 / 2.4) - 0.055) * 255);
    expect(pixel(data, 5, 1, 0)[0]).toBe(expected);
    expect(expected).toBe(89);
  });
  it('keeps each colour closer to its own point with a higher power', () => {
    const points: MeshPoint[] = [
      { x: 0.5 / 9, y: 0.5, color: '#000000' },
      { x: 8.5 / 9, y: 0.5, color: '#FFFFFF' },
    ];
    const soft = renderMesh(points, 9, 1, softnessToPower(100));
    const hard = renderMesh(points, 9, 1, softnessToPower(0));
    expect(pixel(hard, 9, 2, 0)[0]).toBeLessThan(pixel(soft, 9, 2, 0)[0]);
    expect(pixel(hard, 9, 6, 0)[0]).toBeGreaterThan(pixel(soft, 9, 6, 0)[0]);
  });
  it('is fully opaque and stays between the point colours', () => {
    const data = renderMesh(MESH_PRESETS[0].points, 24, 16, 3);
    const reds = MESH_PRESETS[0].points.map((p) => parseInt(p.color.slice(1, 3), 16));
    for (let i = 0; i < data.length; i += 4) {
      expect(data[i + 3]).toBe(255);
      expect(data[i]).toBeGreaterThanOrEqual(Math.min(...reds) - 1);
      expect(data[i]).toBeLessThanOrEqual(Math.max(...reds) + 1);
    }
  });
  it('gives the same pixels when rendered a few rows at a time', () => {
    const whole = renderMesh(CORNERS, 16, 12, 2.5);
    const plan = planMesh(CORNERS, 16, 12, 2.5);
    const sliced = new Uint8ClampedArray(16 * 12 * 4);
    for (let y = 0; y < 12; y += 5) renderMeshRows(plan, sliced, y, Math.min(12, y + 5));
    expect(Array.from(sliced)).toEqual(Array.from(whole));
  });
  it('does not stretch the falloff on a wide image', () => {
    // A 12 by 4 image and its transpose: the same distances in pixels give the same colours.
    const points: MeshPoint[] = [
      { x: 1.5 / 12, y: 0.5 / 4, color: '#FF0000' },
      { x: 9.5 / 12, y: 3.5 / 4, color: '#0000FF' },
    ];
    const mirrored: MeshPoint[] = [
      { x: 0.5 / 4, y: 1.5 / 12, color: '#FF0000' },
      { x: 3.5 / 4, y: 9.5 / 12, color: '#0000FF' },
    ];
    const wide = renderMesh(points, 12, 4, 2);
    const tall = renderMesh(mirrored, 4, 12, 2);
    expect(pixel(wide, 12, 3, 0)).toEqual(pixel(tall, 4, 0, 3));
    expect(pixel(wide, 12, 6, 2)).toEqual(pixel(tall, 4, 2, 6));
  });
});

describe('presets', () => {
  it('all hold between four and eight valid points', () => {
    expect(MESH_PRESETS.length).toBeGreaterThanOrEqual(4);
    for (const preset of MESH_PRESETS) {
      expect(preset.points.length).toBeGreaterThanOrEqual(MIN_POINTS);
      expect(preset.points.length).toBeLessThanOrEqual(MAX_POINTS);
      for (const p of preset.points) {
        expect(p.color).toMatch(/^#[0-9A-F]{6}$/);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(1);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('randomMesh', () => {
  it('repeats for a seed and changes with it', () => {
    expect(randomMesh(12, 5)).toEqual(randomMesh(12, 5));
    expect(randomMesh(12, 5).points).not.toEqual(randomMesh(13, 5).points);
  });
  it('keeps the point count between four and eight', () => {
    expect(randomMesh(1, 2).points.length).toBe(4);
    expect(randomMesh(1, 6).points.length).toBe(6);
    expect(randomMesh(1, 20).points.length).toBe(8);
  });
  it('uses hues from one harmony around the base hue', () => {
    for (const seed of [1, 2, 3, 40, 500]) {
      const recipe = randomMesh(seed, 8);
      expect(HARMONIES).toContain(recipe.offsets);
      for (const point of recipe.points) {
        const rgb = hexToRgb(point.color);
        expect(rgb).not.toBeNull();
        const hsl = rgbToHsl(rgb as { r: number; g: number; b: number });
        const nearest = Math.min(
          ...recipe.offsets.map((offset) => {
            const diff = Math.abs(hsl.h - ((((recipe.baseHue + offset) % 360) + 360) % 360)) % 360;
            return Math.min(diff, 360 - diff);
          }),
        );
        // Two degrees of slack for rounding the colour to whole bytes.
        expect(nearest).toBeLessThanOrEqual(HUE_JITTER + 2);
        expect(hsl.s).toBeGreaterThan(0.5);
        expect(hsl.l).toBeGreaterThan(0.48);
        expect(hsl.l).toBeLessThan(0.85);
        expect(point.x).toBeGreaterThan(0);
        expect(point.x).toBeLessThan(1);
        expect(point.y).toBeGreaterThan(0);
        expect(point.y).toBeLessThan(1);
      }
    }
  });
  it('spreads points over different grid cells', () => {
    const points = randomMesh(7, 4).points;
    const cells = points.map((p) => `${Math.floor(p.x * 2)},${Math.floor(p.y * 2)}`);
    expect(new Set(cells).size).toBe(4);
  });
});

describe('editing helpers', () => {
  it('suggests a new point in the emptiest area, coloured like its nearest neighbour', () => {
    const points: MeshPoint[] = [
      { x: 0.1, y: 0.1, color: '#111111' },
      { x: 0.2, y: 0.1, color: '#222222' },
      { x: 0.1, y: 0.2, color: '#333333' },
      { x: 0.3, y: 0.3, color: '#444444' },
    ];
    expect(suggestPoint(points)).toEqual({ x: 0.9, y: 0.9, color: '#444444' });
  });
  it('cleans stored points', () => {
    const fallback = MESH_PRESETS[0].points;
    expect(cleanPoints('nope', fallback)).toBe(fallback);
    expect(cleanPoints([{ x: 0.5, y: 0.5, color: '#fff' }], fallback)).toBe(fallback);
    const stored = [
      { x: -1, y: 0.5, color: '#aabbcc' },
      { x: 0.2, y: 2, color: '#000000' },
      { x: 0.3, y: 0.3, color: 'red' },
      { x: 0.4, y: 0.4, color: '#123456' },
      { x: 0.5, y: 0.5, color: '#654321' },
      null,
    ];
    expect(cleanPoints(stored, fallback)).toEqual([
      { x: 0, y: 0.5, color: '#AABBCC' },
      { x: 0.2, y: 1, color: '#000000' },
      { x: 0.4, y: 0.4, color: '#123456' },
      { x: 0.5, y: 0.5, color: '#654321' },
    ]);
  });
});

describe('outputSize', () => {
  it('doubles the layer size', () => {
    expect(outputSize(400, 300)).toEqual({ width: 800, height: 600 });
  });
  it('stops at 4096 px and keeps the proportions', () => {
    expect(outputSize(3000, 1500)).toEqual({ width: 4096, height: 2048 });
    expect(outputSize(9000, 9000)).toEqual({ width: 4096, height: 4096 });
  });
  it('never returns less than one pixel', () => {
    expect(outputSize(10, 4)).toEqual({ width: 64, height: 26 });
    expect(outputSize(2000, 1)).toEqual({ width: 4000, height: 2 });
    expect(outputSize(0, 0)).toEqual({ width: 64, height: 64 });
  });
});

describe('panel settings', () => {
  it('falls back to the defaults', () => {
    expect(cleanMesh(undefined)).toEqual(DEFAULT_MESH);
    expect(cleanMesh(DEFAULT_MESH)).toEqual(DEFAULT_MESH);
  });
  it('holds stored values inside their ranges', () => {
    const cleaned = cleanMesh({ points: [{ x: 0.5, y: 0.5, color: '#000000' }], softness: 140, seed: -4, sizeMode: 'custom', width: 9000, height: 2, target: 'rect' });
    expect(cleaned).toEqual({ points: DEFAULT_MESH.points, softness: 100, seed: 0, sizeMode: 'custom', width: 4096, height: 16, target: 'rect' });
  });
  it('recognises a preset until a point changes', () => {
    expect(presetOf(MESH_PRESETS[2].points)).toBe(MESH_PRESETS[2].id);
    const moved = MESH_PRESETS[2].points.map((p, i) => (i === 0 ? { ...p, x: p.x + 0.01 } : p));
    expect(presetOf(moved)).toBe('custom');
    expect(presetOf(MESH_PRESETS[2].points.slice(0, 4))).toBe('custom');
  });
});
