import { describe, expect, it } from 'vitest';
import { arrange, column, row, words, type Box } from './boxes';
import { blankLayout, blankNode, blankText, eachNode, type SnapNode, type SnapPaint, type SnapVariable } from './snapshot';
import { DARK, LIGHT, SHEET_SECTIONS, anatomyParts, describeChange, inMode, layoutRows, modePairs, placeMarkers, sectionCounts, specSheet, stateProperty, tokenTables, variableUses, type ComponentDoc, type DocProperty } from './specSheet';

const rgba = (v: number) => ({ r: v, g: v, b: v, a: 1 });
const solid = (v: number, variable?: string): SnapPaint => (variable ? { kind: 'solid', color: rgba(v), variable } : { kind: 'solid', color: rgba(v) });
const variables: SnapVariable[] = [
  { name: 'surface', type: 'color', collection: 'Theme', collectionId: 'c1', modes: [{ id: 'l', name: 'Light', value: rgba(1) }, { id: 'd', name: 'Dark', value: rgba(0.1) }] },
  { name: 'space/2', type: 'number', collection: 'Size', collectionId: 'c2', modes: [{ id: 'x', name: 'Default', value: 8 }] },
  { name: 'unused', type: 'number', collection: 'Size', collectionId: 'c2', modes: [{ id: 'x', name: 'Default', value: 3 }] },
];

function button(over: Partial<SnapNode> = {}): SnapNode {
  const icon = blankNode({ id: 'i', name: 'Icon', kind: 'vector', type: 'VECTOR', x: 16, y: 12, width: 16, height: 16, fills: [solid(0)] });
  const text = blankNode({ id: 't', name: 'Label', kind: 'text', type: 'TEXT', x: 40, y: 10, width: 60, height: 20, fills: [solid(0)], text: blankText({ characters: 'Save', fontSize: 14, style: 'UI/Label' }) });
  return blankNode({
    id: 'b', name: 'State=Default', type: 'COMPONENT', width: 116, height: 40, fills: [solid(1, 'surface')], radius: { tl: 6, tr: 6, br: 6, bl: 6 }, sizing: { horizontal: 'hug', vertical: 'fixed' },
    layout: { ...blankLayout(), mode: 'row', gap: 8, padding: { top: 10, right: 16, bottom: 10, left: 16 } }, bound: { gap: 'space/2' }, children: [icon, text], ...over,
  });
}
const state = (label: string, drawing: SnapNode, id = label) => ({ label, picture: { id, drawing } });
const states: DocProperty = { name: 'State', type: 'variant', value: 'Default', options: [state('Default', button()), state('Hover', button({ fills: [solid(0.9)] })), { label: 'Loading', picture: null }], more: 0 };
const doc = (over: Partial<ComponentDoc> = {}): ComponentDoc => ({ name: 'Button', type: 'COMPONENT_SET', description: 'Starts an action.', base: { id: 'b', drawing: button() }, properties: [states, { name: 'Label', type: 'text', value: 'Save', options: [], more: 0 }], variables, variants: 2, ...over });

const texts = (root: SnapNode) => {
  const out: string[] = [];
  eachNode(root, (n) => {
    if (n.text) out.push(n.text.characters);
  });
  return out;
};

describe('boxes', () => {
  it('lays out hugging, filling and spread children as auto-layout does', () => {
    const box = arrange(row({ width: 300, pad: [10, 20], gap: 10, align: 'center' }, [row({ width: 50, height: 40 }, []), row({ width: 'fill', height: 20 }, []), row({ width: 'fill', height: 20 }, [])]));
    expect(box.height).toBe(60);
    expect(box.children.map((c) => [c.x, c.y, c.width])).toEqual([[20, 10, 50], [80, 20, 95], [185, 20, 95]]);
    const spread = arrange(row({ width: 200, justify: 'between' }, [row({ width: 40, height: 10 }, []), row({ width: 40, height: 10 }, [])]));
    expect(spread.children[1].x).toBe(160);
  });
  it('wraps text that fills a column and gives every layer an id', () => {
    const box = arrange(column({ width: 100 }, [words('one two three four five six seven eight', { size: 14, lineHeight: 20, width: 'fill' })]));
    expect(box.height).toBeGreaterThanOrEqual(60);
    expect(box.height % 20).toBe(0);
    expect(box.children[0].id).not.toBe('');
  });
});

describe('anatomy', () => {
  it('numbers the parts that can be seen, the container first', () => {
    const { parts, more } = anatomyParts(button());
    expect(parts.map((p) => [p.number, p.name, p.detail])).toEqual([
      [1, 'Container', 'surface, radius 6'],
      [2, 'Icon', 'Icon, 16 × 16'],
      [3, 'Label', 'UI/Label, #000000'],
    ]);
    expect(more).toBe(0);
  });
  it('walks through wrappers, stops at instances and counts a repeated one once', () => {
    const item = (id: string, y: number) => blankNode({ id, name: 'Item', type: 'INSTANCE', y, width: 100, height: 20, instance: { key: 'k', name: 'List item', props: [] }, children: [blankNode({ id: `${id}x`, name: 'Inner', kind: 'text', text: blankText({ characters: 'x' }) })] });
    const root = blankNode({ id: 'r', name: 'List', width: 100, height: 60, children: [blankNode({ id: 'w', name: 'Wrapper', width: 100, height: 60, children: [item('1', 0), item('2', 20)] })] });
    expect(anatomyParts(root).parts.map((p) => [p.name, p.detail])).toEqual([['Item', 'List item component']]);
  });
  it('keeps every number outside the component and apart from the others', () => {
    const root = button();
    const markers = placeMarkers(root, anatomyParts(root).parts);
    expect(markers).toHaveLength(3);
    for (const m of markers) expect(m.x < 0 || m.x > root.width || m.y < 0 || m.y > root.height).toBe(true);
    for (const a of markers) for (const b of markers) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(20);
    for (const m of markers) expect(Math.min(m.line.width, m.line.height)).toBe(1);
  });
});

