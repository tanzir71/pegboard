import { describe, expect, it } from 'vitest';
import { hexToRgb, type RGBA } from '@ofp/shared';
import {
  DEFAULT_CHOICE,
  DEFAULT_SCALES,
  allowsNumber,
  effectDistance,
  effectLabel,
  judgeNumber,
  mergeChoice,
  nearestColour,
  nearestEffect,
  nearestNumber,
  nearestStep,
  nearestType,
  onScale,
  parseScale,
  useFromName,
  type ColourToken,
  type EffectSpec,
  type NumberToken,
  type TypeToken,
} from './system';

const n = (name: string, value: number, scopes = ['ALL_SCOPES']): NumberToken => ({ ref: name, name, value, scopes });
const c = (name: string, hex: string, scopes = ['ALL_SCOPES'], kind: ColourToken['kind'] = 'variable'): ColourToken => ({ ref: name, name, kind, scopes, color: hexToRgb(hex) as RGBA });

describe('what a number variable is for', () => {
  it('reads the use off the name', () => {
    expect(useFromName('space/4')).toBe('space');
    expect(useFromName('Radius/md')).toBe('radius');
    expect(useFromName('type/line-height/body')).toBe('lineHeight');
    expect(useFromName('font-size/lg')).toBe('fontSize');
    expect(useFromName('icon size')).toBe('size');
    expect(useFromName('border-width')).toBe('stroke');
    expect(useFromName('z-index/modal')).toBe('other');
    expect(useFromName('400')).toBe(null);
  });

  it('lets a scope decide, and a name only when the scope is everything', () => {
    expect(allowsNumber(n('radius/8', 8), 'space')).toBe(false);
    expect(allowsNumber(n('radius/8', 8, ['GAP']), 'space')).toBe(true);
    expect(allowsNumber(n('8', 8), 'space')).toBe(true);
    expect(allowsNumber(n('space/8', 8, ['CORNER_RADIUS']), 'space')).toBe(false);
  });
});

describe('nearestNumber', () => {
  const tokens = [n('space/3', 12), n('space/4', 16), n('radius/lg', 16), n('all/16', 16), n('gap/16', 16, ['GAP'])];
  it('finds the same value and prefers the variable scoped to the use', () => {
    expect(nearestNumber(16, 'space', tokens)).toEqual({ token: tokens[4], exact: true });
  });
  it('finds the nearest when nothing is equal', () => {
    expect(nearestNumber(13, 'space', tokens)).toEqual({ token: tokens[0], exact: false });
    expect(nearestNumber(13, 'opacity', tokens.slice(0, 3))).toBe(null);
  });
});

describe('nearestColour', () => {
  const tokens = [c('bg/brand', '#0D99FF', ['ALL_FILLS']), c('text/brand', '#0D99FF', ['TEXT_FILL']), c('Brand/Blue', '#0D99FF', [], 'style'), c('text/muted', '#6B7280', ['TEXT_FILL']), c('overlay', '#00000080')];
  const blue = hexToRgb('#0D99FF')!;
  it('picks the token made for the use', () => {
    expect(nearestColour(blue, 1, 'text', tokens)!.token.name).toBe('bg/brand');
    expect(nearestColour(blue, 1, 'text', tokens.slice(1))!.token.name).toBe('text/brand');
    expect(nearestColour(blue, 1, 'stroke', tokens)!.token.name).toBe('Brand/Blue');
  });
  it('says when it is only near', () => {
    const near = nearestColour(hexToRgb('#6F7683')!, 1, 'text', tokens)!;
    expect(near.token.name).toBe('text/muted');
    expect(near.exact).toBe(false);
    expect(near.away).toBeGreaterThan(0);
    expect(near.away).toBeLessThan(3);
  });
  it('offers nothing far away, and a see-through token only for the same opacity', () => {
    expect(nearestColour(hexToRgb('#FF0000')!, 1, 'text', tokens)).toBe(null);
    const black = hexToRgb('#000000')!;
    expect(nearestColour(black, 1, 'frame', tokens)).toBe(null);
    expect(nearestColour(black, 128 / 255, 'frame', tokens)!.token.name).toBe('overlay');
  });
});

