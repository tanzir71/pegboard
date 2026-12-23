import { describe, expect, it } from 'vitest';
import { hexToRgb } from '@ofp/shared';
import { channelDistance, matchColor, matchNumber, scopeAllowsColor, scopeAllowsNumber, type ColorCandidate, type NumberCandidate } from './match';

const rgb = (hex: string) => {
  const c = hexToRgb(hex);
  if (!c) throw new Error(`Bad hex ${hex}`);
  return { r: c.r, g: c.g, b: c.b };
};
const cc = (id: string, hex: string, scopes: string[] = ['ALL_SCOPES'], a = 1): ColorCandidate => ({ id, name: id, color: { ...rgb(hex), a }, scopes });
const nc = (name: string, value: number, scopes: string[] = ['ALL_SCOPES']): NumberCandidate => ({ id: name, name, value, scopes });

describe('scopeAllowsColor', () => {
  it('follows the scopes Figma offers in its own picker', () => {
    expect(scopeAllowsColor(['ALL_SCOPES'], 'stroke')).toBe(true);
    expect(scopeAllowsColor(['ALL_FILLS'], 'text')).toBe(true);
    expect(scopeAllowsColor(['ALL_FILLS'], 'stroke')).toBe(false);
    expect(scopeAllowsColor(['TEXT_FILL'], 'text')).toBe(true);
    expect(scopeAllowsColor(['TEXT_FILL'], 'frame')).toBe(false);
    expect(scopeAllowsColor(['FRAME_FILL', 'SHAPE_FILL'], 'shape')).toBe(true);
    expect(scopeAllowsColor(['STROKE_COLOR'], 'stroke')).toBe(true);
    expect(scopeAllowsColor(['EFFECT_COLOR'], 'frame')).toBe(false);
    expect(scopeAllowsColor([], 'frame')).toBe(false);
  });
});

describe('scopeAllowsNumber', () => {
  it('accepts the property the variable is scoped to', () => {
    expect(scopeAllowsNumber(['CORNER_RADIUS'], 'radius', 'x')).toBe(true);
    expect(scopeAllowsNumber(['GAP'], 'gap', 'x')).toBe(true);
    expect(scopeAllowsNumber(['GAP'], 'padding', 'x')).toBe(true);
    expect(scopeAllowsNumber(['GAP'], 'radius', 'radius/md')).toBe(false);
    expect(scopeAllowsNumber(['FONT_SIZE'], 'padding', 'x')).toBe(false);
    expect(scopeAllowsNumber([], 'gap', 'space/4')).toBe(false);
  });
  it('holds back an unscoped variable whose name says it is for something else', () => {
    expect(scopeAllowsNumber(['ALL_SCOPES'], 'padding', 'font-size/base')).toBe(false);
    expect(scopeAllowsNumber(['ALL_SCOPES'], 'radius', 'space/4')).toBe(false);
    expect(scopeAllowsNumber(['ALL_SCOPES'], 'gap', 'space/4')).toBe(true);
    expect(scopeAllowsNumber(['ALL_SCOPES'], 'radius', 'radius/md')).toBe(true);
    expect(scopeAllowsNumber(['ALL_SCOPES'], 'radius', 'size/16')).toBe(false);
    expect(scopeAllowsNumber(['ALL_SCOPES'], 'padding', 'unit/4')).toBe(true);
  });
});

describe('channelDistance', () => {
  it('is the largest gap on one channel, in steps of 255', () => {
    expect(channelDistance(rgb('#6A4366'), rgb('#6A4366'))).toBe(0);
    expect(channelDistance(rgb('#6A4366'), rgb('#6B4364'))).toBe(2);
    expect(channelDistance(rgb('#000000'), rgb('#FFFFFF'))).toBe(255);
    // Float noise well inside one step of 255 is no distance at all.
    expect(channelDistance({ r: 0.4, g: 0.4, b: 0.4 }, { r: 0.4001, g: 0.3999, b: 0.4 })).toBe(0);
  });
});

