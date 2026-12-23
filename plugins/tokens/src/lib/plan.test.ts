import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS, formatTokens } from './format';
import type { Token, TokenSet } from './model';
import { arrange, parseTokens } from './parse';
import { planImport, safeVariableName, sameColor, type ImportGroup, type ImportToken, type PlannedVariable } from './plan';

const color = (r: number, g: number, b: number, a = 1) => ({ kind: 'color' as const, color: { r, g, b, a } });
const number = (value: number) => ({ kind: 'number' as const, value });

const SET: TokenSet = {
  collections: [
    {
      id: 'c1',
      name: 'Color',
      defaultModeId: 'light',
      modes: [
        { id: 'light', name: 'Light' },
        { id: 'dark', name: 'Dark' },
      ],
      tokens: [
        { name: 'surface/bg', type: 'color', description: 'Page background', scopes: ['FRAME_FILL'], values: { light: color(1, 1, 1), dark: color(0, 0, 0) } },
        { name: 'text/primary', type: 'color', description: '', scopes: ['TEXT_FILL'], values: { light: color(0, 0, 0), dark: color(1, 1, 1) } },
        {
          name: 'text/kicker',
          type: 'color',
          description: '',
          scopes: ['TEXT_FILL'],
          values: { light: { kind: 'alias', collection: 'Color', name: 'text/primary' }, dark: { kind: 'alias', collection: 'Color', name: 'text/primary' } },
        },
        { name: 'brand', type: 'color', description: '', scopes: [], values: { light: color(1, 0, 0, 0.5), dark: color(1, 0, 0, 0.5) } },
      ],
    },
    {
      id: 'c2',
      name: 'Layout',
      defaultModeId: 'm',
      modes: [{ id: 'm', name: 'Value' }],
      tokens: [
        { name: 'space/4', type: 'number', description: '', scopes: ['GAP'], values: { m: number(16) } },
        { name: 'space/half', type: 'number', description: '', scopes: ['GAP'], values: { m: number(13.5) } },
        { name: 'fade', type: 'number', description: '', scopes: ['OPACITY'], values: { m: number(40) } },
        { name: 'weight/bold', type: 'number', description: '', scopes: ['FONT_WEIGHT'], values: { m: number(700) } },
        { name: 'font/body', type: 'string', description: '', scopes: ['FONT_FAMILY'], values: { m: { kind: 'string', value: 'Geist' } } },
        { name: 'flag', type: 'boolean', description: '', scopes: [], values: { m: { kind: 'boolean', value: true } } },
      ],
    },
  ],
  textStyles: [],
};

const EMPTY: TokenSet = { collections: [], textStyles: [] };

const token = (name: string, values: ImportToken['values'], extra: Partial<ImportToken> = {}): ImportToken => {
  const first = values[Object.keys(values)[0]];
  return { name, refs: [name.split('/').join('.')], type: first.kind === 'ref' || first.kind === 'formula' ? null : first.kind, hint: '', description: '', values, loose: false, ...extra };
};
const into = (collection: string, tokens: ImportToken[], collectionId?: string): ImportGroup[] => [{ collection, collectionId, tokens }];
const variable = (plan: ReturnType<typeof planImport>, name: string): PlannedVariable => {
  for (const c of plan.collections) for (const v of c.variables) if (v.name === name) return v;
  throw new Error(`No planned variable ${name}`);
};

