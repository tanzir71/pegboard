import { describe, expect, it } from 'vitest';
import { DEFAULT_SHADOW, buildShadows, cleanSettings, combinedAlpha, cssShadows, ease, previewScale, shadowColour, tileScale, toCss, toEffects, type Easing, type ShadowSettings } from './shadows';

const settings = (o: Partial<ShadowSettings> = {}): ShadowSettings => ({ layers: 4, distance: 40, blur: 60, spread: 0, opacity: 20, angle: 0, color: '#000000', easing: 'linear', inner: false, highlight: 0, edge: 0, clay: 0, ...o });

describe('ease', () => {
  it('starts at 0, ends at 1 and bends the middle', () => {
    for (const easing of ['linear', 'in', 'out', 'inout'] as Easing[]) {
      expect(ease(0, easing)).toBe(0);
      expect(ease(1, easing)).toBe(1);
    }
    expect(ease(0.5, 'linear')).toBe(0.5);
    expect(ease(0.5, 'in')).toBe(0.25);
    expect(ease(0.5, 'out')).toBe(0.75);
    expect(ease(0.25, 'inout')).toBe(0.125);
    expect(ease(0.75, 'inout')).toBe(0.875);
    expect(ease(2, 'in')).toBe(1);
  });
});

describe('buildShadows', () => {
  it('makes one shadow per layer, clamped to 1 to 8', () => {
    expect(buildShadows(settings({ layers: 4 })).length).toBe(4);
    expect(buildShadows(settings({ layers: 0 })).length).toBe(1);
    expect(buildShadows(settings({ layers: 30 })).length).toBe(8);
  });
  it('spreads offset and blur evenly with linear easing', () => {
    const layers = buildShadows(settings());
    expect(layers.map((l) => l.y)).toEqual([10, 20, 30, 40]);
    expect(layers.map((l) => l.blur)).toEqual([15, 30, 45, 60]);
    expect(layers.map((l) => l.x)).toEqual([0, 0, 0, 0]);
  });
  it('keeps early shadows tight with ease in', () => {
    const layers = buildShadows(settings({ easing: 'in' }));
    expect(layers.map((l) => l.y)).toEqual([2.5, 10, 22.5, 40]);
    expect(layers.map((l) => l.blur)).toEqual([3.75, 15, 33.75, 60]);
  });
  it('throws the shadow away from the light', () => {
    const last = (angle: number) => {
      const layers = buildShadows(settings({ angle, distance: 100 }));
      return layers[layers.length - 1];
    };
    expect(last(0)).toMatchObject({ x: 0, y: 100 });
    expect(last(90)).toMatchObject({ x: -100, y: 0 });
    expect(last(180)).toMatchObject({ x: 0, y: -100 });
    expect(last(270)).toMatchObject({ x: 100, y: 0 });
    expect(last(315)).toMatchObject({ x: 70.71, y: 70.71 });
  });
  it('keeps every offset on the line of the angle, at the eased distance', () => {
    for (const angle of [0, 37, 135, 222, 315]) {
      const layers = buildShadows(settings({ angle, distance: 80, layers: 6, easing: 'inout' }));
      const a = (angle * Math.PI) / 180;
      layers.forEach((l, i) => {
        const d = 80 * ease((i + 1) / 6, 'inout');
        expect(l.x).toBeCloseTo(-Math.sin(a) * d, 1);
        expect(l.y).toBeCloseTo(Math.cos(a) * d, 1);
        expect(Math.hypot(l.x, l.y)).toBeCloseTo(d, 1);
      });
    }
  });
  it('never lets an alpha pass 1, whatever is asked', () => {
    for (const opacity of [0, 1, 20, 50, 99, 100, 250]) {
      for (const layers of [1, 3, 8]) {
        for (const easing of ['linear', 'in', 'out', 'inout'] as Easing[]) {
          for (const layer of buildShadows(settings({ opacity, layers, easing }))) {
            expect(layer.alpha).toBeGreaterThanOrEqual(0);
            expect(layer.alpha).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });
  it('makes the stack as dark as the opacity asks, however many layers there are', () => {
    for (const layers of [1, 2, 5, 8]) {
      for (const opacity of [10, 25, 60]) {
        expect(combinedAlpha(buildShadows(settings({ layers, opacity })))).toBeCloseTo(opacity / 100, 2);
      }
    }
    expect(buildShadows(settings({ layers: 1, opacity: 30 }))[0].alpha).toBe(0.3);
    expect(combinedAlpha(buildShadows(settings({ opacity: 0 })))).toBe(0);
    expect(combinedAlpha(buildShadows(settings({ opacity: 100 })))).toBe(1);
  });
  it('makes tight shadows stronger than wide ones', () => {
    const alphas = buildShadows(settings({ layers: 5 })).map((l) => l.alpha);
    for (let i = 1; i < alphas.length; i++) expect(alphas[i]).toBeLessThan(alphas[i - 1]);
  });
  it('scales spread and marks inner shadows', () => {
    const layers = buildShadows(settings({ spread: -8, inner: true, layers: 2 }));
    expect(layers.map((l) => l.spread)).toEqual([-4, -8]);
    expect(layers.every((l) => l.inner)).toBe(true);
  });
});

describe('CSS', () => {
  it('writes one shadow per line', () => {
    const layers = buildShadows(settings({ layers: 2, opacity: 30, color: '#12181F' }));
    expect(toCss(layers, '#12181F')).toBe(`box-shadow:\n  0 20px 30px 0 rgba(18, 24, 31, ${layers[0].alpha}),\n  0 40px 60px 0 rgba(18, 24, 31, ${layers[1].alpha});`);
  });
  it('marks inner shadows as inset and keeps negative values', () => {
    const css = cssShadows([{ x: -3.5, y: 2, blur: 4, spread: -1, alpha: 0.25, inner: true }], '#FF0000');
    expect(css).toEqual(['inset -3.5px 2px 4px -1px rgba(255, 0, 0, 0.25)']);
  });
  it('shrinks lengths for a preview but not the alpha', () => {
    expect(cssShadows([{ x: 10, y: 20, blur: 30, spread: 4, alpha: 0.4, inner: false }], '#000000', 0.5)).toEqual(['5px 10px 15px 2px rgba(0, 0, 0, 0.4)']);
  });
  it('handles an empty stack', () => {
    expect(toCss([], '#000000')).toBe('box-shadow: none;');
  });
});

describe('toEffects', () => {
  it('builds drop shadow effects with colours from 0 to 1', () => {
    const effects = toEffects([{ x: 1, y: 2, blur: 3, spread: 4, alpha: 0.5, inner: false }], '#FF8000');
    expect(effects).toEqual([{ type: 'DROP_SHADOW', color: { r: 1, g: 128 / 255, b: 0, a: 0.5 }, offset: { x: 1, y: 2 }, radius: 3, spread: 4, visible: true, blendMode: 'NORMAL' }]);
  });
  it('builds inner shadow effects', () => {
    expect(toEffects(buildShadows(settings({ inner: true })), '#000000').every((e) => e.type === 'INNER_SHADOW')).toBe(true);
  });
});

describe('white side, outline and even falloff', () => {
  it('mirrors the stack in white at the chosen strength', () => {
    const layers = buildShadows(settings({ layers: 2, angle: 315, highlight: 70 }));
    expect(layers.length).toBe(4);
    const [dark, light] = [layers.slice(0, 2), layers.slice(2)];
    light.forEach((l, i) => {
      expect(l).toMatchObject({ x: -dark[i].x, y: -dark[i].y, blur: dark[i].blur, light: true });
    });
    expect(Math.max(...light.map((l) => l.alpha))).toBeCloseTo(0.7, 3);
    expect(cssShadows(layers, '#102030')[3]).toContain('rgba(255, 255, 255');
    expect(toEffects(layers, '#102030')[3].color).toMatchObject({ r: 1, g: 1, b: 1 });
  });
  it('puts one thin shadow all the way round first', () => {
    const layers = buildShadows(settings({ edge: 12 }));
    expect(layers.length).toBe(5);
    expect(layers[0]).toEqual({ x: 0, y: 0, blur: 2, spread: 0, alpha: 0.12, inner: false });
  });
  it('never asks Figma for more than eight', () => {
    for (const o of [{ edge: 10 }, { highlight: 50 }, { edge: 10, highlight: 50 }]) expect(buildShadows(settings({ layers: 8, ...o })).length).toBeLessThanOrEqual(8);
  });
  it('gives every shadow of a block the full strength', () => {
    const layers = buildShadows(settings({ layers: 8, blur: 0, distance: 8, opacity: 100, easing: 'even' }));
    expect(layers.map((l) => l.alpha)).toEqual(Array(8).fill(1));
    expect(layers.map((l) => l.y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it('fits a shadow to its tile, enlarging small ones a little', () => {
    expect(tileScale(settings({ distance: 1, blur: 1 }))).toBe(2);
    expect(tileScale(settings({ distance: 60, blur: 100 }))).toBe(0.1);
    expect(tileScale(settings({ distance: 0, blur: 0 }))).toBe(1);
  });
});

describe('stored settings', () => {
  it('cleans stored settings', () => {
    expect(cleanSettings(null)).toEqual(DEFAULT_SHADOW);
    expect(cleanSettings({ layers: 99, distance: -5, blur: 'x', spread: 500, opacity: 50, angle: 400, color: 'blue', easing: 'bounce', inner: 1 })).toEqual({
      layers: 8,
      distance: 0,
      blur: 48,
      spread: 50,
      opacity: 50,
      angle: 359,
      color: '#12181F',
      easing: 'in',
      inner: false,
      highlight: 0,
      edge: 0,
      clay: 0,
    });
    expect(cleanSettings(settings({ highlight: 40, edge: 12, easing: 'even' }))).toEqual(settings({ highlight: 40, edge: 12, easing: 'even' }));
  });
  it('shrinks the preview only when the shadow does not fit', () => {
    expect(previewScale(settings({ distance: 10, blur: 20 }), 60)).toBe(1);
    expect(previewScale(settings({ distance: 100, blur: 20 }), 60)).toBe(0.5);
    expect(previewScale(settings({ distance: 100, blur: 100, inner: true }), 60)).toBe(1);
    expect(previewScale(settings({ distance: 0, blur: 0 }), 60)).toBe(1);
  });
});

describe('clay', () => {
  it('adds a dark and a lit shadow inside, on the right sides', () => {
    const layers = buildShadows(settings({ layers: 2, angle: 0, clay: 80 }));
    expect(layers).toHaveLength(4);
    const [dark, lit] = layers.slice(2);
    expect([dark.inner, lit.inner, lit.light]).toEqual([true, true, true]);
    // The light comes from above, so the lower edge is dark: that inner shadow is pushed up.
    expect(dark.y).toBeLessThan(0);
    expect(lit.y).toBe(-dark.y);
    expect(dark.x).toBe(0);
  });
  it('leaves room for eight in all, with an edge and a white side as well', () => {
    for (const extra of [{}, { edge: 20 }, { highlight: 50 }, { edge: 20, highlight: 50 }]) expect(buildShadows(settings({ layers: 8, clay: 50, ...extra })).length).toBeLessThanOrEqual(8);
  });
  it('is only for shadows that fall outside', () => {
    expect(buildShadows(settings({ layers: 3, inner: true, clay: 100 }))).toHaveLength(3);
  });
});

describe('a colour from the layer', () => {
  const picture = (parts: Array<[number[], number]>) => Uint8ClampedArray.from(parts.reduce<number[]>((all, [rgb, n]) => all.concat(...Array.from({ length: n }, () => rgb.concat(rgb.length === 3 ? 255 : []))), []));
  it('takes the vivid colour over a larger dull one, and makes it dark', () => {
    const hex = shadowColour(picture([[[190, 190, 194], 300], [[230, 80, 30], 100]]));
    const [r, g, b] = [1, 3, 5].map((i) => parseInt((hex || '').slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(g * 2);
    expect(g).toBeGreaterThan(b);
    expect(r).toBeLessThanOrEqual(112);
  });
  it('gives a dark grey for a grey picture and nothing for an empty one', () => {
    expect(shadowColour(picture([[[200, 200, 200], 50]]))).toBe('#707070');
    expect(shadowColour(picture([[[200, 0, 0, 0], 50]]))).toBeNull();
  });
});