describe('scales', () => {
  it('reads steps and multiples', () => {
    expect(parseScale('2, 6 4n; nope')).toEqual({ steps: [2, 6], multiples: [4] });
    expect(parseScale('')).toEqual({ steps: [], multiples: [] });
  });
  it('knows what is on it and what is nearest', () => {
    const space = parseScale(DEFAULT_SCALES.space);
    expect([2, 6, 12, 100].every((v) => onScale(v, space))).toBe(true);
    expect([3, 10, 17].some((v) => onScale(v, space))).toBe(false);
    expect(nearestStep(17, space)).toBe(16);
    expect(nearestStep(10.4, space)).toBe(12);
    // Rounding 1 down to a multiple would make it 0, which removes the padding.
    expect(nearestStep(1, space)).toBe(2);
    expect(nearestStep(1, parseScale('8n'))).toBe(8);
  });
});

describe('judgeNumber', () => {
  const tokens = [n('space/3', 12), n('space/4', 16)];
  it('wants a variable when there are variables, unless equal values are allowed', () => {
    expect(judgeNumber(16, 'space', tokens, DEFAULT_CHOICE)).toEqual({ ok: false, to: { kind: 'variable', token: tokens[1], exact: true } });
    expect(judgeNumber(16, 'space', tokens, { strict: false, scales: {} })).toEqual({ ok: true });
    expect(judgeNumber(17, 'space', tokens, { strict: false, scales: {} })).toEqual({ ok: false, to: { kind: 'variable', token: tokens[1], exact: false } });
  });
  it('falls back to the scale, and leaves a kind with neither alone', () => {
    expect(judgeNumber(16, 'space', [], DEFAULT_CHOICE)).toEqual({ ok: true });
    expect(judgeNumber(17, 'space', [], DEFAULT_CHOICE)).toEqual({ ok: false, to: { kind: 'scale', value: 16 } });
    expect(judgeNumber(17, 'space', [], { strict: true, scales: { space: '5n' } })).toEqual({ ok: false, to: { kind: 'scale', value: 15 } });
    expect(judgeNumber(17, 'space', [], { strict: true, scales: { space: '' } })).toEqual({ ok: true });
    expect(judgeNumber(1.7, 'letterSpacing', [], DEFAULT_CHOICE)).toEqual({ ok: true });
    expect(judgeNumber(17, 'fontSize', [], DEFAULT_CHOICE, [17])).toEqual({ ok: true });
  });
});

describe('mergeChoice', () => {
  it('survives anything that was stored', () => {
    expect(mergeChoice(null)).toEqual(DEFAULT_CHOICE);
    expect(mergeChoice({ collections: ['a', 3], libraries: 'x', strict: false, scales: { space: '8n', radius: 4 } })).toEqual({ collections: ['a'], libraries: [], strict: false, scales: { space: '8n' } });
  });
});

describe('text styles and effects', () => {
  const style = (name: string, size: number, weight = 'Regular'): TypeToken => ({ ref: name, name, family: 'Inter', style: weight, size, lineHeight: '24px', letterSpacing: '0%' });
  const styles = [style('Body', 16), style('Body strong', 16, 'Semi Bold'), style('Title', 32, 'Semi Bold')];
  it('matches a text style by family, weight and size', () => {
    const spec = { family: 'Inter', style: 'Semi Bold', size: 16, lineHeight: '24px', letterSpacing: '0%' };
    expect(nearestType(spec, styles)).toEqual({ token: styles[1], exact: true });
    expect(nearestType({ ...spec, size: 15 }, styles)).toEqual({ token: styles[1], exact: false });
    expect(nearestType({ ...spec, family: 'Georgia' }, styles)).toBe(null);
    expect(nearestType({ ...spec, size: 80 }, styles)).toBe(null);
  });

  const shadow = (y: number, radius: number): EffectSpec => ({ type: 'DROP_SHADOW', radius, spread: 0, x: 0, y, color: { r: 0, g: 0, b: 0, a: 0.1 } });
  it('matches effects of the same kind', () => {
    const tokens = [
      { ref: 's', name: 'Shadow/Small', effects: [shadow(1, 2)] },
      { ref: 'm', name: 'Shadow/Medium', effects: [shadow(4, 12)] },
    ];
    expect(nearestEffect([shadow(4, 12)], tokens)).toEqual({ token: tokens[1], exact: true });
    expect(nearestEffect([shadow(4, 10)], tokens)).toEqual({ token: tokens[1], exact: false });
    expect(nearestEffect([{ ...shadow(0, 8), type: 'LAYER_BLUR' }], tokens)).toBe(null);
    expect(effectDistance([shadow(4, 12)], [shadow(4, 12), shadow(1, 2)])).toBe(null);
    expect(effectLabel([shadow(4, 12)])).toBe('Drop shadow 0 4 12');
    expect(effectLabel([shadow(4, 12), shadow(1, 2)])).toBe('2 effects');
  });
});