describe('planImport, create, update and unchanged', () => {
  const plan = planImport(
    into('Color', [
      token('surface/bg', { '': color(1, 1, 1), Dark: color(0.2, 0.2, 0.2) }),
      token('text/primary', { '': color(0, 0, 0), dark: color(1, 1, 1) }),
      token('accent/new', { '': color(0, 0, 1) }, { description: 'Fresh' }),
    ]),
    SET,
  );

  it('counts each kind', () => {
    expect([plan.create, plan.update, plan.unchanged]).toEqual([1, 1, 1]);
    expect(plan.problems).toEqual([]);
  });
  it('writes into the collection it found by name', () => {
    expect(plan.collections).toHaveLength(1);
    expect(plan.collections[0]).toMatchObject({ id: 'c1', name: 'Color', renameDefault: null, addModes: [] });
  });
  it('marks only the values that differ', () => {
    expect(variable(plan, 'surface/bg')).toMatchObject({
      action: 'update',
      values: [
        { mode: '', changed: false },
        { mode: 'Dark', changed: true },
      ],
    });
  });
  it('matches modes whatever their case', () => {
    expect(variable(plan, 'text/primary')).toMatchObject({ action: 'unchanged', values: [{ mode: '' }, { mode: 'Dark', changed: false }] });
  });
  it('gives new variables a description and scopes from their name; existing ones keep theirs', () => {
    expect(variable(plan, 'accent/new')).toMatchObject({ action: 'create', description: 'Fresh', scopes: ['ALL_SCOPES'], type: 'color' });
    expect(variable(plan, 'surface/bg').scopes).toEqual(['FRAME_FILL']);
    expect(variable(plan, 'surface/bg').description).toBeNull();
  });
});

describe('planImport, collections and modes', () => {
  it('creates a collection and adds the modes the file names', () => {
    const plan = planImport(into('Brand', [token('a', { '': number(1), Dark: number(2), 'High contrast': number(3) })]), SET);
    expect(plan.collections[0]).toMatchObject({ id: null, name: 'Brand', renameDefault: null, addModes: ['Dark', 'High contrast'] });
    expect(plan.create).toBe(1);
  });
  it('names the first mode of a new collection when the file names every mode', () => {
    const plan = planImport(into('Brand', [token('a', { light: number(1), dark: number(2) }), token('b', { Light: number(1) })]), EMPTY);
    expect(plan.collections[0]).toMatchObject({ renameDefault: 'light', addModes: ['dark'] });
    expect(variable(plan, 'b').values).toEqual([{ mode: 'light', value: number(1), changed: true }]);
  });
  it('adds a mode to an existing collection only when none matches', () => {
    const plan = planImport(into('Color', [token('brand', { dark: color(0, 1, 0), Dim: color(0, 0, 1) })]), SET);
    expect(plan.collections[0].addModes).toEqual(['Dim']);
    expect(variable(plan, 'brand').values.map((v) => v.mode)).toEqual(['Dark', 'Dim']);
  });
  it('prefers the collection id over the name and merges groups for the same collection', () => {
    const plan = planImport(
      [
        { collectionId: 'c2', collection: 'Renamed since', tokens: [token('space/4', { '': number(20) })] },
        { collection: 'Layout', tokens: [token('space/8', { '': number(32) })] },
      ],
      SET,
    );
    expect(plan.collections).toHaveLength(1);
    expect(plan.collections[0]).toMatchObject({ id: 'c2', name: 'Layout' });
    expect([plan.create, plan.update]).toEqual([1, 1]);
  });
  it('leaves existing variables alone when asked to', () => {
    const plan = planImport(into('Color', [token('brand', { '': color(0, 1, 0) }), token('fresh', { '': color(0, 1, 0) })]), SET, { skipExisting: true });
    expect([plan.create, plan.update, plan.skippedExisting]).toEqual([1, 0, 1]);
    expect(plan.collections[0].variables.map((v) => v.name)).toEqual(['fresh']);
  });
});

