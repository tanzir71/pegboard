import { describe, expect, it } from 'vitest';
import { col, n, sampleFile, v } from '../testing/sample';
import { stylesFromVariables, textRole } from './fromvars';

const str = (value: string) => ({ kind: 'string' as const, value });

describe('styles from variables', () => {
  it('makes a bound colour style of every colour, aliases included', () => {
    const { paint, text, effect } = stylesFromVariables(sampleFile(), 'theme', { prefix: '', family: 'Inter' });
    expect(paint.map((s) => s.name)).toEqual(['text/primary', 'icon/primary', 'text/raw']);
    expect(paint[0]).toMatchObject({ paint: { type: 'solid', bind: { collection: 'Theme', name: 'text/primary' } } });
    expect(text).toEqual([]);
    expect(effect).toEqual([]);
  });
  it('makes one text style per size and finds its line height in a sister group', () => {
    const file = sampleFile();
    file.variables.push(v('f1', 'font-size/sm', 'prim', { p: n(13) }, { scopes: ['FONT_SIZE'] }), v('f2', 'font-size/lg', 'prim', { p: n(24) }, { scopes: ['FONT_SIZE'] }), v('h2', 'line-height/lg', 'prim', { p: n(32) }, { scopes: ['LINE_HEIGHT'] }), v('fam', 'font/body', 'prim', { p: str('Geist') }, { scopes: ['FONT_FAMILY'] }));
    const { text } = stylesFromVariables(file, 'prim', { prefix: 'Type', family: 'Inter' });
    expect(text.map((s) => s.name)).toEqual(['Type/font-size/sm', 'Type/font-size/lg']);
    expect(text[1]).toMatchObject({ family: 'Geist', size: 24, lineHeight: { unit: 'PIXELS', value: 32 }, bind: { fontSize: { name: 'font-size/lg' }, lineHeight: { name: 'line-height/lg' }, fontFamily: { name: 'font/body' } } });
  });
  it('reads a group that describes one text style, and one that describes a shadow', () => {
    const file = sampleFile();
    file.variables.push(
      v('a', 'title/size', 'prim', { p: n(32) }),
      v('b', 'title/weight', 'prim', { p: n(700) }),
      v('c', 'title/line-height', 'prim', { p: n(1.2) }),
      v('x', 'shadow/md/x', 'prim', { p: n(0) }),
      v('y', 'shadow/md/y', 'prim', { p: n(4) }),
      v('z', 'shadow/md/blur', 'prim', { p: n(12) }),
      v('k', 'shadow/md/color', 'prim', { p: col('#00000033') }),
    );
    const out = stylesFromVariables(file, 'prim', { prefix: '', family: 'Inter' });
    expect(out.text).toHaveLength(1);
    expect(out.text[0]).toMatchObject({ name: 'title', family: 'Inter', size: 32, weight: 700, lineHeight: { unit: 'PERCENT', value: 120 } });
    // A line height written as a multiple cannot be bound: Figma would read it as 1.2 pixels.
    expect(Object.keys((out.text[0] as { bind: object }).bind).sort()).toEqual(['fontSize', 'fontWeight']);
    expect(out.effect).toMatchObject([{ name: 'shadow/md', shadows: [{ y: 4, blur: 12, bind: { color: { name: 'shadow/md/color' }, y: { name: 'shadow/md/y' } } }] }]);
    expect(out.paint.some((s) => s.name === 'shadow/md/color')).toBe(false);
  });
  it('trusts a scope over a name', () => {
    expect(textRole(v('q', 'icon/size', 'prim', { p: n(4) }, { scopes: ['WIDTH_HEIGHT'] }))).toBeNull();
    expect(textRole(v('q', 'lg', 'prim', { p: n(4) }, { scopes: ['FONT_SIZE'] }))).toBe('fontSize');
  });
});
