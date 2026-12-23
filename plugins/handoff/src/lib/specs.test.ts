import { describe, expect, it } from 'vitest';
import { sampleEmail, sampleToolRow } from './sample';
import { blankLayout, blankNode, type SnapNode } from './snapshot';
import { DIMENSION_OFFSET, MAX_BANDS, bandLabel, collectColours, collectTextStyles, gapBands, normalizeHex, paddingBands, planSpecs, readableOn } from './specs';

const row = sampleToolRow().root;
const box = (x: number, y: number, width: number, height: number, over: Partial<SnapNode> = {}) => blankNode({ kind: 'rect', type: 'RECTANGLE', x, y, width, height, ...over });

describe('dimension lines', () => {
  const plan = planSpecs(row, { size: true, spacing: false, depth: 1 });
  it('draws the width above the frame and the height to its left, both outside', () => {
    expect(plan.lines[0]).toEqual({ x: 0, y: -DIMENSION_OFFSET, width: 336, height: 1 });
    expect(plan.lines[3]).toEqual({ x: -DIMENSION_OFFSET, y: 0, width: 1, height: 56 });
    for (const line of plan.lines) expect(line.x + line.width <= 0 || line.y + line.height <= 0).toBe(true);
  });
  it('puts a tick at each end of both lines', () => {
    expect(plan.lines).toHaveLength(6);
    expect(plan.lines[1]).toEqual({ x: 0, y: -20, width: 1, height: 8 });
    expect(plan.lines[2]).toEqual({ x: 335, y: -20, width: 1, height: 8 });
    expect(plan.lines[4]).toEqual({ x: -20, y: 0, width: 8, height: 1 });
    expect(plan.lines[5]).toEqual({ x: -20, y: 55, width: 8, height: 1 });
  });
  it('labels them with the size, hanging outside the lines', () => {
    expect(plan.labels).toEqual([
      { text: '336', x: 168, y: -24, anchorX: 'center', anchorY: 'bottom' },
      { text: '56', x: -24, y: 28, anchorX: 'right', anchorY: 'middle' },
    ]);
    expect(plan.bands).toEqual([]);
  });
});

describe('padding bands', () => {
  it('covers each padded edge once, without doubling the corners', () => {
    expect(paddingBands(row, 0, 0)).toEqual([
      { kind: 'padding', x: 0, y: 0, width: 336, height: 12, value: 12 },
      { kind: 'padding', x: 0, y: 44, width: 336, height: 12, value: 12 },
      { kind: 'padding', x: 0, y: 12, width: 16, height: 32, value: 16 },
      { kind: 'padding', x: 320, y: 12, width: 16, height: 32, value: 16 },
    ]);
  });
  it('skips sides without padding and applies the frame offset', () => {
    const frame = blankNode({ width: 100, height: 40, layout: { ...blankLayout(), mode: 'row', padding: { top: 0, right: 0, bottom: 0, left: 8 } } });
    expect(paddingBands(frame, 30, 50)).toEqual([{ kind: 'padding', x: 30, y: 50, width: 8, height: 40, value: 8 }]);
  });
});

describe('gap bands', () => {
  it('fills the space between neighbours in a row, as tall as the content area', () => {
    const bands = gapBands(row, 0, 0);
    expect(bands).toEqual([
      { kind: 'gap', x: 48, y: 12, width: 12, height: 32, value: 12 },
      { kind: 'gap', x: 250, y: 12, width: 12, height: 32, value: 12 },
      { kind: 'gap', x: 294, y: 12, width: 12, height: 32, value: 12 },
    ]);
  });
  it('fills the space between neighbours in a column', () => {
    const email = sampleEmail().root;
    const bands = gapBands(email, 0, 0);
    expect(bands).toHaveLength(5);
    expect(bands[0]).toEqual({ kind: 'gap', x: 40, y: 68, width: 520, height: 24, value: 24 });
  });
  it('measures auto spacing from where the children really are', () => {
    const frame = blankNode({ width: 300, height: 40, layout: { ...blankLayout(), mode: 'row', justify: 'between', gap: 10 }, children: [box(0, 0, 40, 40), box(260, 0, 40, 40)] });
    expect(gapBands(frame, 0, 0)).toEqual([{ kind: 'gap', x: 40, y: 0, width: 220, height: 40, value: 220 }]);
  });
  it('skips children that ignore auto-layout, touching children and wrapped lines', () => {
    const frame = blankNode({
      width: 100,
      height: 100,
      layout: { ...blankLayout(), mode: 'row', wrap: true, gap: 10, crossGap: 10 },
      children: [box(0, 0, 40, 40), box(5, 5, 10, 10, { absolute: true }), box(50, 0, 40, 30), box(0, 50, 40, 40), box(40, 50, 40, 40)],
    });
    expect(gapBands(frame, 0, 0)).toEqual([{ kind: 'gap', x: 40, y: 0, width: 10, height: 40, value: 10 }]);
  });
});