describe('planImport, references', () => {
  it('turns a reference into an alias on a token in the same import and takes its type', () => {
    const plan = planImport(into('New', [token('link', { '': { kind: 'ref', ref: 'base.blue' } }), token('base/blue', { '': color(0, 0, 1) })]), EMPTY);
    expect(variable(plan, 'link')).toMatchObject({ type: 'color', values: [{ value: { kind: 'alias', collection: 'New', name: 'base/blue' } }] });
    expect(plan.problems).toEqual([]);
  });
  it('follows a chain of references to find the type', () => {
    const plan = planImport(
      into('New', [token('a', { '': { kind: 'ref', ref: 'b' } }), token('b', { '': { kind: 'ref', ref: 'c' } }), token('c', { '': number(4) })]),
      EMPTY,
    );
    expect(variable(plan, 'a').type).toBe('number');
    expect(variable(plan, 'a').scopes).toEqual(['ALL_SCOPES']);
  });
  it('accepts a reference that leaves out the leading group', () => {
    const plan = planImport(into('New', [token('global/red', { '': color(1, 0, 0) }), token('global/alert', { '': { kind: 'ref', ref: 'red' } })]), EMPTY);
    expect(variable(plan, 'global/alert').values[0].value).toEqual({ kind: 'alias', collection: 'New', name: 'global/red' });
  });
  it('points at variables already in the file, in this collection or another', () => {
    const plan = planImport(
      into('Color', [
        token('text/link', { '': { kind: 'ref', ref: 'text.primary' } }),
        token('gap/card', { '': { kind: 'ref', ref: 'Layout.space.4' } }),
        token('text/kicker', { '': { kind: 'ref', ref: 'Color.text.primary' } }),
      ]),
      SET,
    );
    expect(variable(plan, 'text/link').values[0].value).toEqual({ kind: 'alias', collection: 'Color', name: 'text/primary' });
    expect(variable(plan, 'gap/card')).toMatchObject({ type: 'number', values: [{ value: { kind: 'alias', collection: 'Layout', name: 'space/4' } }] });
    expect(variable(plan, 'text/kicker').action).toBe('unchanged');
  });
  it('resolves CSS references by name, whatever the separators', () => {
    const css = (name: string, values: ImportToken['values']) => token(name, values, { refs: [`--${name.split('/').join('-')}`], loose: true });
    const plan = planImport(into('Color', [css('text/link', { '': { kind: 'ref', ref: '--text-primary' } }), css('hover', { '': { kind: 'ref', ref: '--text-link' } })]), SET);
    expect(variable(plan, 'text/link').values[0].value).toEqual({ kind: 'alias', collection: 'Color', name: 'text/primary' });
    expect(variable(plan, 'hover').values[0].value).toEqual({ kind: 'alias', collection: 'Color', name: 'text/link' });
  });
  it('reports references that go nowhere, to themselves or to another type', () => {
    const plan = planImport(
      into('Color', [
        token('lost', { '': { kind: 'ref', ref: 'no.where' } }),
        token('loop', { '': color(1, 1, 1), Dark: { kind: 'ref', ref: 'loop' } }),
        token('mixed', { '': color(1, 1, 1), Dark: { kind: 'ref', ref: 'Layout.space.4' } }),
      ]),
      SET,
    );
    expect(plan.problems).toEqual([
      { name: 'lost', reason: 'Points to a token that is not in the import or the file, so its type is unknown' },
      { name: 'loop (Dark)', reason: 'Points to itself' },
      { name: 'mixed (Dark)', reason: 'Points to a number token but is a colour itself' },
    ]);
    expect(plan.collections[0].variables.map((v) => v.name)).toEqual(['loop', 'mixed']);
    expect(variable(plan, 'loop').values).toHaveLength(1);
  });
  it('keeps an alias in place when the file gives the value it already resolves to', () => {
    const plan = planImport(into('Color', [token('text/kicker', { '': color(0, 0, 0), Dark: color(1, 1, 1) })]), SET);
    expect(plan.unchanged).toBe(1);
    const flat = planImport(into('Color', [token('text/kicker', { '': color(0, 0, 0), Dark: color(0.5, 0.5, 0.5) })]), SET);
    expect(variable(flat, 'text/kicker').values.map((v) => v.changed)).toEqual([false, true]);
  });
});

