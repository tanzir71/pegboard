import { describe, expect, it } from 'vitest';
import { arrange, cssVariableName, parseTokens, type ParsedToken } from './parse';

const find = (tokens: ParsedToken[], path: string) => {
  const hit = tokens.find((t) => t.path.join('/') === path);
  if (!hit) throw new Error(`No token at ${path}`);
  return hit;
};
const color = (r: number, g: number, b: number, a = 1) => ({ kind: 'color', color: { r, g, b, a } });

describe('parseTokens, W3C design tokens', () => {
  const file = parseTokens(
    JSON.stringify({
      $schema: 'ignored',
      color: {
        $type: 'color',
        brand: { $value: '#FF0000', $description: 'Main brand', $extensions: { mode: { Dark: 'rgb(0 0 255)' } } },
        text: { primary: { $value: '{color.brand}' }, bad: { $value: 'not a colour' } },
      },
      space: {
        4: { $type: 'dimension', $value: '16px' },
        rem: { $type: 'dimension', $value: '1.5rem' },
        obj: { $type: 'dimension', $value: { value: 8, unit: 'px' } },
        em: { $type: 'dimension', $value: '2em' },
      },
      fade: { $type: 'number', $value: 0.4 },
      on: { $type: 'boolean', $value: true },
      font: { body: { $type: 'fontFamily', $value: ['Geist', 'sans-serif'] } },
      wide: { $type: 'color', $value: { colorSpace: 'srgb', components: [0, 0.5, 1], alpha: 0.5 } },
      type: { body: { $type: 'typography', $value: { fontFamily: 'Geist', fontSize: '13px' } } },
      version: 3,
    }),
  );

  it('recognises the format and the modes', () => {
    expect(file.format).toBe('dtcg');
    expect(file.modes).toEqual(['Dark']);
    // Groups are the ones that hold at least one usable token; "type" only has a composite.
    expect(file.groups).toEqual(['color', 'space', 'font']);
  });
  it('inherits $type from the group and reads each mode', () => {
    const brand = find(file.tokens, 'color/brand');
    expect(brand.type).toBe('color');
    expect(brand.description).toBe('Main brand');
    expect(brand.values).toEqual({ '': color(1, 0, 0), Dark: color(0, 0, 1) });
  });
  it('keeps whole-value references and takes the type from the group', () => {
    const primary = find(file.tokens, 'color/text/primary');
    expect(primary.values['']).toEqual({ kind: 'ref', ref: 'color.brand' });
    expect(primary.type).toBe('color');
  });
  it('converts lengths to pixels', () => {
    expect(find(file.tokens, 'space/4').values['']).toEqual({ kind: 'number', value: 16 });
    expect(find(file.tokens, 'space/rem').values['']).toEqual({ kind: 'number', value: 24 });
    expect(find(file.tokens, 'space/obj').values['']).toEqual({ kind: 'number', value: 8 });
  });
  it('reads numbers, booleans, font stacks and colour objects', () => {
    expect(find(file.tokens, 'fade').values['']).toEqual({ kind: 'number', value: 0.4 });
    expect(find(file.tokens, 'on')).toMatchObject({ type: 'boolean', values: { '': { kind: 'boolean', value: true } } });
    expect(find(file.tokens, 'font/body')).toMatchObject({ type: 'string', hint: 'fontfamily', values: { '': { kind: 'string', value: 'Geist' } } });
    expect(find(file.tokens, 'wide').values['']).toEqual(color(0, 0.5, 1, 0.5));
  });
  it('lists what cannot become a variable, with the reason', () => {
    const reasons = new Map(file.problems.map((p) => [p.name, p.reason]));
    expect(reasons.get('color/text/bad')).toBe('Not a colour this tool can read: not a colour');
    expect(reasons.get('space/em')).toBe('Uses the unit "em", which has no fixed pixel value');
    expect(reasons.get('version')).toBe('Not a token: it has no value field');
    expect(file.problems).toHaveLength(3);
  });
  it('reads a composite token as a style, and keeps values only a style can use', () => {
    expect(file.tokens.some((t) => t.path.join('/') === 'type/body')).toBe(false);
    expect(file.styles).toEqual([{ path: ['type', 'body'], description: '', style: { kind: 'text', fields: expect.objectContaining({ family: 'Geist', size: '13px', weight: '' }) } }]);
    expect(file.extras).toEqual([{ ref: 'space.em', text: '2em' }]);
  });
});

