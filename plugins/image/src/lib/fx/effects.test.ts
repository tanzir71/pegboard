// Every effect, held to the same promises: size and transparency stay, the same settings give the same pixels, no strength
// means no change, and adding one does something.
import { describe, expect, it } from 'vitest';
import { FILTER_SPECS, applyFilter, applyStack, createFilter, createPass, paramsOf, specOf, withMix, type Filter, type FilterKind, type ParamValue } from '../filters';

const W = 64;
const H = 48;
/** A slope of colour with a warm disc on it. With `clear`, the left edge is see-through and the next strip half so. */
function picture(clear = false, width = W, height = H): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [u, v] = [(x * W) / width, (y * H) / height];
      const disc = Math.hypot(u - 40, v - 20) < 12;
      data.set(disc ? [210, 90, 50, 255] : [40 + u * 2, 60 + v * 3, 200 - u * 2, 255], (y * width + x) * 4);
      if (clear && u < 20) data[(y * width + x) * 4 + 3] = u < 8 ? 0 : 128;
    }
  }
  return data;
}
const plain = picture();
const cut = picture(true);
const LW = W * 3;
const LH = H * 3;
const large = picture(false, LW, LH);
const difference = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  return sum / ((a.length / 4) * 3);
};
/** One number for a whole picture. Comparing two of these is far quicker than comparing every byte through the test runner. */
const print = (data: Uint8ClampedArray): number => {
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data[i], 16777619);
  return h >>> 0;
};
const opaque = (data: Uint8ClampedArray): boolean => {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  return true;
};
const alphas = (data: Uint8ClampedArray) => Array.from(data).filter((_v, i) => i % 4 === 3);
const make = (kind: FilterKind, values: Record<string, ParamValue> = {}): Filter => {
  const filter = createFilter(kind, 1);
  return { ...filter, values: { ...filter.values, ...values } };
};
const run = (filter: Filter, from = plain) => applyFilter(from, W, H, filter);
const KINDS = FILTER_SPECS.map((s) => s.kind);

/** Plain sliders that start in the middle: they wait for the person to choose a direction. */
const NEUTRAL: FilterKind[] = ['brightness', 'contrast', 'saturation', 'hue', 'exposure', 'temperature'];
/** Effects that move pixels, and see-through places along with them. */
const MOVING: FilterKind[] = ['blur', 'gaussian', 'motion', 'zoom', 'spin', 'tiltshift', 'lens', 'progressive', 'pixelate', 'glitch', 'ripple', 'wave', 'twirl', 'bulge', 'fisheye', 'fluted', 'frosted', 'glassblocks', 'shatter', 'kaleidoscope', 'mirror', 'polar', 'liquid'];
/** The settings that together are the strength of an effect. At 0 the picture comes back as it was. */
const STRENGTH: Partial<Record<FilterKind, string[]>> = {
  sharpen: ['amount'], tone: ['shadows', 'highlights'], vibrance: ['amount'], clarity: ['amount'], dehaze: ['amount'], autolevels: ['amount'], whitebalance: ['amount'],
  greyscale: ['amount'], sepia: ['amount'], duotone: ['amount'], tint: ['amount'], balance: ['sr', 'sg', 'sb', 'mr', 'mg', 'mb', 'hr', 'hg', 'hb'], selective: ['hue', 'saturation', 'light'], fade: ['amount', 'mute'], splittone: ['amount'],
  vignette: ['amount'], bloom: ['amount'], halation: ['amount'], rays: ['amount'], leak: ['amount'],
  gaussian: ['radius'], motion: ['distance'], zoom: ['amount'], spin: ['degrees'], tiltshift: ['radius'], lens: ['radius'], progressive: ['radius'], surface: ['amount'],
  misregister: ['distance'], shift: ['distance'], scanlines: ['amount'], glitch: ['amount', 'shift', 'split', 'blocks'],
  grain: ['amount'], canvas: ['amount'], creases: ['amount'], dust: ['dust', 'scratches', 'hairs'],
  ripple: ['amount', 'shine'], wave: ['amount'], twirl: ['angle'], bulge: ['amount'], fisheye: ['amount'], fluted: ['amount', 'shine'], frosted: ['amount'], glassblocks: ['amount', 'shine'], shatter: ['amount', 'shine'], liquid: ['amount'], slitscan: ['amount'],
  solarise: ['amount'], infrared: ['amount'], aberration: ['amount'],
};
/** Choices that only pick which sliders are on show. */
const SHOWN_ONLY = ['balance at', 'mixer out'];