describe('planImport, values and names', () => {
  it('turns 0 to 1 opacity into 0 to 100 for new and existing opacity variables', () => {
    const plan = planImport(
      into('Layout', [
        token('fade', { '': number(0.4) }),
        token('opacity/disabled', { '': number(0.38) }),
        token('opacity/half', { '': { kind: 'number', value: 50, percent: true } }),
        token('ratio', { '': number(0.5) }),
      ]),
      SET,
    );
    expect(variable(plan, 'fade').action).toBe('unchanged');
    expect(variable(plan, 'opacity/disabled')).toMatchObject({ scopes: ['OPACITY'], values: [{ value: number(38) }] });
    expect(variable(plan, 'opacity/half').values[0].value).toEqual(number(50));
    expect(variable(plan, 'ratio').values[0].value).toEqual(number(0.5));
  });
  it('uses the declared type and explicit scopes for new variables', () => {
    const plan = planImport(into('New', [token('step/4', { '': number(16) }, { hint: 'spacing' }), token('border/500', { '': color(1, 0, 0) }, { scopes: ['ALL_SCOPES'] })]), EMPTY);
    expect(variable(plan, 'step/4').scopes).toEqual(['GAP']);
    expect(variable(plan, 'border/500').scopes).toEqual(['ALL_SCOPES']);
  });
  it('matches CSS names to existing variables when only the separators differ', () => {
    const loose = (name: string) => token(name, { '': color(0, 1, 0) }, { loose: true });
    const plan = planImport(into('Color', [loose('surface-bg'), loose('textPrimary'), loose('surface/bg/x')]), SET);
    expect(plan.collections[0].variables.map((v) => [v.name, v.action])).toEqual([
      ['surface/bg', 'update'],
      ['text/primary', 'update'],
      ['surface/bg/x', 'create'],
    ]);
    const strict = planImport(into('Color', [token('surface-bg', { '': color(0, 1, 0) })]), SET);
    expect(strict.create).toBe(1);
  });
  it('refuses to change a variable into another type, or to write one variable twice', () => {
    const plan = planImport(into('Layout', [token('space/4', { '': color(1, 0, 0) }), token('a', { '': number(1) }), token('a', { '': number(2) }, { refs: ['second.a'] })]), SET);
    expect(plan.problems).toEqual([
      { name: 'second.a', reason: 'Would write to a, which another token in this import already does' },
      { name: 'space/4', reason: 'Is a number variable in the file but a colour token here' },
    ]);
    expect(plan.create).toBe(1);
  });
  it('reports a value of the wrong kind in one mode and keeps the rest', () => {
    const plan = planImport(into('New', [token('a', { '': number(1), Dark: { kind: 'string', value: 'x' } })]), EMPTY);
    expect(plan.problems).toEqual([{ name: 'a (Dark)', reason: 'Holds a text value but is a number token' }]);
    expect(variable(plan, 'a').values).toHaveLength(1);
    expect(plan.collections[0].addModes).toEqual([]);
  });
  it('compares colours by hex code and numbers to a thousandth', () => {
    expect(sameColor({ r: 1, g: 0.5, b: 0, a: 1 }, { r: 0.999, g: 0.5001, b: 0.001, a: 1 })).toBe(true);
    expect(sameColor({ r: 1, g: 1, b: 1, a: 1 }, { r: 1, g: 1, b: 1, a: 0.5 })).toBe(false);
    expect(planImport(into('Layout', [token('space/half', { '': number(13.5008) })]), SET).unchanged).toBe(1);
    expect(planImport(into('Layout', [token('space/half', { '': number(13.6) })]), SET).update).toBe(1);
  });
  it('cleans names Figma would refuse', () => {
    expect(safeVariableName('space/0.5')).toBe('space/0_5');
    expect(safeVariableName(' a / {b} //c ')).toBe('a/b/c');
    expect(safeVariableName('/')).toBe('');
  });
});

