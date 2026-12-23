import { describe, expect, it } from 'vitest';
import { cellTheme, cellValues, defaultAxes, defaultRoles, missingVariants, parseSetup, parseVariantName, planSheet, propsFromItems, sheetSizes, sheetSummary, textList, valuesInWords, withRole, type VariantItem, type VariantSet } from './variants';

function item(id: string, props: Record<string, string>, width = 80, height = 32): VariantItem {
  const name = Object.keys(props)
    .map((k) => `${k}=${props[k]}`)
    .join(', ');
  return { id, name, props, width, height };
}

/** A button set: 3 sizes, 2 states, with and without an icon. "Large / Hover / Icon" was never drawn. */
const BUTTON: VariantSet = {
  id: 'set',
  name: 'Button',
  props: [
    { name: 'Size', values: ['Small', 'Medium', 'Large'] },
    { name: 'State', values: ['Default', 'Hover'] },
    { name: 'Icon', values: ['False', 'True'] },
  ],
  items: [
    item('s-d-f', { Size: 'Small', State: 'Default', Icon: 'False' }, 64, 24),
    item('m-d-f', { Size: 'Medium', State: 'Default', Icon: 'False' }, 80, 32),
    item('l-d-f', { Size: 'Large', State: 'Default', Icon: 'False' }, 96, 40),
    item('s-h-f', { Size: 'Small', State: 'Hover', Icon: 'False' }, 64, 24),
    item('m-h-f', { Size: 'Medium', State: 'Hover', Icon: 'False' }, 80, 32),
    item('l-h-f', { Size: 'Large', State: 'Hover', Icon: 'False' }, 96, 40),
    item('s-d-t', { Size: 'Small', State: 'Default', Icon: 'True' }, 84, 24),
    item('m-d-t', { Size: 'Medium', State: 'Default', Icon: 'True' }, 104, 32),
    item('l-d-t', { Size: 'Large', State: 'Default', Icon: 'True' }, 124, 40),
    item('s-h-t', { Size: 'Small', State: 'Hover', Icon: 'True' }, 84, 24),
    item('m-h-t', { Size: 'Medium', State: 'Hover', Icon: 'True' }, 104, 32),
  ],
};

describe('parseVariantName', () => {
  it('reads properties out of a variant name', () => {
    expect(parseVariantName('Size=Large, State=Hover')).toEqual({ Size: 'Large', State: 'Hover' });
    expect(parseVariantName('Has icon = True,Label=A=B')).toEqual({ 'Has icon': 'True', Label: 'A=B' });
    expect(parseVariantName('Plain name')).toEqual({});
  });
  it('rebuilds the property list from the variants, in first-seen order', () => {
    expect(propsFromItems(BUTTON.items)).toEqual(BUTTON.props);
  });
});

describe('defaultAxes', () => {
  it('puts the property with the most values across and the next one down', () => {
    expect(defaultAxes(BUTTON.props)).toEqual({ columns: 'Size', rows: 'State' });
    expect(defaultAxes([{ name: 'State', values: ['A', 'B'] }])).toEqual({ columns: 'State', rows: null });
    expect(defaultAxes([])).toEqual({ columns: null, rows: null });
  });
});

