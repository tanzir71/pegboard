import { describe, expect, it } from 'vitest';
import { distanceBetween, distanceLabel, inspectSections, pageBox } from './inspect';
import { sampleToolRow } from './sample';
import { blankNode, blankText } from './snapshot';

const row = sampleToolRow().root;
const section = (node: ReturnType<typeof blankNode>, title: string) => inspectSections(node).filter((s) => s.title === title)[0];

describe('inspectSections', () => {
  it('reads size, position and resizing', () => {
    expect(section(row, 'Size and position').rows).toEqual([
      { label: 'Width', value: '336px' },
      { label: 'Height', value: '56px' },
      { label: 'X', value: '100px' },
      { label: 'Y', value: '100px' },
      { label: 'Resizing', value: 'Fixed width, hug height' },
    ]);
  });
  it('reads layout and spacing with the variables behind them', () => {
    expect(section(row, 'Layout and spacing').rows).toEqual([
      { label: 'Direction', value: 'Row' },
      { label: 'Gap', value: '12px', note: 'space/3' },
      { label: 'Padding top', value: '12px' },
      { label: 'Padding right', value: '16px', note: 'space/4' },
      { label: 'Padding bottom', value: '12px' },
      { label: 'Padding left', value: '16px', note: 'space/4' },
      { label: 'Align', value: 'start on the main axis, center across' },
    ]);
  });
  it('reads fills and strokes with hex and the variable or style name', () => {
    expect(section(row, 'Fills and strokes').rows).toEqual([
      { label: 'Fill', value: '#FFFFFF', swatch: '#FFFFFF', note: 'surface/card' },
      { label: 'Stroke', value: '#D8DDE3', swatch: '#D8DDE3', note: 'surface/border' },
      { label: 'Stroke weight', value: '0px 0px 1px 0px' },
      { label: 'Stroke position', value: 'inside' },
    ]);
  });
  it('falls back to the style name when no variable is bound, and writes alpha into the hex', () => {
    const node = blankNode({ fills: [{ kind: 'solid', color: { r: 1, g: 0, b: 0, a: 0.5 } }], fillStyle: 'Brand/Red 50' });
    expect(section(node, 'Fills and strokes').rows).toEqual([{ label: 'Fill', value: '#FF000080', swatch: 'rgba(255, 0, 0, 0.5)', note: 'Brand/Red 50' }]);
  });
  it('reads typography', () => {
    const title = row.children[1].children[0];
    expect(section(title, 'Typography').rows).toEqual([
      { label: 'Text style', value: 'UI/Label' },
      { label: 'Font', value: 'Inter Medium' },
      { label: 'Size', value: '13px' },
      { label: 'Weight', value: '500' },
      { label: 'Line height', value: '18px' },
      { label: 'Align', value: 'left, top' },
      { label: 'Characters', value: 'Lint' },
    ]);
    const tag = row.children[2].children[0];
    const rows = section(tag, 'Typography').rows;
    expect(rows).toContainEqual({ label: 'Letter spacing', value: '6%' });
    expect(rows).toContainEqual({ label: 'Case', value: 'upper' });
  });
  it('reads radius, opacity and effects', () => {
    const node = blankNode({
      radius: { tl: 8, tr: 8, br: 0, bl: 0 },
      opacity: 0.4,
      effectStyle: 'Elevation/2',
      effects: [
        { kind: 'drop-shadow', color: { r: 0, g: 0, b: 0, a: 0.25 }, x: 0, y: 4, blur: 12, spread: 0 },
        { kind: 'layer-blur', x: 0, y: 0, blur: 8, spread: 0 },
        { kind: 'other', label: 'noise', x: 0, y: 0, blur: 0, spread: 0 },
      ],
    });
    expect(section(node, 'Radius and opacity').rows).toEqual([
      { label: 'Radius', value: '8px 8px 0px 0px' },
      { label: 'Opacity', value: '40%' },
    ]);
    expect(section(node, 'Effects').rows).toEqual([
      { label: 'Drop shadow', value: '0 4 12 0 #00000040', swatch: 'rgba(0, 0, 0, 0.25)', note: 'Elevation/2' },
      { label: 'Layer blur', value: '8px' },
      { label: 'Effect', value: 'noise, not converted' },
    ]);
  });
  it('leaves out groups that have nothing in them', () => {
    const plain = blankNode({ kind: 'text', type: 'TEXT', text: blankText({ characters: 'x' }) });
    expect(inspectSections(plain).map((s) => s.title)).toEqual(['Size and position', 'Typography']);
  });
});

describe('distanceBetween', () => {
  const a = { x: 0, y: 0, width: 100, height: 40 };
  it('measures the space between two layers side by side', () => {
    expect(distanceBetween(a, { x: 124, y: 0, width: 50, height: 40 })).toEqual({ horizontal: 24, vertical: -40, relation: 'apart' });
    expect(distanceBetween({ x: 124, y: 0, width: 50, height: 40 }, a)).toEqual({ horizontal: 24, vertical: -40, relation: 'apart' });
  });
  it('measures diagonally placed layers on both axes', () => {
    expect(distanceBetween(a, { x: 110, y: 56, width: 20, height: 20 })).toEqual({ horizontal: 10, vertical: 16, relation: 'apart' });
  });
  it('reports touching edges as zero', () => {
    expect(distanceBetween(a, { x: 100, y: 0, width: 20, height: 40 }).horizontal).toBe(0);
  });
  it('reports overlap as a negative distance', () => {
    expect(distanceBetween(a, { x: 90, y: 30, width: 40, height: 40 })).toEqual({ horizontal: -10, vertical: -10, relation: 'overlap' });
  });
  it('gives the four margins when one layer is inside the other', () => {
    expect(distanceBetween(a, { x: 16, y: 8, width: 60, height: 20 })).toEqual({ horizontal: -60, vertical: -20, relation: 'inside', insets: { top: 8, right: 24, bottom: 12, left: 16 } });
    expect(distanceBetween({ x: 16, y: 8, width: 60, height: 20 }, a).insets).toEqual({ top: 8, right: 24, bottom: 12, left: 16 });
  });
  it('reads page boxes from snapshot nodes', () => {
    const tile = row.children[0];
    const tag = row.children[2];
    expect(pageBox(tile)).toEqual({ x: 116, y: 112, width: 32, height: 32 });
    expect(distanceBetween(pageBox(tile), pageBox(tag)).horizontal).toBe(214);
  });
  it('labels a distance for people', () => {
    expect(distanceLabel(24)).toBe('24px');
    expect(distanceLabel(0)).toBe('0px, touching');
    expect(distanceLabel(-8.5)).toBe('Overlap by 8.5px');
  });
});