describe('export then import', () => {
  const roundTrip = (options: Partial<typeof DEFAULT_OPTIONS>) => {
    const file = formatTokens(SET, { ...DEFAULT_OPTIONS, format: 'dtcg', ...options });
    const parsed = parseTokens(file.text);
    const { groups, problems } = arrange(parsed, { layout: 'collections', collection: { name: 'Tokens' }, cssSplit: 'every' });
    return { parsed, problems, plan: planImport(groups, SET) };
  };

  it('finds nothing to change after a JSON round trip', () => {
    const { parsed, problems, plan } = roundTrip({});
    expect(parsed.format).toBe('dtcg');
    expect(parsed.problems).toEqual([]);
    expect(problems).toEqual([]);
    expect(plan.problems).toEqual([]);
    expect([plan.create, plan.update, plan.unchanged]).toEqual([0, 0, 10]);
    expect(plan.collections.map((c) => [c.id, c.addModes])).toEqual([
      ['c1', []],
      ['c2', []],
    ]);
  });
  it('holds with rem units, resolved aliases and other colour formats', () => {
    for (const options of [{ units: 'rem' as const }, { keepAliases: false }, { colorFormat: 'rgb' as const }, { colorFormat: 'oklch' as const }]) {
      const { plan } = roundTrip(options);
      expect([plan.create, plan.update, plan.unchanged, plan.problems.length]).toEqual([0, 0, 10, 0]);
    }
  });
  it('sees one edit made to the exported file', () => {
    const json = JSON.parse(formatTokens(SET, { ...DEFAULT_OPTIONS, format: 'dtcg' }).text);
    json.Color.surface.bg.$extensions.mode.Dark = '#111111';
    json.Layout.space['8'] = { $type: 'dimension', $value: '32px' };
    const { groups } = arrange(parseTokens(JSON.stringify(json)), { layout: 'collections', collection: { name: 'Tokens' }, cssSplit: 'every' });
    const plan = planImport(groups, SET);
    expect([plan.create, plan.update, plan.unchanged]).toEqual([1, 1, 9]);
    expect(variable(plan, 'space/8')).toMatchObject({ action: 'create', scopes: ['GAP'], values: [{ value: number(32) }] });
  });
  it('finds nothing to change after a CSS round trip into the same collection', () => {
    const one: TokenSet = { collections: [SET.collections[0]], textStyles: [] };
    const css = formatTokens(one, { ...DEFAULT_OPTIONS, format: 'css' });
    expect(css.text).toContain('[data-theme="dark"]');
    const { groups } = arrange(parseTokens(css.text), { layout: 'name', collection: { id: 'c1', name: 'Color' }, cssSplit: 'none' });
    const plan = planImport(groups, one);
    expect([plan.create, plan.update, plan.unchanged, plan.problems.length]).toEqual([0, 0, 4, 0]);
    expect(plan.collections[0].addModes).toEqual([]);
  });
  it('matches every exported number unit back to its variable through CSS', () => {
    const one: TokenSet = { collections: [SET.collections[1]], textStyles: [] };
    const css = formatTokens(one, { ...DEFAULT_OPTIONS, format: 'css', nameCase: 'camel' });
    const { groups } = arrange(parseTokens(css.text), { layout: 'name', collection: { name: 'Layout' }, cssSplit: 'every' });
    const plan = planImport(groups, one);
    // The boolean has no CSS form, so five of the six come back.
    expect([plan.create, plan.update, plan.unchanged]).toEqual([0, 0, 5]);
  });
});

// A compile-time check that the fixture stays a valid Token list.
const _tokens: Token[] = SET.collections[0].tokens;
void _tokens;