describe('parseTokens, Tokens Studio', () => {
  const file = parseTokens(
    JSON.stringify({
      global: {
        colors: { red: { value: '#f00', type: 'color', description: 'Alert' }, link: { value: '{colors.red}', type: 'color' } },
        radii: { md: { value: '8', type: 'borderRadius' } },
        weight: { bold: { value: 'Bold', type: 'fontWeights' }, num: { value: '700', type: 'fontWeights' } },
        alpha: { half: { value: '50%', type: 'opacity' } },
        calc: { value: '{radii.md} * 2', type: 'spacing' },
        shadow: { value: { x: 0, y: 1, blur: 2, color: '#000' }, type: 'boxShadow' },
      },
      $themes: [],
      $metadata: { tokenSetOrder: ['global'] },
    }),
  );

  it('recognises the format', () => {
    expect(file.format).toBe('studio');
    expect(file.groups).toEqual(['global']);
    expect(file.modes).toEqual([]);
  });
  it('reads value, type and description', () => {
    expect(find(file.tokens, 'global/colors/red')).toMatchObject({ type: 'color', hint: 'color', description: 'Alert', values: { '': color(1, 0, 0) } });
    expect(find(file.tokens, 'global/colors/link').values['']).toEqual({ kind: 'ref', ref: 'colors.red' });
    expect(find(file.tokens, 'global/radii/md')).toMatchObject({ type: 'number', hint: 'borderradius', values: { '': { kind: 'number', value: 8 } } });
  });
  it('reads font weights as numbers or names, and percentages as marked numbers', () => {
    expect(find(file.tokens, 'global/weight/num')).toMatchObject({ type: 'number', values: { '': { kind: 'number', value: 700 } } });
    expect(find(file.tokens, 'global/weight/bold')).toMatchObject({ type: 'string', values: { '': { kind: 'string', value: 'Bold' } } });
    expect(find(file.tokens, 'global/alpha/half').values['']).toEqual({ kind: 'number', value: 50, percent: true });
  });
  it('keeps formulas to work out later and reads shadows as styles', () => {
    expect(find(file.tokens, 'global/calc').values['']).toEqual({ kind: 'formula', text: '{radii.md} * 2' });
    expect(file.styles).toEqual([{ path: ['global', 'shadow'], description: '', style: { kind: 'effect', shadows: [{ inner: false, x: '0', y: '1', blur: '2', spread: '0', color: '#000' }] } }]);
    expect(file.problems).toEqual([]);
  });
  it('reads modifiers, borders, gradients and formulas with a typo', () => {
    const more = parseTokens(
      JSON.stringify({
        base: {
          brand: { value: '#6A4366', type: 'color' },
          hover: { value: '{brand}', type: 'color', $extensions: { 'studio.tokens': { modify: { type: 'lighten', value: '0.2', space: 'lch' } } } },
          line: { value: { color: '{brand}', width: '1px', style: 'solid' }, type: 'border' },
          sky: { value: 'linear-gradient(90deg, {brand} 0%, #fff 100%)', type: 'color' },
          stack: { value: '{font.body}, sans-serif', type: 'fontFamilies' },
          broken: { value: '{brand} * (2', type: 'sizing' },
        },
      }),
    );
    expect(find(more.tokens, 'base/hover').values['']).toEqual({ kind: 'formula', text: '{brand}', modify: { type: 'lighten', amount: '0.2', space: 'lch' } });
    expect(find(more.tokens, 'base/line/color').values['']).toEqual({ kind: 'ref', ref: 'brand' });
    expect(find(more.tokens, 'base/line/width')).toMatchObject({ hint: 'borderwidth', values: { '': { kind: 'number', value: 1 } } });
    expect(more.borders).toBe(1);
    expect(more.styles[0]).toMatchObject({ path: ['base', 'sky'], style: { kind: 'paint', type: 'linear', angle: 90, stops: [{ color: '{brand}', position: '0%' }, { color: '#fff', position: '100%' }] } });
    expect(find(more.tokens, 'base/stack').values['']).toEqual({ kind: 'formula', text: '{font.body}, sans-serif', as: 'text' });
    expect(more.problems).toEqual([{ name: 'base/broken', reason: 'Cannot be worked out: has a bracket that is never closed' }]);
  });
});

