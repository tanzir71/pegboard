import { describe, expect, it } from 'vitest';
import {
  availableTraits,
  byCost,
  describeTrait,
  effectKey,
  effectKeys,
  matches,
  namePattern,
  paintSig,
  paintSigs,
  sameColor,
  sameNumbers,
  samePaints,
  sameTrait,
  swatchOf,
  to8,
  type PaintSig,
  type Traits,
} from './similar';

const rgba = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a });
const solid = (r: number, g: number, b: number, a = 1): PaintSig => ({ kind: 'solid', color: rgba(r, g, b, a) });

describe('colour comparison', () => {
  it('rounds channels to 8 bits', () => {
    expect(to8(0)).toBe(0);
    expect(to8(1)).toBe(255);
    expect(to8(0.5)).toBe(128);
    expect(to8(1.4)).toBe(255);
    expect(to8(-0.2)).toBe(0);
  });

  it('treats colours that round to the same bytes as equal', () => {
    // 106/255 and a float a hair away both show as #6A in Figma.
    expect(sameColor(rgba(106 / 255, 67 / 255, 102 / 255), rgba(0.4158, 0.2629, 0.3998))).toBe(true);
    expect(sameColor(rgba(106 / 255, 67 / 255, 102 / 255), rgba(107 / 255, 67 / 255, 102 / 255))).toBe(false);
  });

  it('compares alpha too', () => {
    expect(sameColor(rgba(1, 0, 0, 1), rgba(1, 0, 0, 0.5))).toBe(false);
    expect(sameColor(rgba(1, 0, 0, 0.5), rgba(1, 0, 0, 0.501))).toBe(true);
  });

  it('widens with tolerance', () => {
    const a = rgba(100 / 255, 100 / 255, 100 / 255);
    const b = rgba(105 / 255, 100 / 255, 96 / 255);
    expect(sameColor(a, b, 0)).toBe(false);
    expect(sameColor(a, b, 1)).toBe(false); // 1% of 255 rounds to 3 steps
    expect(sameColor(a, b, 2)).toBe(true); // 2% is 5 steps
  });
});

describe('paints', () => {
  it('folds paint opacity into alpha and drops paints that draw nothing', () => {
    expect(paintSig({ type: 'SOLID', color: { r: 1, g: 0, b: 0 }, opacity: 0.5 })).toEqual(solid(1, 0, 0, 0.5));
    expect(paintSig({ type: 'SOLID', color: { r: 1, g: 0, b: 0 }, visible: false })).toBeNull();
    expect(paintSig({ type: 'SOLID', color: { r: 1, g: 0, b: 0 }, opacity: 0 })).toBeNull();
    expect(paintSigs([{ type: 'SOLID', color: { r: 0, g: 0, b: 0 }, visible: false }, { type: 'SOLID', color: { r: 1, g: 1, b: 1 } }])).toEqual([solid(1, 1, 1)]);
  });

  it('keys gradients by their stops and images by their hash', () => {
    const stops = [
      { position: 0, color: rgba(1, 0, 0) },
      { position: 1, color: rgba(0, 0, 1) },
    ];
    expect(paintSig({ type: 'GRADIENT_LINEAR', gradientStops: stops })).toEqual({ kind: 'other', type: 'GRADIENT_LINEAR', key: '255|0:#FF0000,100:#0000FF' });
    expect(paintSig({ type: 'IMAGE', imageHash: 'abc', scaleMode: 'FILL', opacity: 0.5 })).toEqual({ kind: 'other', type: 'IMAGE', key: '128|abc:FILL' });
  });

  it('compares stacks in order', () => {
    expect(samePaints([solid(1, 0, 0)], [solid(1, 0, 0)])).toBe(true);
    expect(samePaints([solid(1, 0, 0)], [solid(1, 0, 0), solid(0, 0, 0)])).toBe(false);
    expect(samePaints([], [])).toBe(true);
    expect(samePaints([solid(1, 0, 0)], [{ kind: 'other', type: 'IMAGE', key: 'x' }])).toBe(false);
    expect(samePaints([{ kind: 'other', type: 'IMAGE', key: 'x' }], [{ kind: 'other', type: 'IMAGE', key: 'y' }])).toBe(false);
  });
});