describe('bandLabel', () => {
  const pad = (width: number, height: number, value: number) => ({ kind: 'padding' as const, x: 10, y: 20, width, height, value });
  it('puts the number in the middle of a band that has room for it', () => {
    expect(bandLabel(pad(100, 24, 24), 'top')).toEqual({ text: '24', x: 60, y: 32, anchorX: 'center', anchorY: 'middle' });
    expect(bandLabel(pad(32, 60, 32), 'left')).toMatchObject({ x: 26, anchorX: 'center' });
  });
  it('pushes the number of a thin band away from the content', () => {
    expect(bandLabel(pad(100, 6, 6), 'top')).toMatchObject({ y: 26, anchorY: 'bottom' });
    expect(bandLabel(pad(100, 6, 6), 'bottom')).toMatchObject({ y: 20, anchorY: 'top' });
    expect(bandLabel(pad(12, 20, 12), 'left')).toMatchObject({ x: 22, y: 30, anchorX: 'right' });
    expect(bandLabel(pad(12, 20, 12), 'right')).toMatchObject({ x: 10, y: 30, anchorX: 'left' });
    expect(bandLabel({ ...pad(8, 20, 8), kind: 'gap' }, 'row')).toMatchObject({ x: 14, y: 40, anchorX: 'center', anchorY: 'top' });
  });
});

describe('planSpecs', () => {
  it('annotates only the selected frame at depth 1', () => {
    const plan = planSpecs(row, { size: false, spacing: true, depth: 1 });
    expect(plan.frames).toBe(1);
    expect(plan.bands).toHaveLength(7);
    expect(plan.lines).toEqual([]);
    expect(plan.labels[0]).toEqual({ text: '12', x: 168, y: 12, anchorX: 'center', anchorY: 'bottom' });
  });
  it('goes into nested frames at depth 2, offset by where they sit', () => {
    const plan = planSpecs(row, { size: false, spacing: true, depth: 2 });
    // The tag has 3 px top and bottom and 6 px side padding, and sits at 262, 18.
    expect(plan.frames).toBe(2);
    expect(plan.bands.slice(7)).toEqual([
      { kind: 'padding', x: 262, y: 18, width: 32, height: 3, value: 3 },
      { kind: 'padding', x: 262, y: 35, width: 32, height: 3, value: 3 },
      { kind: 'padding', x: 262, y: 21, width: 6, height: 14, value: 6 },
      { kind: 'padding', x: 288, y: 21, width: 6, height: 14, value: 6 },
    ]);
    expect(plan.labels).toHaveLength(plan.bands.length);
  });
  it('leaves rotated frames alone and counts them', () => {
    const turned = blankNode({ x: 10, y: 10, width: 50, height: 50, rotation: 30, layout: { ...blankLayout(), mode: 'row', padding: { top: 4, right: 4, bottom: 4, left: 4 } } });
    const plan = planSpecs(blankNode({ width: 100, height: 100, children: [turned] }), { size: false, spacing: true, depth: 3 });
    expect(plan.bands).toEqual([]);
    expect(plan.rotated).toBe(1);
  });
  it('stops at the band limit instead of flooding the canvas', () => {
    const cell = () => blankNode({ width: 10, height: 10, layout: { ...blankLayout(), mode: 'row', padding: { top: 1, right: 1, bottom: 1, left: 1 } } });
    const many: SnapNode[] = [];
    for (let i = 0; i < 200; i++) many.push(cell());
    const plan = planSpecs(blankNode({ width: 100, height: 100, children: many }), { size: false, spacing: true, depth: 2 });
    expect(plan.bands).toHaveLength(MAX_BANDS);
    expect(plan.truncated).toBe(true);
  });
});

describe('callouts', () => {
  it('lists each distinct text style, biggest first', () => {
    expect(collectTextStyles(row)).toEqual([
      { name: 'UI/Label', spec: 'Inter Medium 13/18', size: 13, count: 1 },
      { name: 'UI/Small', spec: 'Inter Regular 12/16', size: 12, count: 1 },
      { name: '', spec: 'Geist Mono Medium 11/14', size: 11, count: 1 },
    ]);
  });
  it('counts repeated use', () => {
    const copy = row.children[1];
    const twice = blankNode({ children: [copy, copy] });
    expect(collectTextStyles(twice).map((s) => s.count)).toEqual([2, 2]);
  });
  it('lists each distinct colour with its variable or style name, most used first', () => {
    expect(collectColours(row)).toEqual([
      { hex: '#12181F', name: '', count: 2 },
      { hex: '#12181F', name: 'text/primary', count: 1 },
      { hex: '#4A525E', name: 'text/muted', count: 1 },
      { hex: '#79818D', name: '', count: 1 },
      { hex: '#D8DDE3', name: 'surface/border', count: 1 },
      { hex: '#E3E6EB', name: 'surface/card-2', count: 1 },
      { hex: '#EBCE87', name: 'accent/label', count: 1 },
      { hex: '#FFFFFF', name: 'surface/card', count: 1 },
    ]);
  });
  it('uses the paint style name when no variable is bound', () => {
    const node = blankNode({ fills: [{ kind: 'solid', color: { r: 1, g: 0, b: 0, a: 1 } }], fillStyle: 'Brand/Red' });
    expect(collectColours(node)).toEqual([{ hex: '#FF0000', name: 'Brand/Red', count: 1 }]);
  });
});

describe('colour helpers', () => {
  it('picks a readable label colour', () => {
    expect(readableOn('#E5484D')).toBe('#FFFFFF');
    expect(readableOn('#12181F')).toBe('#FFFFFF');
    expect(readableOn('#EBCE87')).toBe('#12181F');
  });
  it('accepts hex the way people type it', () => {
    expect(normalizeHex('e5484d')).toBe('#E5484D');
    expect(normalizeHex('#abc')).toBe('#AABBCC');
    expect(normalizeHex('red')).toBeNull();
  });
});