describe('parseTokens, CSS', () => {
  const file = parseTokens(`
    /* tokens; with a semicolon in a comment */
    :root {
      --surface-bg: #FFFFFF;
      --text-primary: rgb(18 24 31);
      --text-kicker: var(--text-primary);
      --space-4: 1rem;
      --fade: 0.4;
      --font-body: "Geist";
      --stack: "Geist", sans-serif;
      --on: true;
      --shadow: 0 1px 2px var(--text-primary);
      --wide: calc(1rem + 2px);
      color: red;
    }
    [data-theme="dark"] {
      --surface-bg: #000000;
      --text-primary: hsl(0 0% 100%);
    }
    @media (prefers-color-scheme: dark) { :root { --fade: 0.6 } }
    .card { --card-pad: 8px; }
    .text-ui { font-family: "Geist"; }
  `);

  it('reads :root as the default mode and themes as extra modes', () => {
    expect(file.format).toBe('css');
    expect(file.modes).toEqual(['dark']);
    expect(find(file.tokens, '--surface-bg')).toMatchObject({ type: 'color', values: { '': color(1, 1, 1), dark: color(0, 0, 0) } });
    expect(find(file.tokens, '--text-primary').values.dark).toEqual(color(1, 1, 1));
    expect(find(file.tokens, '--fade').values).toEqual({ '': { kind: 'number', value: 0.4 }, dark: { kind: 'number', value: 0.6 } });
  });
  it('reads var() as a reference, rem as pixels and quoted text as text', () => {
    expect(find(file.tokens, '--text-kicker')).toMatchObject({ type: null, values: { '': { kind: 'ref', ref: '--text-primary' } } });
    expect(find(file.tokens, '--space-4').values['']).toEqual({ kind: 'number', value: 16 });
    expect(find(file.tokens, '--font-body').values['']).toEqual({ kind: 'string', value: 'Geist' });
    expect(find(file.tokens, '--stack').values['']).toEqual({ kind: 'string', value: '"Geist", sans-serif' });
    expect(find(file.tokens, '--on')).toMatchObject({ type: 'boolean', values: { '': { kind: 'boolean', value: true } } });
  });
  it('ignores ordinary declarations and reports what it cannot use', () => {
    expect(file.tokens.map((t) => t.path[0])).toEqual(['--surface-bg', '--text-primary', '--text-kicker', '--space-4', '--fade', '--font-body', '--stack', '--on', '--wide']);
    expect(find(file.tokens, '--wide').values['']).toEqual({ kind: 'formula', text: 'calc(1rem + 2px)' });
    expect(file.styles).toEqual([{ path: ['--shadow'], description: '', style: { kind: 'effect', shadows: [{ inner: false, x: '0', y: '1px', blur: '2px', spread: '0', color: 'var(--text-primary)' }] } }]);
    expect(file.problems).toEqual([{ name: '.card', reason: 'Custom properties outside :root and [data-theme] blocks are not read' }]);
  });
  it('reads bare declarations, Tailwind themes and nested layers', () => {
    const bare = parseTokens('--a: 1px;\n--b: #fff');
    expect(bare.tokens.map((t) => t.path[0])).toEqual(['--a', '--b']);
    const tw = parseTokens('@theme { --color-brand: #f00; }\n@layer base { [data-theme="dark"] { --color-brand: #00f; } }');
    expect(find(tw.tokens, '--color-brand').values).toEqual({ '': color(1, 0, 0), dark: color(0, 0, 1) });
    const cls = parseTokens(':root { --x: 1 } .dark { --x: 2 } html[data-mode=hc] { --x: 3 }');
    expect(find(cls.tokens, '--x').values).toEqual({ '': { kind: 'number', value: 1 }, dark: { kind: 'number', value: 2 }, hc: { kind: 'number', value: 3 } });
  });
});

describe('parseTokens, errors', () => {
  it('says what is wrong in plain words', () => {
    expect(() => parseTokens('   ')).toThrow('There is nothing to read yet.');
    expect(() => parseTokens('{ "a": ')).toThrow(/^This is not valid JSON\./);
    expect(() => parseTokens('[1, 2]')).toThrow('The JSON has to be an object with token groups in it.');
    expect(() => parseTokens('hello world')).toThrow('This is neither token JSON nor CSS with custom properties.');
  });
  it('returns no tokens for an empty object', () => {
    expect(parseTokens('{}').tokens).toEqual([]);
  });
});

