import { rgbToHex } from '@ofp/shared';
import { describe, expect, it } from 'vitest';
import { parseColor } from './colorparse';
import { applyModifier, evaluate, ExprError, formulaText, parseExpr, refsIn, type ExprValue } from './expr';

const REFS: Record<string, ExprValue> = {
  'space.base': { kind: 'number', value: 4, unit: '' },
  'size.lg': { kind: 'number', value: 24, unit: 'px' },
  'color.brand': { kind: 'color', color: parseColor('#6A4366')! },
  'font.body': { kind: 'string', value: 'Geist' },
  '--gap': { kind: 'number', value: 8, unit: '' },
  'my-gap': { kind: 'number', value: 10, unit: '' },
};
const run = (text: string): string | number | boolean => {
  const v = evaluate(parseExpr(text), (ref) => REFS[ref] || null);
  if (v.kind === 'color') return rgbToHex(v.color);
  if (v.kind === 'number') return v.unit === '' || v.unit === 'px' ? Math.round(v.value * 1e6) / 1e6 : `${v.value}${v.unit}`;
  return v.value;
};
const why = (text: string): string => {
  try {
    run(text);
  } catch (err) {
    if (err instanceof ExprError) return err.message;
    throw err;
  }
  return 'worked';
};

describe('expressions', () => {
  it('does sums in the usual order', () => {
    expect(run('{space.base} * 2')).toBe(8);
    expect(run('{size.lg} + 4px')).toBe(28);
    expect(run('2 + 3 * 4 - 6 / 2')).toBe(11);
    expect(run('(2 + 3) * 4')).toBe(20);
    expect(run('-{space.base} + 10')).toBe(6);
    expect(run('10 - -2')).toBe(12);
    expect(run('2 ^ 3 ^ 2')).toBe(512);
    expect(run('{space.base}*{space.base}')).toBe(16);
    expect(run('1.5rem - 4px')).toBe(20);
  });
  it('keeps units and turns percentages into shares', () => {
    expect(run('{size.lg} * 150%')).toBe(36);
    expect(run('50% * 2')).toBe('100%');
    expect(run('2em * 2')).toBe('4em');
    expect(why('2em + 4px')).toBe('Adds em and px, which do not mix');
  });
  it('knows the maths functions', () => {
    expect(run('round({size.lg} / 5)')).toBe(5);
    expect(run('round(23, 4)')).toBe(24);
    expect(run('floor(7.9)')).toBe(7);
    expect(run('ceil(7.1)')).toBe(8);
    expect(run('min(4, {space.base}, 3)')).toBe(3);
    expect(run('max(4px, 1rem)')).toBe(16);
    expect(run('clamp(16, 40, 32)')).toBe(32);
    expect(run('roundTo(10 / 3, 2)')).toBe(3.33);
    expect(run('pow(2, 5) + sqrt(16) + abs(-1)')).toBe(37);
  });
  it('reads CSS: var() with and without a fallback, calc() and $names', () => {
    expect(run('calc(var(--gap) * 2)')).toBe(16);
    expect(run('calc(1rem + 2px)')).toBe(18);
    expect(run('var(--nope, 12px) + 1')).toBe(13);
    expect(run('$space.base * 3')).toBe(12);
    expect(run('$my-gap - 1')).toBe(9);
    expect(why('var(--nope) + 1')).toBe('Points to --nope, which is not in the import or the file');
  });
  it('changes colours', () => {
    expect(run('rgba({color.brand}, 0.5)')).toBe('#6A436680');
    expect(run('rgba({color.brand}, 50%)')).toBe('#6A436680');
    expect(run('rgba(106, 67, 102, 0.5)')).toBe('#6A436680');
    expect(run('rgb(106 67 102 / 0.5)')).toBe('#6A436680');
    expect(run('hsla({color.brand}, 0.1)')).toBe('#6A43661A');
    expect(run('alpha(#FFFFFF, 20%)')).toBe('#FFFFFF33');
    expect(run('lighten(#808080, 1)')).toBe('#FFFFFF');
    expect(run('darken({color.brand}, 100%)')).toBe('#000000');
    expect(run('color-mix(in srgb, #000000, #ffffff)')).toBe('#808080');
    expect(run('color-mix(in srgb, #000000 25%, #ffffff)')).toBe('#BFBFBF');
    expect(run('color-mix(in srgb, {color.brand} 50%, transparent)')).toMatch(/80$/);
  });
  it('says what is wrong instead of guessing', () => {
    expect(why('{space.base} / 0')).toBe('Divides by zero');
    expect(why('(2 + 3')).toBe('Has a bracket that is never closed');
    expect(why('2 3')).toBe('Has two values with nothing between them');
    expect(why('{color.brand} * 2')).toBe('Uses a colour value where "*" needs a number');
    expect(why('launch(3)')).toBe('Uses launch(), which this tool does not know');
    expect(why('constructor')).toBe('Has the word "constructor" in it, which this tool cannot work out');
    expect(why('pow(2)')).toBe('Gives pow() the wrong number of values');
    expect(why('{nope} * 2')).toBe('Points to nope, which is not in the import or the file');
    expect(why('4 * ; 2')).toBe('Has ";" in it, which is not part of a formula');
    expect(why('')).toBe('Is empty');
    expect(why('('.repeat(200))).toBe('Is nested too deeply');
  });
  it('never reaches anything outside the formula', () => {
    for (const text of ['globalThis', 'toString()', '__proto__', 'constructor("x")()', '[].x', 'a=>1']) expect(why(text)).not.toBe('worked');
  });
  it('lists references once', () => {
    expect(refsIn(parseExpr('round(({a} + {b.c}) / {a}) + var(--x, {d})'))).toEqual(['a', 'b.c', '--x', 'd']);
  });
  it('applies the modifiers token files keep beside a value', () => {
    const work = (text: string) => evaluate(parseExpr(text), (ref) => REFS[ref] || null);
    const hex = (v: ExprValue) => (v.kind === 'color' ? rgbToHex(v.color) : '');
    const brand = REFS['color.brand'];
    expect(hex(applyModifier(brand, { type: 'alpha', amount: '0.5', space: 'lch' }, work))).toBe('#6A436680');
    expect(hex(applyModifier(brand, { type: 'mix', amount: '1', space: 'srgb', color: '#112233' }, work))).toBe('#112233');
    expect(hex(applyModifier(brand, { type: 'lighten', amount: '0', space: 'hsl' }, work))).toBe('#6A4366');
    expect(formulaText('{color.brand}', { type: 'lighten', amount: '0.2', space: 'lch' })).toBe('{color.brand} · lighten 20%');
  });
});