describe('marker lines', () => {
  it('come in from the side where they cross no other part', () => {
    const part = (number: number, name: string, x: number, y: number, width: number, height: number) => ({ number, id: String(number), name, detail: '', x, y, width, height });
    // A label inside a tag: the left is taken by the tag's own number, and the title is below.
    const card = { width: 280, height: 320 };
    const parts = [part(1, 'Picture', 0, 0, 280, 140), part(2, 'Tag', 16, 156, 46, 24), part(3, 'Tag label', 24, 158, 30, 20), part(4, 'Title', 16, 188, 140, 24)];
    const sides = placeMarkers(card, parts).map((m) => m.side);
    expect(sides[1]).toBe('left');
    expect(sides[2]).toBe('right');
  });
});

describe('variables and layout', () => {
  it('says where each variable is used and what it is worth per mode', () => {
    expect(variableUses(button()).get('surface')).toBe('Fill of Container');
    expect(tokenTables(button(), variables)).toEqual([
      { collection: 'Theme', modes: ['Light', 'Dark'], rows: [{ name: 'surface', use: 'Fill of Container', values: [{ text: '#FFFFFF', color: rgba(1), alias: undefined }, { text: '#1A1A1A', color: rgba(0.1), alias: undefined }] }] },
      { collection: 'Size', modes: ['Default'], rows: [{ name: 'space/2', use: 'Gap of Container', values: [{ text: '8', alias: undefined }] }] },
    ]);
  });
  it('puts auto-layout into words, with variable names', () => {
    expect(layoutRows(button())).toEqual([{ name: 'Container', text: 'Row, gap 8 (space/2), padding 10 16, width hugs its content, 40 high' }]);
  });
  it('finds the light and dark modes and recolours a drawing', () => {
    expect(modePairs(variables)).toEqual([{ collection: 'c1', light: 'l', dark: 'd' }]);
    const dark = inMode(button(), variables, ['d']);
    expect(dark.fills[0]).toEqual({ kind: 'solid', color: rgba(0.1), variable: 'surface' });
    expect(dark.children[0].fills).toEqual([solid(0)]);
  });
});

describe('states', () => {
  it('finds the state property by name, or by its values', () => {
    expect(stateProperty(doc().properties)?.name).toBe('State');
    const named = (name: string, labels: string[]): DocProperty => ({ name, type: 'variant', value: labels[0], options: labels.map((l) => ({ label: l, picture: null })), more: 0 });
    expect(stateProperty([named('Size', ['S', 'M']), named('Mode', ['Rest', 'Hover'])])?.name).toBe('Mode');
    expect(stateProperty([named('Size', ['S', 'M']), named('Icon', ['On', 'Off'])])).toBe(null);
  });
  it('describes what changes, layer by layer', () => {
    const hover = button({ fills: [solid(0.9)], opacity: 0.5 });
    hover.children = [hover.children[1]];
    hover.children[0] = { ...hover.children[0], fills: [solid(1, 'surface')] };
    expect(describeChange(button(), hover)).toEqual(['Fill #E6E6E6', '50% opacity', 'Label: colour surface', 'Icon removed']);
    expect(describeChange(button(), button())).toEqual([]);
  });
});

describe('the sheet', () => {
  const all = { sections: SHEET_SECTIONS.map((s) => s.value), colour: '#0D7FE8' };
  it('counts what each section has to show', () => {
    const counts = sectionCounts(doc());
    expect(counts.anatomy.text).toBe('3 parts');
    expect(counts.properties.text).toBe('1 variant, 1 text');
    expect(counts.states.text).toBe('Default, Hover, Loading');
    expect(counts.styles.text).toBe('2 variables, 1 text style, 1 loose colour');
    expect(sectionCounts(doc({ properties: [] })).states.count).toBe(0);
  });
  it('writes the ticked sections in order and leaves the others out', () => {
    const sheet = specSheet(doc(), all, LIGHT, null);
    expect(sheet.children.map((c) => c.name)).toEqual(['Title', 'Anatomy', 'Properties', 'States', 'Styles and variables', 'Spacing and layout']);
    expect(specSheet(doc(), { ...all, sections: ['layout'] }, LIGHT, null).children.map((c) => c.name)).toEqual(['Title', 'Spacing and layout']);
    expect(texts(sheet)).toContain('Not made');
    expect(texts(sheet)).toContain('Fill #E6E6E6');
  });
  it('keeps everything inside the sheet', () => {
    const sheet = specSheet(doc(), all, LIGHT, null);
    const check = (node: Box) => {
      for (const child of node.children) {
        expect([child.name, child.pageX >= 0, child.pageX + child.width <= sheet.width + 0.5]).toEqual([child.name, true, true]);
        if (!child.copyOf) check(child);
      }
    };
    check(sheet);
  });
  it('holds a dark sheet in the dark mode, in its colours and its variables', () => {
    const sheet = specSheet(doc(), all, DARK, 'dark');
    expect(sheet.name).toBe('Button specs, dark');
    expect(sheet.modes).toEqual([{ collection: 'c1', mode: 'd' }]);
    expect(sheet.fills[0]).toMatchObject({ color: { r: 0x12 / 255 } });
    const copies: Box[] = [];
    eachNode(sheet, (n) => {
      if ((n as Box).copyOf) copies.push(n as Box);
    });
    expect(copies[0].children[0].fills[0]).toMatchObject({ color: { r: 0.1 } });
  });
});
