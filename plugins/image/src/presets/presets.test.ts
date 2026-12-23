import { describe, expect, it } from 'vitest';
import { formatCurve, parseCurve } from '../lib/curve';
import { applyStack, specOf } from '../lib/filters';
import { cleanLong } from '../lib/long-shadow';
import { DEFAULT_MESH, MAX_POINTS, MIN_POINTS, cleanPoints, randomMesh } from '../lib/mesh';
import { meshFromImage } from '../lib/mesh-image';
import { DEFAULT_NOISE, cleanNoise } from '../lib/noise';
import { DEFAULT_SHADOW, buildShadows, cleanSettings } from '../lib/shadows';
import { DEFAULT_TRACE, cleanTraceSettings, traceRaster } from '../lib/trace';
import { LOOKS, REFERENCE_SIDE, buildLook, lookOf } from './filters';
import { MESH_PRESETS, meshPresetOf } from './mesh';
import { NOISE_PRESETS, noisePresetOf } from './noise';
import { groupsOf, type Preset } from './preset';
import { LONG_PRESETS, SHADOW_PRESETS, groundFor, longPresetOf, shadowPresetOf } from './shadows';
import { TRACE_PRESETS, tracePresetOf } from './trace';

const LISTS: Array<[string, ReadonlyArray<Preset>]> = [
  ['trace', TRACE_PRESETS],
  ['filters', LOOKS],
  ['noise', NOISE_PRESETS],
  ['mesh', MESH_PRESETS],
  ['shadows', SHADOW_PRESETS],
  ['long shadows', LONG_PRESETS],
];

describe.each(LISTS)('%s presets', (_tool, presets) => {
  it('have their own id and name', () => {
    expect(new Set(presets.map((p) => p.id)).size).toBe(presets.length);
    expect(new Set(presets.map((p) => p.label.toLowerCase())).size).toBe(presets.length);
    for (const p of presets) expect(p.id).toMatch(/^[a-z0-9-]+$/);
  });
  it('fit under a small picture and say what they are for', () => {
    for (const p of presets) {
      expect(p.label.length, p.label).toBeLessThanOrEqual(16);
      expect(p.note.length, p.id).toBeGreaterThan(5);
      expect(p.note, p.id).not.toMatch(/\.$/);
    }
  });
  it('stand together by group', () => {
    const changes = presets.filter((p, i) => i === 0 || presets[i - 1].group !== p.group).length;
    expect(changes).toBe(groupsOf(presets).length);
  });
});

