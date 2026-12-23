import { describe, expect, it } from 'vitest';
import { parseColor } from './colorparse';
import { evaluate, parseExpr, type ExprValue } from './expr';
import { buildStyle, gradientFromCss, gradientTransform, pickFontStyle, readBorder, readStyle, shadowCss, shadowFromCss, toLineHeight, type EffectSpec, type ParsedStyle, type StyleContext, type TextSpec } from './stylespec';

const REFS: Record<string, ExprValue> = {
  'font.body': { kind: 'string', value: 'Geist' },
  'size.lg': { kind: 'number', value: 24, unit: 'px' },
  'weight.bold': { kind: 'number', value: 700, unit: '' },
  'color.shadow': { kind: 'color', color: parseColor('#11223380')! },
};
const ctx: StyleContext = {
  work: (text) => evaluate(parseExpr(text), (ref) => REFS[ref] || null),
  variable: (text) => {
    const m = /^\{([^{}]+)\}$/.exec(text);
    return m && REFS[m[1]] ? { collection: 'Tokens', name: m[1].replace('.', '/') } : null;
  },
  style: () => null,
};

describe('composite tokens', () => {
  it('turns typography into a text style bound to its references', () => {
    const parsed = readStyle('typography', { fontFamily: '{font.body}', fontWeight: '{weight.bold}', fontSize: '{size.lg}', lineHeight: '150%', letterSpacing: '-0.02em', textCase: 'uppercase' }) as ParsedStyle;
    const spec = buildStyle('type/title', 'Titles', parsed, ctx) as TextSpec;
    expect(spec).toMatchObject({
      kind: 'text',
      name: 'type/title',
      family: 'Geist',
      style: '',
      weight: 700,
      size: 24,
      lineHeight: { unit: 'PERCENT', value: 150 },
      letterSpacing: { unit: 'PERCENT', value: -2 },
      textCase: 'UPPER',
    });
    expect(spec.bind).toEqual({ fontFamily: { collection: 'Tokens', name: 'font/body' }, fontWeight: { collection: 'Tokens', name: 'weight/bold' }, fontSize: { collection: 'Tokens', name: 'size/lg' } });
  });
  it('works a formula inside a style out and does not bind it', () => {
    const spec = buildStyle('t', '', readStyle('typography', { fontFamily: 'Geist, sans-serif', fontWeight: 'Semi Bold', fontSize: '{size.lg} / 2', lineHeight: 1.5 }) as ParsedStyle, ctx) as TextSpec;
    expect(spec).toMatchObject({ family: 'Geist', style: 'Semi Bold', weight: 600, size: 12, lineHeight: { unit: 'PERCENT', value: 150 }, bind: {} });
  });
  it('reads shadows as an object, a list and CSS', () => {
    const list = readStyle('boxshadow', [
      { x: 0, y: '1px', blur: 2, spread: 0, color: '{color.shadow}', type: 'dropShadow' },
      { x: 0, y: 0, blur: 4, spread: '1px', color: '#fff', type: 'innerShadow' },
    ]) as ParsedStyle;
    const spec = buildStyle('s', '', list, ctx) as EffectSpec;
    expect(spec.shadows.map((s) => [s.inner, s.y, s.blur, s.spread])).toEqual([[false, 1, 2, 0], [true, 0, 4, 1]]);
    expect(spec.shadows[0].bind).toEqual({ color: { collection: 'Tokens', name: 'color/shadow' } });
    expect(shadowFromCss('0 1px 2px rgb(0 0 0 / 0.05), inset 0 0 0 1px var(--ring)')).toEqual([
      { inner: false, x: '0', y: '1px', blur: '2px', spread: '0', color: 'rgb(0 0 0 / 0.05)' },
      { inner: true, x: '0', y: '0', blur: '0', spread: '1px', color: 'var(--ring)' },
    ]);
    expect(shadowFromCss('none')).toBeNull();
    expect(shadowCss(spec.shadows)).toBe('0px 1px 2px 0px rgba(17, 34, 51, 0.502), inset 0px 0px 4px 1px rgba(255, 255, 255, 1)');
  });
  it('reads gradients and borders', () => {
    expect(gradientFromCss('linear-gradient(to right, {a}, rgb(0, 0, 0) 80%)')).toEqual({ kind: 'paint', type: 'linear', angle: 90, stops: [{ color: '{a}', position: '0%' }, { color: 'rgb(0, 0, 0)', position: '80%' }] });
    expect(gradientFromCss('radial-gradient(circle at top, #fff, #000)')).toMatchObject({ type: 'radial', stops: [{ color: '#fff' }, { color: '#000' }] });
    expect(gradientFromCss('#fff')).toBeNull();
    expect(readBorder({ color: '{line}', width: { value: 2, unit: 'px' }, style: 'solid' })).toEqual({ color: '{line}', width: '2px' });
  });
  it('says why a composite cannot be read', () => {
    expect(readStyle('typography', {})).toBe('Has neither a font nor a size');
    expect(() => buildStyle('x', '', { kind: 'same', ref: 'gone' }, ctx)).toThrow('Points to gone, which is not a style in this import');
    expect(() => buildStyle('x', '', readStyle('typography', { fontFamily: 'Geist', fontSize: '2em' }) as ParsedStyle, ctx)).toThrow('Has a font size in "em", which has no fixed pixel value');
  });
  it('tells a multiple from pixels in a line height', () => {
    expect(toLineHeight({ value: 1.4, unit: '' })).toEqual({ unit: 'PERCENT', value: 140 });
    expect(toLineHeight({ value: 24, unit: '' })).toEqual({ unit: 'PIXELS', value: 24 });
  });
  it('finds the closest font style a family has', () => {
    const styles = ['Thin', 'Regular', 'Medium', 'SemiBold', 'Bold', 'Bold Italic'];
    expect(pickFontStyle(styles, 'Semi Bold', 600)).toBe('SemiBold');
    expect(pickFontStyle(styles, '', 700)).toBe('Bold');
    expect(pickFontStyle(['Regular', 'Bold'], '', 600)).toBe('Bold');
    expect(pickFontStyle(styles, 'Black Italic', 900)).toBe('Bold Italic');
    expect(pickFontStyle([], '', 400)).toBeNull();
  });
  it('turns a CSS angle into a gradient matrix', () => {
    expect(gradientTransform(90)).toEqual([[1, 0, 0], [0, 1, 0]]);
    const down = gradientTransform(180);
    // The top middle of the layer is the start of the gradient, the bottom middle its end.
    const at = (m: number[][], x: number, y: number) => m[0][0] * x + m[0][1] * y + m[0][2];
    expect(at(down, 0.5, 0)).toBeCloseTo(0);
    expect(at(down, 0.5, 1)).toBeCloseTo(1);
    expect(at(gradientTransform(45), 0, 1)).toBeCloseTo(0);
    expect(at(gradientTransform(45), 1, 0)).toBeCloseTo(1);
  });
});