describe('arrange', () => {
  const json = parseTokens(
    JSON.stringify({
      Color: { surface: { bg: { $type: 'color', $value: '#fff' } }, 'space.half': { $type: 'number', $value: 2 } },
      Layout: { gap: { $type: 'dimension', $value: '8px' } },
      loose: { $type: 'number', $value: 1 },
    }),
  );
  const target = { id: 'c9', name: 'Tokens' };

  it('keeps top-level groups in the name by default', () => {
    const { groups } = arrange(json, { layout: 'name', collection: target, cssSplit: 'every' });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ collectionId: 'c9', collection: 'Tokens' });
    expect(groups[0].tokens.map((t) => t.name)).toEqual(['Color/surface/bg', 'Color/space_half', 'Layout/gap', 'loose']);
    expect(groups[0].tokens[0].refs).toEqual(['Color.surface.bg']);
    expect(groups[0].tokens[0].loose).toBe(false);
  });
  it('turns top-level groups into collections and keeps ungrouped tokens in the chosen one', () => {
    const { groups, problems } = arrange(json, { layout: 'collections', collection: target, cssSplit: 'every' });
    expect(groups.map((g) => [g.collection, g.tokens.map((t) => t.name)])).toEqual([
      ['Tokens', ['loose']],
      ['Color', ['surface/bg', 'space_half']],
      ['Layout', ['gap']],
    ]);
    expect(groups[1].collectionId).toBeUndefined();
    expect(problems).toEqual([{ name: 'space_half', reason: 'Renamed: Figma names cannot hold dots or braces' }]);
  });
  it('turns top-level groups into modes of one variable', () => {
    const sets = parseTokens(
      JSON.stringify({
        light: { bg: { value: '#ffffff', type: 'color' }, fg: { value: '{bg}', type: 'color' } },
        dark: { bg: { value: '#000000', type: 'color' } },
      }),
    );
    const { groups } = arrange(sets, { layout: 'modes', collection: target, cssSplit: 'every' });
    expect(groups).toHaveLength(1);
    const bg = groups[0].tokens[0];
    expect(bg.name).toBe('bg');
    expect(bg.refs).toEqual(['light.bg', 'dark.bg']);
    expect(bg.values).toEqual({ light: color(1, 1, 1), dark: color(0, 0, 0) });
    expect(groups[0].tokens[1]).toMatchObject({ name: 'fg', values: { light: { kind: 'ref', ref: 'bg' } } });
  });
  it('names CSS properties by the chosen split and matches loosely', () => {
    const css = parseTokens(':root { --color-brand-500: #f00; }');
    const name = (cssSplit: 'every' | 'first' | 'none') => arrange(css, { layout: 'collections', collection: target, cssSplit }).groups[0].tokens[0];
    expect(name('every')).toMatchObject({ name: 'color/brand/500', refs: ['--color-brand-500'], loose: true });
    expect(name('first').name).toBe('color/brand-500');
    expect(name('none').name).toBe('color-brand-500');
    expect(cssVariableName('--single', 'first')).toBe('single');
  });
});

describe('arrange, themes', () => {
  const file = parseTokens(
    JSON.stringify({
      core: { gray: { 900: { value: '#111111', type: 'color' }, 50: { value: '#FAFAFA', type: 'color' } } },
      light: { text: { value: '{gray.900}', type: 'color' }, bg: { value: '{gray.50}', type: 'color' } },
      dark: { text: { value: '{gray.50}', type: 'color' }, bg: { value: '{gray.900}', type: 'color' } },
      brandA: { accent: { value: '#6A4366', type: 'color' } },
      spare: { old: { value: '1', type: 'sizing' } },
      $themes: [
        { id: '1', name: 'Light', group: 'Mode', selectedTokenSets: { core: 'source', light: 'enabled', dark: 'disabled' } },
        { id: '2', name: 'Dark', group: 'Mode', selectedTokenSets: { core: 'source', dark: 'enabled' } },
        { id: '3', name: 'Acme', group: 'Brand', selectedTokenSets: { brandA: 'enabled' } },
      ],
      $metadata: { tokenSetOrder: ['core', 'light', 'dark', 'brandA', 'spare'] },
    }),
  );
  it('makes a collection of each theme group, with its themes as modes and its source sets underneath', () => {
    expect(file.themes.map((t) => [t.group, t.name])).toEqual([['Mode', 'Light'], ['Mode', 'Dark'], ['Brand', 'Acme']]);
    const { groups, problems } = arrange(file, { layout: 'themes', collection: { name: 'Tokens' }, cssSplit: 'every' });
    expect(groups.map((g) => [g.collection, g.tokens.map((t) => t.name)])).toEqual([
      ['core', ['gray/50', 'gray/900']],
      ['Mode', ['text', 'bg']],
      ['Brand', ['accent']],
    ]);
    expect(groups[1].tokens[0].values).toEqual({ Light: { kind: 'ref', ref: 'gray.900' }, Dark: { kind: 'ref', ref: 'gray.50' } });
    expect(problems).toEqual([{ name: 'spare (1)', reason: 'No theme turns this token set on' }]);
  });
  it('falls back to one collection a group when a file has no themes', () => {
    const plain = parseTokens(JSON.stringify({ a: { x: { value: '1', type: 'sizing' } } }));
    expect(arrange(plain, { layout: 'themes', collection: { name: 'T' }, cssSplit: 'every' }).groups[0].collection).toBe('a');
  });
});