describe.each(KINDS)('%s', (kind) => {
  it('keeps the size and an opaque picture opaque', () => {
    const out = run(make(kind));
    expect(out.length).toBe(plain.length);
    expect(opaque(out)).toBe(true);
  });
  it(MOVING.indexOf(kind) === -1 ? 'leaves see-through places exactly as they were' : 'carries see-through places along', () => {
    const before = alphas(cut);
    const after = alphas(run(make(kind), cut));
    if (MOVING.indexOf(kind) === -1) expect(after).toEqual(before);
    else {
      const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
      expect(after).not.toEqual(before);
      // Pieces may be left out or stretched, but the picture is still there and still has its gap.
      if (kind !== 'mirror' && kind !== 'kaleidoscope' && kind !== 'polar') expect(Math.abs(mean(after) - mean(before))).toBeLessThan(60);
    }
  });
  it('never touches what it is given, and gives the same pixels again', () => {
    const before = print(plain);
    const first = print(run(make(kind)));
    expect(print(plain)).toBe(before);
    expect(print(run(make(kind)))).toBe(first);
  });
  it('gives the same pixels in slices of any size', () => {
    const whole = run(make(kind));
    const data = plain.slice();
    const pass = createPass(data, W, H, make(kind));
    for (let at = 0; at < pass.units; at += 7) pass.step(at, Math.min(pass.units, at + 7));
    expect(print(data)).toBe(print(whole));
  });
  it('changes nothing at 0% opacity, and half as much at 50%', () => {
    expect(print(run(withMix(make(kind), { opacity: 0 })))).toBe(print(plain));
    const full = difference(run(withMix(make(kind), { opacity: 100 })), plain);
    const half = difference(run(withMix(make(kind), { opacity: 50 })), plain);
    expect(half).toBeLessThanOrEqual(full * 0.5 + 1);
    expect(half).toBeGreaterThanOrEqual(full * 0.5 - 1);
  });
  if (NEUTRAL.indexOf(kind) !== -1) {
    it('starts in the middle, where it does nothing, and works from there', () => {
      expect(difference(run(make(kind)), plain)).toBe(0);
      const param = specOf(kind).params[0];
      expect(difference(run(make(kind, { [param.key]: param.type === 'range' ? param.max / 2 : '' })), plain)).toBeGreaterThan(5);
    });
  } else {
    it('is visible as soon as it is added', () => {
      expect(difference(applyFilter(large, LW, LH, make(kind)), large)).toBeGreaterThan(0.4);
    });
  }
  const strength = STRENGTH[kind];
  if (strength) {
    it('leaves the picture alone at no strength', () => {
      const none: Record<string, number> = {};
      for (const key of strength) none[key] = 0;
      expect(difference(run(make(kind, none)), plain)).toBeLessThan(0.5);
    });
  }
  const seeded = specOf(kind).params.some((p) => p.key === 'seed');
  if (seeded) {
    it('looks different with another seed', () => {
      // Strips are only shuffled in one of their orders.
      const at = (seed: number) => applyFilter(large, LW, LH, make(kind, kind === 'slitscan' ? { seed, shape: 'random' } : { seed }));
      expect(difference(at(1), at(2))).toBeGreaterThan(0.05);
    });
  }
  it('takes every choice it offers', () => {
    for (const param of specOf(kind).params) {
      if (param.type !== 'choice' || SHOWN_ONLY.indexOf(`${kind} ${param.key}`) !== -1) continue;
      const seen = new Map<string, number>();
      for (const option of param.options) {
        const out = applyFilter(large, LW, LH, make(kind, { [param.key]: option.value }), 0.4);
        expect(opaque(out), `${param.key} ${option.value}`).toBe(true);
        seen.set(option.value, print(out));
      }
      // A choice that only matters next to another setting may look the same until that is set.
      if (paramsOf(make(kind)).some((p) => p.key === param.key)) expect(new Set(seen.values()).size, param.key).toBe(param.options.length);
    }
  });
  it('survives its extremes and a picture of a single pixel', () => {
    for (const end of ['min', 'max'] as const) {
      const values: Record<string, ParamValue> = {};
      for (const p of specOf(kind).params) if (p.type === 'range') values[p.key] = p[end];
      expect(opaque(run(make(kind, values))), end).toBe(true);
    }
    expect(applyFilter(new Uint8ClampedArray([10, 20, 30, 255]), 1, 1, make(kind))[3]).toBe(255);
  });
});

describe('effects together', () => {
  it('cover what a strong effect library offers, each under its own name', () => {
    expect(KINDS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(KINDS).size).toBe(KINDS.length);
    expect(new Set(FILTER_SPECS.map((s) => s.label.toLowerCase())).size).toBe(KINDS.length);
  });
  it('do not repeat each other', () => {
    const seen = new Map<number, string>();
    for (const kind of KINDS) {
      if (NEUTRAL.indexOf(kind) !== -1) continue;
      const out = print(run(make(kind)));
      expect(seen.get(out), kind).toBeUndefined();
      seen.set(out, kind);
    }
  });
  it('blend with what is below them', () => {
    const invert = make('invert');
    const pixel = new Uint8ClampedArray([200, 100, 40, 255]);
    const mix = (blend: Parameters<typeof withMix>[1]) => Array.from(applyStack(pixel, 1, 1, [withMix(invert, blend)]));
    expect(mix({ blend: 'NORMAL' })).toEqual([55, 155, 215, 255]);
    expect(mix({ blend: 'MULTIPLY' })).toEqual([200, 100, 40].map((v) => Math.round((v * (255 - v)) / 255)).concat(255));
    expect(mix({ blend: 'SCREEN' })).toEqual([200, 100, 40].map((v) => Math.round(255 - (v * (255 - v)) / 255)).concat(255));
    expect(mix({ blend: 'DARKEN' })).toEqual([55, 100, 40, 255]);
    expect(mix({ blend: 'LIGHTEN' })).toEqual([200, 155, 215, 255]);
    expect(mix({ blend: 'DIFFERENCE' })).toEqual([145, 55, 175, 255]);
  });
});