describe('effects', () => {
  const shadow = { type: 'DROP_SHADOW', visible: true, color: rgba(0, 0, 0, 0.25), offset: { x: 0, y: 4 }, radius: 8, spread: 0, blendMode: 'NORMAL' };

  it('builds a stable key from the settings', () => {
    expect(effectKey(shadow)).toBe('DROP_SHADOW blendMode=NORMAL color=#00000040 offset=x=0 y=4 radius=8 spread=0');
    // Key order and float noise do not matter.
    const same = { radius: 8.001, type: 'DROP_SHADOW', spread: 0, offset: { y: 4, x: 0 }, blendMode: 'NORMAL', color: rgba(0, 0, 0, 0.2501), visible: true };
    expect(effectKey(same)).toBe(effectKey(shadow));
    expect(effectKey({ ...shadow, radius: 12 })).not.toBe(effectKey(shadow));
  });

  it('leaves hidden effects out', () => {
    expect(effectKey({ ...shadow, visible: false })).toBeNull();
    expect(effectKeys([{ ...shadow, visible: false }, { type: 'LAYER_BLUR', radius: 4 }])).toEqual(['LAYER_BLUR radius=4']);
  });
});

describe('numbers and names', () => {
  it('compares one value with four', () => {
    expect(sameNumbers([8], [8, 8, 8, 8])).toBe(true);
    expect(sameNumbers([8], [8, 8, 0, 0])).toBe(false);
    expect(sameNumbers([8.004], [8])).toBe(true);
    expect(sameNumbers([320, 48], [320, 48.5])).toBe(false);
    expect(sameNumbers([320, 48], [320, 48, 1, 1])).toBe(false);
  });

  it('replaces digit runs in names', () => {
    expect(namePattern('Card / 01 / Pricing')).toBe('Card / # / Pricing');
    expect(namePattern('Frame 2041')).toBe('Frame #');
    expect(namePattern('  Frame   7 ')).toBe('Frame #');
    expect(namePattern('Title')).toBe('Title');
  });
});

describe('sameTrait and matches', () => {
  const ref: Traits = {
    type: 'TEXT',
    fill: [solid(0.29, 0.32, 0.37)],
    stroke: [],
    strokeWeight: [0],
    opacity: 1,
    effects: [],
    fontFamily: 'Inter',
    fontSize: 14,
    textStyle: 'S:body,',
    fillStyle: '',
    size: [120, 20],
    name: 'Label 3',
  };

  it('matches the same layer on every property it has', () => {
    expect(matches(ref, ref, availableTraits(ref))).toBe(true);
  });

  it('needs every ticked property to agree', () => {
    const other: Traits = { ...ref, fontSize: 16, name: 'Label 12' };
    expect(matches(ref, other, ['type', 'fill', 'fontFamily', 'name'])).toBe(true);
    expect(matches(ref, other, ['type', 'fontSize'])).toBe(false);
    expect(matches(ref, other, [])).toBe(false);
  });

  it('never matches a property the other layer lacks', () => {
    const rect: Traits = { type: 'RECTANGLE', fill: ref.fill, radius: [0], opacity: 1 };
    expect(sameTrait('fill', ref, rect)).toBe(true);
    expect(sameTrait('fontFamily', ref, rect)).toBe(false);
    expect(sameTrait('radius', ref, rect)).toBe(false);
    expect(sameTrait('component', ref, rect)).toBe(false);
  });

  it('compares opacity by whole percent and styles by id', () => {
    expect(sameTrait('opacity', { opacity: 0.5 }, { opacity: 0.504 })).toBe(true);
    expect(sameTrait('opacity', { opacity: 0.5 }, { opacity: 0.51 })).toBe(false);
    expect(sameTrait('textStyle', { textStyle: '' }, { textStyle: '' })).toBe(true);
    expect(sameTrait('textStyle', { textStyle: 'S:a,' }, { textStyle: 'S:b,' })).toBe(false);
    expect(sameTrait('component', { component: '1:2' }, { component: '1:2' })).toBe(true);
  });

  it('passes tolerance on to fills', () => {
    const near: Traits = { fill: [solid(0.3, 0.32, 0.37)] };
    expect(sameTrait('fill', ref, near, 0)).toBe(false);
    expect(sameTrait('fill', ref, near, 2)).toBe(true);
  });

  it('lists what a layer has and orders checks by cost', () => {
    expect(availableTraits({ type: 'RECTANGLE', radius: [4], name: 'Box' })).toEqual(['type', 'radius', 'name']);
    expect(byCost(['fill', 'component', 'type', 'name'])).toEqual(['type', 'name', 'fill', 'component']);
  });
});