describe('matchColor', () => {
  const plum = cc('accent/signal', '#6A4366');
  const ink = cc('text/primary', '#12181F', ['TEXT_FILL']);
  const inkBorder = cc('border/strong', '#12181F', ['STROKE_COLOR']);
  const inkAny = cc('ink', '#12181F');
  const veil = cc('overlay/veil', '#000000', ['ALL_SCOPES'], 0.5);
  const all = [plum, ink, inkBorder, inkAny, veil];

  it('finds the variable with the same hex code', () => {
    const match = matchColor(rgb('#6A4366'), 1, 'frame', all, 0);
    expect(match).toMatchObject({ candidate: plum, distance: 0, foldOpacity: false, alike: 0 });
    expect(matchColor(rgb('#6A4367'), 1, 'frame', all, 0)).toBeNull();
  });
  it('accepts a near colour only inside the tolerance and prefers the closest', () => {
    expect(matchColor(rgb('#6C4366'), 1, 'frame', all, 1)).toBeNull();
    expect(matchColor(rgb('#6C4366'), 1, 'frame', all, 2)).toMatchObject({ candidate: plum, distance: 2 });
    const near = cc('near', '#6B4366');
    expect(matchColor(rgb('#6C4366'), 1, 'frame', [plum, near], 4)).toMatchObject({ candidate: near, distance: 1 });
  });
  it('prefers the variable scoped to this kind of paint', () => {
    expect(matchColor(rgb('#12181F'), 1, 'text', all, 0)).toMatchObject({ candidate: ink, alike: 0 });
    expect(matchColor(rgb('#12181F'), 1, 'stroke', all, 0)).toMatchObject({ candidate: inkBorder });
    expect(matchColor(rgb('#12181F'), 1, 'shape', all, 0)).toMatchObject({ candidate: inkAny });
  });
  it('never offers a variable whose scope excludes the paint', () => {
    expect(matchColor(rgb('#12181F'), 1, 'frame', [ink, inkBorder], 0)).toBeNull();
  });
  it('counts other variables that match equally well', () => {
    const twin = cc('ink/2', '#12181F');
    expect(matchColor(rgb('#12181F'), 1, 'shape', [inkAny, twin, ink], 0)).toMatchObject({ candidate: inkAny, alike: 1 });
  });
  it('leaves the opacity of a paint alone when the variable is opaque', () => {
    expect(matchColor(rgb('#6A4366'), 0.3, 'frame', all, 0)).toMatchObject({ candidate: plum, foldOpacity: false });
  });
  it('matches a translucent variable only to a paint with the same opacity', () => {
    expect(matchColor(rgb('#000000'), 0.5, 'frame', all, 0)).toMatchObject({ candidate: veil, foldOpacity: true });
    expect(matchColor(rgb('#000000'), 1, 'frame', all, 0)).toBeNull();
    expect(matchColor(rgb('#000000'), 0.52, 'frame', all, 0)).toBeNull();
    expect(matchColor(rgb('#000000'), 0.52, 'frame', all, 8)).toMatchObject({ candidate: veil });
  });
  it('returns null with no candidates', () => {
    expect(matchColor(rgb('#000000'), 1, 'frame', [], 10)).toBeNull();
  });
});

describe('matchNumber', () => {
  const all = [nc('space/4', 16, ['GAP']), nc('radius/lg', 16, ['CORNER_RADIUS']), nc('font-size/base', 16), nc('unit', 8), nc('space/2', 8), nc('zero', 0, ['GAP'])];

  it('finds the variable with the same value for the property', () => {
    expect(matchNumber(16, 'gap', all)).toMatchObject({ candidate: { name: 'space/4' }, alike: 0 });
    expect(matchNumber(16, 'padding', all)).toMatchObject({ candidate: { name: 'space/4' } });
    expect(matchNumber(16, 'radius', all)).toMatchObject({ candidate: { name: 'radius/lg' } });
    expect(matchNumber(12, 'gap', all)).toBeNull();
  });
  it('does not offer a font size for spacing', () => {
    expect(matchNumber(16, 'gap', [nc('font-size/base', 16)])).toBeNull();
  });
  it('prefers the name that says what the number is for', () => {
    expect(matchNumber(8, 'gap', all)).toMatchObject({ candidate: { name: 'space/2' }, alike: 0 });
    expect(matchNumber(8, 'radius', all)).toMatchObject({ candidate: { name: 'unit' } });
  });
  it('counts equally good matches', () => {
    expect(matchNumber(4, 'gap', [nc('a', 4, ['GAP']), nc('b', 4, ['GAP'])])).toMatchObject({ candidate: { name: 'a' }, alike: 1 });
  });
  it('never matches zero or a negative number', () => {
    expect(matchNumber(0, 'gap', all)).toBeNull();
    expect(matchNumber(-8, 'gap', [nc('neg', -8, ['GAP'])])).toBeNull();
  });
  it('treats float noise as equal', () => {
    expect(matchNumber(16.00001, 'gap', all)).toMatchObject({ candidate: { name: 'space/4' } });
    expect(matchNumber(16.01, 'gap', all)).toBeNull();
  });
});