describe('planImport, formulas', () => {
  const formula = (text: string) => ({ kind: 'formula' as const, text });
  const ref = (r: string) => ({ kind: 'ref' as const, ref: r });
  it('works a formula out from the import and says where the value came from', () => {
    const plan = planImport(into('New', [token('space/base', { '': number(4) }), token('space/lg', { '': formula('{space.base} * 2 + 1px') }), token('space/xl', { '': formula('{space.lg} * 2') })]), EMPTY);
    expect(plan.problems).toEqual([]);
    expect(variable(plan, 'space/lg').values).toEqual([{ mode: '', value: number(9), changed: true, formula: '{space.base} * 2 + 1px' }]);
    expect(variable(plan, 'space/xl').values[0].value).toEqual(number(18));
  });
  it('keeps a whole-value reference live and marks nothing on it', () => {
    const plan = planImport(into('New', [token('a', { '': number(4) }), token('b', { '': ref('a') })]), EMPTY);
    expect(variable(plan, 'b').values).toEqual([{ mode: '', value: { kind: 'alias', collection: 'New', name: 'a' }, changed: true }]);
  });
  it('works a formula out again for every mode in which its source differs', () => {
    const plan = planImport(into('Theme', [token('brand', { Light: color(0, 0, 0), Dark: color(1, 1, 1) }), token('veil', { Light: formula('rgba({brand}, 0.5)') })]), EMPTY);
    expect(variable(plan, 'veil').values).toEqual([
      { mode: 'Light', value: color(0, 0, 0, 0.5), changed: true, formula: 'rgba({brand}, 0.5)' },
      { mode: 'Dark', value: color(1, 1, 1, 0.5), changed: true, formula: 'rgba({brand}, 0.5)' },
    ]);
  });
  it('reads variables that are already in the file, opacity included', () => {
    const plan = planImport(into('New', [token('double', { '': formula('{space.4} * 2') }), token('mist', { '': formula('rgba({surface.bg}, {fade})') })]), SET);
    expect(variable(plan, 'double').values[0].value).toEqual(number(32));
    expect(variable(plan, 'mist').values[0].value).toEqual(color(1, 1, 1, 0.4));
  });
  it('finds loops of any length and names the way round', () => {
    const plan = planImport(into('New', [token('a', { '': formula('{b} + 1') }, { type: 'number' }), token('b', { '': ref('c') }, { type: 'number' }), token('c', { '': formula('{a} * 2') }, { type: 'number' })]), EMPTY);
    expect(plan.create).toBe(0);
    expect(plan.problems.map((p) => p.name)).toEqual(['a', 'b', 'c']);
    expect(plan.problems[0].reason).toBe('Goes round in a circle: a → b → c → a');
    expect(plan.problems.every((p) => p.reason.indexOf('Goes round in a circle: ') === 0)).toBe(true);
  });
  it('reports what a formula cannot come to', () => {
    const plan = planImport(
      into('New', [
        token('zero', { '': formula('1 / 0') }, { type: 'number' }),
        token('wrong', { '': formula('{hue} + 1') }, { type: 'number' }),
        token('hue', { '': color(1, 0, 0) }),
        token('kind', { '': formula('rgba({hue}, 0.5)') }, { type: 'number' }),
        token('unit', { '': formula('2em * 2') }, { type: 'number' }),
      ]),
      EMPTY,
    );
    expect(plan.problems).toEqual([
      { name: 'zero', reason: 'Cannot be worked out: divides by zero' },
      { name: 'wrong', reason: 'Cannot be worked out: uses a colour value where "+" needs a number' },
      { name: 'kind', reason: 'Comes to a colour but is a number token' },
      { name: 'unit', reason: 'Comes to 4em, which has no fixed pixel value' },
    ]);
  });
  it('drops an alias whose target could not be read, and says so', () => {
    const plan = planImport(into('New', [token('bad', { '': formula('1 / 0') }, { type: 'number' }), token('follows', { '': ref('bad') }, { type: 'number' })]), EMPTY);
    expect(plan.create).toBe(0);
    expect(plan.problems[1]).toEqual({ name: 'follows', reason: 'Points to bad, which could not be read' });
  });
  it('puts references into a font stack as text', () => {
    const plan = planImport(into('New', [token('stack', { '': { kind: 'formula', text: '{font.body}, sans-serif', as: 'text' } })]), SET);
    expect(variable(plan, 'stack').values[0].value).toEqual({ kind: 'string', value: 'Geist, sans-serif' });
  });
  it('turns composite tokens into styles bound to the variables of the same import', () => {
    const file = parseTokens(
      JSON.stringify({
        size: { lg: { $type: 'dimension', $value: '24px' } },
        track: { tight: { $type: 'dimension', $value: '-0.02em' } },
        type: { title: { $type: 'typography', $value: { fontFamily: 'Geist', fontWeight: 600, fontSize: '{size.lg}', letterSpacing: '{track.tight}' } }, alias: { $type: 'typography', $value: '{type.title}' } },
      }),
    );
    const { groups, styles } = arrange(file, { layout: 'name', collection: { name: 'New' }, cssSplit: 'every' });
    const plan = planImport(groups, EMPTY, { styles, extras: file.extras, styleNames: { text: ['type/title'], effect: [], paint: [] } });
    expect(plan.styles.map((s) => [s.action, s.spec.name])).toEqual([['update', 'type/title'], ['create', 'type/alias']]);
    expect(plan.styles[0].spec).toMatchObject({ size: 24, letterSpacing: { unit: 'PERCENT', value: -2 }, bind: { fontSize: { collection: 'New', name: 'size/lg' } } });
  });
});