describe('settings behind the presets', () => {
  it('trace: stay as they are when stored, and are recognised again', () => {
    for (const p of TRACE_PRESETS) {
      expect(cleanTraceSettings(p.settings), p.id).toEqual(p.settings);
      expect(tracePresetOf(p.settings)).toBe(p.id);
    }
    expect(tracePresetOf(DEFAULT_TRACE)).toBe('poster');
    expect(tracePresetOf({ ...DEFAULT_TRACE, colours: 9 })).toBe('');
  });
  it('filters: use real settings inside their ranges, at any image size', () => {
    for (const look of LOOKS) {
      for (const [kind, values] of look.stack) {
        for (const key of Object.keys(values || {})) {
          const param = specOf(kind).params.filter((x) => x.key === key)[0];
          expect(param, `${look.id}: ${kind} has no ${key}`).toBeDefined();
          const value = (values || {})[key];
          if (param.type === 'range') {
            expect(value, `${look.id}: ${kind} ${key}`).toBeGreaterThanOrEqual(param.min);
            expect(value, `${look.id}: ${kind} ${key}`).toBeLessThanOrEqual(param.max);
          } else if (param.type === 'choice') expect(param.options.map((o) => o.value)).toContain(value);
          else if (param.type === 'curve') expect(formatCurve(parseCurve(value))).toBe(value);
          else expect(value).toMatch(param.type === 'colours' ? /^#[0-9A-F]{6}(,#[0-9A-F]{6})+$/ : /^#[0-9A-F]{6}$/);
        }
      }
      expect(lookOf(buildLook(look)), look.id).toBe(look.id);
    }
    expect(lookOf(buildLook(LOOKS[1], 4000), 4000)).toBe(LOOKS[1].id);
    expect(REFERENCE_SIDE).toBeGreaterThan(0);
  });
  it('filters: every look changes the picture, and no two do the same', () => {
    const size = 24;
    const image = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) image.set([(i % size) * 10, Math.floor(i / size) * 10, 120, 255], i * 4);
    const seen = new Map<string, string>([[image.join(), 'none']]);
    for (const look of LOOKS.slice(1)) {
      const out = applyStack(image, size, size, buildLook(look, 1200)).join();
      expect(seen.get(out), look.id).toBeUndefined();
      seen.set(out, look.id);
    }
  });
  it('noise: stay as they are when stored, and are recognised again', () => {
    for (const p of NOISE_PRESETS) {
      const full = { ...DEFAULT_NOISE, ...p.settings };
      expect(cleanNoise(full), p.id).toEqual(full);
      expect(noisePresetOf(full)).toBe(p.id);
      // Overlay and soft light have no paper, so these two would do nothing there.
      if (full.blend === 'OVERLAY' || full.blend === 'SOFT_LIGHT') expect([full.coverage, full.tint], p.id).toEqual([50, '']);
    }
    expect(noisePresetOf(DEFAULT_NOISE)).toBe('film-35');
    expect(noisePresetOf({ ...DEFAULT_NOISE, seed: 99, density: 2 })).toBe('film-35');
  });
  it('mesh: are valid gradients that cover the picture', () => {
    for (const p of MESH_PRESETS) {
      expect(p.points.length).toBeGreaterThanOrEqual(MIN_POINTS);
      expect(p.points.length).toBeLessThanOrEqual(MAX_POINTS);
      expect(cleanPoints(p.points, []), p.id).toEqual(p.points);
      expect(meshPresetOf(p.points)).toBe(p.id);
      const xs = p.points.map((q) => q.x);
      const ys = p.points.map((q) => q.y);
      expect(Math.max(...xs) - Math.min(...xs), p.id).toBeGreaterThan(0.7);
      expect(Math.max(...ys) - Math.min(...ys), p.id).toBeGreaterThan(0.7);
    }
    expect(meshPresetOf(DEFAULT_MESH.points)).toBe('sandstone');
  });
  it('shadows: stay as they are when stored, and are recognised again', () => {
    for (const p of SHADOW_PRESETS) {
      expect(cleanSettings(p.settings), p.id).toEqual(p.settings);
      expect(shadowPresetOf(p.settings)).toBe(p.id);
      const layers = buildShadows(p.settings);
      expect(layers.length).toBeLessThanOrEqual(8);
      expect(layers.some((l) => l.alpha > 0 && (l.x !== 0 || l.y !== 0 || l.blur > 0 || l.spread !== 0)), p.id).toBe(true);
      // A white shadow on the plain light stage would be invisible.
      if (p.settings.color === '#FFFFFF') expect(p.ground, p.id).toBeDefined();
    }
    expect(shadowPresetOf(DEFAULT_SHADOW)).toBe('soft');
    // Another colour does not turn a neutral shadow into a different one, but it does for one that is about its colour.
    expect(shadowPresetOf({ ...DEFAULT_SHADOW, color: '#FF0000' })).toBe('soft');
    const neon = SHADOW_PRESETS.filter((p) => p.id === 'neon')[0].settings;
    expect(shadowPresetOf({ ...neon, color: '#FF0000' })).toBe('');
    expect(groundFor({ ...DEFAULT_SHADOW, highlight: 50 }).ground).toBe('#E0E0E0');
    expect(groundFor(DEFAULT_SHADOW).ground).toBeUndefined();
  });
  it('long shadows: stay as they are when stored, and are recognised again', () => {
    for (const p of LONG_PRESETS) {
      expect(cleanLong(p.settings), p.id).toEqual(p.settings);
      expect(longPresetOf(p.settings)).toBe(p.id);
    }
    expect(longPresetOf({ ...LONG_PRESETS[0].settings, length: 321 })).toBe('');
  });
  it('trace: every style draws something from a plain picture', () => {
    const size = 48;
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    for (let y = 12; y < 36; y++) for (let x = 12; x < 36; x++) data.set([20, 30, 60, 255], (y * size + x) * 4);
    for (const p of TRACE_PRESETS) expect(traceRaster({ data, width: size, height: size }, p.settings).paths, p.id).toBeGreaterThan(0);
  });
});

describe('a random gradient', () => {
  it('rarely leans violet to pink, the look every generator has', () => {
    const palettes = MESH_PRESETS.map((p) => p.points.map((q) => q.color));
    let violet = 0;
    for (let seed = 0; seed < 300; seed++) {
      const strong = randomMesh(seed, 6, palettes).filter(({ color }) => {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
        const top = Math.max(r, g, b);
        const range = top - Math.min(r, g, b);
        if (range < 40) return false;
        const hue = top === r ? ((g - b) / range + 6) % 6 : top === g ? (b - r) / range + 2 : (r - g) / range + 4;
        return hue * 60 > 250 && hue * 60 < 345;
      }).length;
      if (strong > 6 / 4) violet++;
    }
    expect(violet / 300).toBeLessThan(0.1);
  });
});

describe('a gradient from a picture', () => {
  const picture = (paint: (x: number, y: number) => number[]) => {
    const data = new Uint8ClampedArray(30 * 20 * 4);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 30; x++) data.set(paint(x, y), (y * 30 + x) * 4);
    return { data, width: 30, height: 20 };
  };
  it('puts each colour where it is in the picture', () => {
    const points = meshFromImage(picture((_x, y) => (y < 10 ? [40, 90, 200, 255] : [200, 90, 40, 255])))!;
    expect(points.length).toBe(6);
    const redOf = (hex: string) => parseInt(hex.slice(1, 3), 16);
    for (const p of points) expect(redOf(p.color) > 120).toBe(p.y > 0.5);
  });
  it('prefers a small patch of strong colour to a large dull one', () => {
    const points = meshFromImage(picture((x, y) => (x < 4 && y < 4 ? [220, 60, 30, 255] : [150, 150, 154, 255])))!;
    expect(points[0].color).toBe('#DC3C1E');
  });
  it('has nothing to say about an empty picture', () => {
    expect(meshFromImage(picture(() => [0, 0, 0, 0]))).toBeNull();
  });
});