describe('describeTrait', () => {
  it('writes each value the way the panel shows it', () => {
    const t: Traits = {
      type: 'COMPONENT_SET',
      fill: [solid(106 / 255, 67 / 255, 102 / 255)],
      stroke: [],
      strokeWeight: [1, 0, 1, 0],
      radius: [8],
      opacity: 0.4,
      effects: ['DROP_SHADOW radius=8'],
      fontFamily: 'Geist',
      fontSize: 13.5,
      textStyle: 'S:1,',
      fillStyle: '',
      component: '4:2',
      size: [320, 48.25],
      name: 'Card 04',
    };
    expect(describeTrait('type', t)).toBe('Component set');
    expect(describeTrait('fill', t)).toBe('#6A4366');
    expect(describeTrait('stroke', t)).toBe('None');
    expect(describeTrait('strokeWeight', t)).toBe('1, 0, 1, 0');
    expect(describeTrait('strokeWeight', { strokeWeight: [0] })).toBe('None');
    expect(describeTrait('radius', t)).toBe('8');
    expect(describeTrait('opacity', t)).toBe('40%');
    expect(describeTrait('effects', t)).toBe('Drop shadow');
    expect(describeTrait('effects', { effects: ['A', 'B'] })).toBe('2 effects');
    expect(describeTrait('fontFamily', t)).toBe('Geist');
    expect(describeTrait('fontSize', t)).toBe('13.5');
    expect(describeTrait('textStyle', t, { textStyle: 'Body / muted' })).toBe('Body / muted');
    expect(describeTrait('fillStyle', t)).toBe('None');
    expect(describeTrait('component', t, { component: 'Button / Primary' })).toBe('Button / Primary');
    expect(describeTrait('size', t)).toBe('320 × 48.25');
    expect(describeTrait('name', t)).toBe('Card #');
  });

  it('names paints that are not one solid colour', () => {
    expect(describeTrait('fill', { fill: [{ kind: 'other', type: 'GRADIENT_LINEAR', key: '' }] })).toBe('Linear gradient');
    expect(describeTrait('fill', { fill: [solid(0, 0, 0), solid(1, 1, 1)] })).toBe('2 fills');
    expect(describeTrait('fill', { fill: [solid(1, 0, 0, 0.5)] })).toBe('#FF000080');
  });

  it('gives a swatch only for one solid colour', () => {
    expect(swatchOf('fill', { fill: [solid(1, 0, 0)] })).toBe('#FF0000');
    expect(swatchOf('fill', { fill: [solid(1, 0, 0, 0.5)] })).toBe('rgba(255, 0, 0, 0.5)');
    expect(swatchOf('fill', { fill: [] })).toBeNull();
    expect(swatchOf('type', { type: 'TEXT' })).toBeNull();
  });
});

describe('size tolerance, font style and text', () => {
  it('lets sizes, weights, radii and font sizes differ by a few pixels', () => {
    const a: Traits = { size: [100, 40], radius: [8], strokeWeight: [1], fontSize: 13 };
    const b: Traits = { size: [103, 38], radius: [6], strokeWeight: [2], fontSize: 15 };
    for (const key of ['size', 'radius', 'strokeWeight', 'fontSize'] as const) {
      expect(sameTrait(key, a, b)).toBe(false);
      expect(sameTrait(key, a, b, 0, 3)).toBe(true);
    }
    expect(sameTrait('size', a, { size: [104, 40] }, 0, 3)).toBe(false);
  });
  it('compares text without capitals and extra spaces', () => {
    expect(sameTrait('text', { text: 'Buy  now ' }, { text: 'buy now' })).toBe(true);
    expect(sameTrait('text', { text: 'Buy now' }, {})).toBe(false);
    expect(sameTrait('fontStyle', { fontStyle: 'Bold' }, { fontStyle: 'Bold Italic' })).toBe(false);
    expect(describeTrait('fontStyle', { fontStyle: 'Bold Italic' })).toBe('Bold Italic');
  });
});