describe('planSheet', () => {
  const plan = planSheet(BUTTON, 'Size', 'State');
  it('runs one property across and one down', () => {
    expect(plan.columns).toEqual(['Small', 'Medium', 'Large']);
    expect(plan.rows).toEqual(['Default', 'Hover']);
  });
  it('stacks the remaining property as groups with a heading each', () => {
    expect(plan.groups.map((g) => g.heading)).toEqual(['Icon: False', 'Icon: True']);
    expect(plan.groups[0].cells).toEqual([
      ['s-d-f', 'm-d-f', 'l-d-f'],
      ['s-h-f', 'm-h-f', 'l-h-f'],
    ]);
  });
  it('leaves a combination that does not exist empty', () => {
    expect(plan.groups[1].cells).toEqual([
      ['s-d-t', 'm-d-t', 'l-d-t'],
      ['s-h-t', 'm-h-t', null],
    ]);
    expect(plan.filled).toBe(11);
    expect(plan.empty).toBe(1);
    expect(plan.unplaced).toBe(0);
  });
  it('makes one group per combination when two properties are left over', () => {
    const across = planSheet(BUTTON, 'Size', null);
    expect(across.rows).toEqual(['']);
    expect(across.groups.map((g) => g.heading)).toEqual(['State: Default, Icon: False', 'State: Default, Icon: True', 'State: Hover, Icon: False', 'State: Hover, Icon: True']);
    expect(across.groups[3].cells).toEqual([['s-h-t', 'm-h-t', null]]);
  });
  it('swaps the axes when asked', () => {
    const swapped = planSheet(BUTTON, 'Icon', 'Size');
    expect(swapped.columns).toEqual(['False', 'True']);
    expect(swapped.rows).toEqual(['Small', 'Medium', 'Large']);
    expect(swapped.groups.map((g) => g.heading)).toEqual(['State: Default', 'State: Hover']);
    expect(swapped.groups[1].cells[2]).toEqual(['l-h-f', null]);
  });
  it('handles a set with a single property, and no properties at all', () => {
    const single: VariantSet = { id: 's', name: 'Tag', props: [{ name: 'Tone', values: ['Info', 'Warn'] }], items: [item('a', { Tone: 'Info' }), item('b', { Tone: 'Warn' })] };
    const one = planSheet(single, 'Tone', null);
    expect(one.groups).toEqual([{ heading: '', cells: [['a', 'b']] }]);
    const none = planSheet(single, null, null);
    expect(none.columns).toEqual(['']);
    expect(none.groups.map((g) => g.heading)).toEqual(['Tone: Info', 'Tone: Warn']);
  });
  it('ignores the row property when it is the same as the column property', () => {
    const same = planSheet(BUTTON, 'Size', 'Size');
    expect(same.rowProp).toBeNull();
    expect(same.rows).toEqual(['']);
  });
  it('places only the first of two variants with the same values, and counts the other', () => {
    const clash: VariantSet = { ...BUTTON, items: BUTTON.items.concat(item('again', { Size: 'Small', State: 'Default', Icon: 'False' })) };
    const result = planSheet(clash, 'Size', 'State');
    expect(result.groups[0].cells[0][0]).toBe('s-d-f');
    expect(result.unplaced).toBe(1);
    expect(result.filled).toBe(11);
  });
  it('adds a value that a variant uses but the set did not declare', () => {
    const extra: VariantSet = { ...BUTTON, items: BUTTON.items.concat(item('xl', { Size: 'Huge', State: 'Default', Icon: 'False' })) };
    expect(planSheet(extra, 'Size', 'State').columns).toEqual(['Small', 'Medium', 'Large', 'Huge']);
  });
});

describe('sheetSizes', () => {
  const plan = planSheet(BUTTON, 'Size', 'State');
  it('sizes each column to its widest variant across every group, plus padding', () => {
    expect(sheetSizes(plan, BUTTON.items, 16).columnWidths).toEqual([84 + 32, 104 + 32, 124 + 32]);
  });
  it('sizes each row to its tallest variant, plus padding', () => {
    // The last row of the second table has no Large variant, so it only needs to fit Medium.
    expect(sheetSizes(plan, BUTTON.items, 16).rowHeights).toEqual([
      [72, 72],
      [72, 64],
    ]);
    expect(sheetSizes(planSheet(BUTTON, 'State', 'Size'), BUTTON.items, 8).rowHeights[0]).toEqual([48, 48, 56]);
  });
  it('keeps empty tracks from collapsing', () => {
    const sparse: VariantSet = { id: 's', name: 'S', props: [{ name: 'A', values: ['1', '2'] }], items: [item('a', { A: '1' }, 10, 10)] };
    expect(sheetSizes(planSheet(sparse, 'A', null), sparse.items, 0)).toEqual({ columnWidths: [48, 48], rowHeights: [[48]] });
  });
});

describe('sheetSummary', () => {
  it('describes the sheet in words', () => {
    expect(sheetSummary(planSheet(BUTTON, 'Size', 'State'))).toBe('3 columns, 2 rows, 2 tables');
    expect(sheetSummary(planSheet(BUTTON, 'Size', null))).toBe('3 columns, 1 row, 4 tables');
  });
});

/** One component's worth of extras: a switch, a text to try, a nested size and a light and dark mode. */
const RICH: VariantSet = {
  ...BUTTON,
  props: BUTTON.props.concat([
    { name: 'Count', kind: 'boolean', raw: 'Count#1:2', values: ['On', 'Off'], initial: 'Off' },
    { name: 'Label', kind: 'text', raw: 'Label#1:1', values: ['Save', 'A longer label'], initial: 'Save' },
    { name: 'Theme mode', kind: 'mode', raw: 'c1', values: ['Light', 'Dark'], modes: ['l', 'd'], initial: 'Light' },
  ]),
};

describe('properties that are not variants', () => {
  it('stay out of the sheet until they get a role', () => {
    expect(planSheet(RICH, 'Size', 'State')).toEqual(planSheet(BUTTON, 'Size', 'State'));
    expect(defaultRoles(RICH)).toEqual({ Size: 'columns', State: 'rows', Icon: 'groups', Count: 'off', Label: 'off', 'Theme mode': 'off' });
  });
  it('repeat a variant along an axis and say what to set on each copy', () => {
    const plan = planSheet(RICH, 'Theme mode', 'Size', ['Count']);
    expect(plan.columns).toEqual(['Light', 'Dark']);
    expect(plan.groups.map((g) => g.heading)).toEqual(['Count: On', 'Count: Off']);
    // State and Icon have no role, so only their first values are shown.
    expect(plan.groups[0].cells).toEqual([['s-d-f', 's-d-f'], ['m-d-f', 'm-d-f'], ['l-d-f', 'l-d-f']]);
    expect(plan.filled).toBe(12);
    expect(plan.unplaced).toBe(0);
    expect(cellValues(RICH, plan, plan.groups[1], 2, 1)).toEqual({ Count: 'Off', 'Theme mode': 'Dark' });
  });
  it('gives a cell the ground its mode asks for', () => {
    expect(cellTheme(RICH, { 'Theme mode': 'Dark' }, 'light')).toBe('dark');
    expect(cellTheme(RICH, { 'Theme mode': 'Light' }, 'dark')).toBe('light');
    expect(cellTheme(RICH, { Count: 'On' }, 'dark')).toBe('dark');
  });
  it('lets a component without variants run its first property across', () => {
    const one: VariantSet = { id: 'c', name: 'Tag', props: RICH.props.slice(3), items: [item('c', {})] };
    expect(defaultRoles(one)).toEqual({ Count: 'columns', Label: 'off', 'Theme mode': 'off' });
    expect(planSheet(one, 'Count', null, []).groups).toEqual([{ heading: '', cells: [['c', 'c']] }]);
  });
  it('reads texts from one line', () => {
    expect(textList(' Save | Cancel||Save |A longer label ')).toEqual(['Save', 'Cancel', 'A longer label']);
  });
});

describe('roles', () => {
  const roles = defaultRoles(RICH);
  it('swap when an axis is given to the property on the other one', () => {
    expect(withRole(RICH, roles, 'State', 'columns')).toMatchObject({ State: 'columns', Size: 'rows' });
  });
  it('push a variant to groups and an extra off the sheet when they lose their axis', () => {
    const next = withRole(RICH, roles, 'Theme mode', 'columns');
    expect(next).toMatchObject({ 'Theme mode': 'columns', Size: 'groups', State: 'rows' });
    expect(withRole(RICH, next, 'Size', 'columns')).toMatchObject({ Size: 'columns', 'Theme mode': 'off' });
  });
  it('start from the sheet that was built before', () => {
    const setup = parseSetup(JSON.stringify({ columns: 'Theme mode', rows: 'Size', groups: ['State'], texts: { Label: ['Save', 3] } }));
    expect(setup?.texts).toEqual({ Label: ['Save'] });
    expect(defaultRoles(RICH, setup)).toEqual({ Size: 'rows', State: 'groups', Icon: 'off', Count: 'off', Label: 'off', 'Theme mode': 'columns' });
    expect(parseSetup('')).toBe(null);
    expect(parseSetup('{"columns"')).toBe(null);
  });
});

describe('missingVariants', () => {
  it('lists each missing combination with the variant closest to it', () => {
    expect(missingVariants(RICH)).toEqual([{ name: 'Size=Large, State=Hover, Icon=True', props: { Size: 'Large', State: 'Hover', Icon: 'True' }, from: 'l-h-f', differs: ['Icon: True'] }]);
  });
  it('prefers the variant that shares the earlier properties', () => {
    const sparse: VariantSet = { ...BUTTON, items: BUTTON.items.filter((i) => ['s-d-f', 'l-d-f', 's-h-f'].indexOf(i.id) !== -1) };
    const large = missingVariants(sparse)?.find((m) => m.name === 'Size=Large, State=Hover, Icon=False');
    expect(large?.from).toBe('l-d-f');
  });
  it('gives up on a set nobody meant to complete', () => {
    const values = Array.from({ length: 20 }, (_v, i) => String(i));
    expect(missingVariants({ ...BUTTON, props: ['a', 'b', 'c'].map((name) => ({ name, values })) })).toBe(null);
  });
  it('names the property where the value says nothing alone', () => {
    expect(valuesInWords({ Size: 'Large', State: 'Hover', Icon: 'True' })).toBe('Large, Hover, Icon true');
  });
});
