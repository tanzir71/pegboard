import { describe, expect, it } from 'vitest';
import { sampleEmail, sampleToolRow } from './sample';
import { blankNode, cornersEqual, cornerStops, countNodes, eachNode, gradientPlace, hasStroke, inFlow, isItalicStyle, layoutLabel, round2, sidesEqual, tidyCells, topSolid, trimStops, weightFromStyle, type SnapNode, type SnapPaint } from './snapshot';

describe('weightFromStyle', () => {
  it('reads the weight out of a font style name', () => {
    expect(weightFromStyle('Regular')).toBe(400);
    expect(weightFromStyle('Italic')).toBe(400);
    expect(weightFromStyle('Thin')).toBe(100);
    expect(weightFromStyle('Extra Light')).toBe(200);
    expect(weightFromStyle('Light Italic')).toBe(300);
    expect(weightFromStyle('Medium')).toBe(500);
    expect(weightFromStyle('SemiBold')).toBe(600);
    expect(weightFromStyle('Semi Bold Italic')).toBe(600);
    expect(weightFromStyle('Bold')).toBe(700);
    expect(weightFromStyle('Extra-Bold')).toBe(800);
    expect(weightFromStyle('Black')).toBe(900);
  });
  it('spots italics', () => {
    expect(isItalicStyle('Semi Bold Italic')).toBe(true);
    expect(isItalicStyle('Oblique')).toBe(true);
    expect(isItalicStyle('Bold')).toBe(false);
  });
});

describe('gradientPlace', () => {
  const linear = (m: number[][], w = 100, h = 100) => gradientPlace('linear', m, w, h);
  it('reads the four plain directions', () => {
    expect(linear([[1, 0, 0], [0, 1, 0]])).toEqual({ angle: 90 });
    // How Figma makes a new gradient.
    expect(linear([[0, 1, 0], [-1, 0, 1]])).toEqual({ angle: 180 });
    expect(linear([[-1, 0, 1], [0, -1, 1]])).toEqual({ angle: 270 });
    expect(linear([[0, -1, 1], [1, 0, 0]])).toEqual({ angle: 0 });
  });
  it('turns the lines of one colour with the shape of the layer', () => {
    // From corner to corner. In a wide box the lines stay on the other two corners, so the angle is steeper than the handles.
    const diagonal = [[0.5, 0.5, 0], [-0.5, 0.5, 0.5]];
    expect(linear(diagonal)).toEqual({ angle: 135 });
    expect(linear(diagonal, 300, 100)).toEqual({ angle: 161.6 });
  });
  it('keeps how far the corners lie from the ends of the handles', () => {
    // Handles from a quarter to three quarters of the width.
    const place = linear([[2, 0, -0.5], [0, 1, 0]]);
    expect(place).toEqual({ angle: 90, reach: [-0.5, 1.5] });
    const stops = [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }, { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }];
    expect(cornerStops({ stops, reach: place.reach }).map((s) => s.position)).toEqual([0.25, 0.75]);
    expect(cornerStops({ stops }).map((s) => s.position)).toEqual([0, 1]);
  });
  it('falls back to top to bottom for a transform that cannot be inverted', () => {
    expect(linear([[0, 0, 0], [0, 0, 0]], 10, 10)).toEqual({ angle: 180 });
    expect(gradientPlace('radial', [[0, 0, 0], [0, 0, 0]], 10, 10)).toEqual({ angle: 90 });
  });
  it('finds the middle and the radii of a radial gradient', () => {
    expect(gradientPlace('radial', [[1, 0, 0], [0, 1, 0]], 200, 100)).toEqual({ angle: 90 });
    // Half as big, in the top left quarter.
    expect(gradientPlace('radial', [[2, 0, 0], [0, 2, 0]], 200, 100)).toEqual({ angle: 90, oval: { x: 0.25, y: 0.25, rx: 0.25, ry: 0.25 } });
    // A quarter turn swaps the two radii and leaves the picture as it was.
    expect(gradientPlace('radial', [[0, 1, 0], [-1, 0, 1]], 200, 100)).toEqual({ angle: 180 });
  });
  it('reads where an angular gradient starts', () => {
    expect(gradientPlace('angular', [[1, 0, 0], [0, 1, 0]], 100, 100)).toEqual({ angle: 90 });
    expect(gradientPlace('angular', [[0, -1, 1], [1, 0, 0]], 100, 100)).toEqual({ angle: 0 });
  });
});

describe('trimStops', () => {
  const stop = (position: number, r: number) => ({ position, color: { r, g: 0, b: 0, a: 1 } });
  it('cuts a gradient off at the edges with the colour it has there', () => {
    expect(trimStops([stop(-1, 0), stop(1, 1)])).toEqual([stop(0, 0.5), stop(1, 1)]);
    expect(trimStops([stop(0.5, 0), stop(1.5, 1)])).toEqual([stop(0, 0), stop(0.5, 0), stop(1, 0.5)]);
    expect(trimStops([stop(2, 0), stop(3, 1)])).toEqual([stop(0, 0), stop(1, 0)]);
  });
  it('leaves one that fits alone', () => {
    expect(trimStops([stop(0.2, 0), stop(1, 1)])).toEqual([stop(0.2, 0), stop(1, 1)]);
  });
});

describe('tidyCells', () => {
  const cell = (column: number, row: number, columnSpan = 1, rowSpan = 1) => blankNode({ cell: { column, row, columnSpan, rowSpan } });
  const flows = (cells: SnapNode[], columns: number) => {
    tidyCells(cells, columns);
    return cells.map((c) => c.cell!.flows === true);
  };
  it('knows when a grid fills itself the same way', () => {
    expect(flows([cell(1, 1), cell(2, 1), cell(1, 2)], 2)).toEqual([true, true, true]);
    expect(flows([cell(1, 1, 2), cell(1, 2), cell(2, 2)], 2)).toEqual([true, true, true]);
    expect(flows([cell(1, 1, 1, 2), cell(2, 1), cell(2, 2)], 2)).toEqual([true, true, true]);
  });
  it('keeps every place written when one cell was skipped or the order differs', () => {
    expect(flows([cell(1, 1), cell(1, 2)], 2)).toEqual([false, false]);
    expect(flows([cell(2, 1), cell(1, 1)], 2)).toEqual([false, false]);
    expect(flows([cell(1, 1, 3)], 2)).toEqual([false]);
  });
});

describe('tree helpers', () => {
  const row = sampleToolRow();
  it('counts layers', () => {
    expect(row.count).toBe(9);
    expect(countNodes(row.root)).toBe(9);
    expect(countNodes(sampleEmail().root)).toBe(8);
  });
  it('visits parents before children with the right depth', () => {
    const seen: string[] = [];
    eachNode(row.root, (node, parent, depth) => seen.push(`${depth}:${node.name}<${parent ? parent.name : ''}`));
    expect(seen.slice(0, 4)).toEqual(['0:Tool Row<', '1:Tile<Tool Row', '2:Icon<Tile', '1:Copy<Tool Row']);
  });
  it('knows when a parent places its child', () => {
    const tile = row.root.children[0];
    expect(inFlow(tile, row.root)).toBe(true);
    expect(inFlow(blankNode({ absolute: true }), row.root)).toBe(false);
    expect(inFlow(tile, blankNode())).toBe(false);
    expect(inFlow(row.root, null)).toBe(false);
  });
});

describe('small readers', () => {
  it('picks the top solid paint', () => {
    const paints: SnapPaint[] = [
      { kind: 'solid', color: { r: 1, g: 0, b: 0, a: 1 } },
      { kind: 'solid', color: { r: 0, g: 0, b: 1, a: 1 } },
      { kind: 'image', scaleMode: 'fill', opacity: 1 },
    ];
    expect(topSolid(paints)?.color.b).toBe(1);
    expect(topSolid([{ kind: 'image', scaleMode: 'fill', opacity: 1 }])).toBeNull();
  });
  it('compares sides and corners', () => {
    expect(sidesEqual({ top: 4, right: 4, bottom: 4, left: 4 })).toBe(true);
    expect(sidesEqual({ top: 4, right: 8, bottom: 4, left: 8 })).toBe(false);
    expect(cornersEqual({ tl: 2, tr: 2, br: 2, bl: 2 })).toBe(true);
    expect(cornersEqual({ tl: 2, tr: 2, br: 0, bl: 0 })).toBe(false);
  });
  it('needs both a paint and a weight to call something a stroke', () => {
    expect(hasStroke(sampleToolRow().root)).toBe(true);
    expect(hasStroke(blankNode())).toBe(false);
    expect(hasStroke(blankNode({ stroke: { paints: [], weights: { top: 1, right: 1, bottom: 1, left: 1 }, align: 'inside', dashed: false } }))).toBe(false);
  });
  it('labels layouts and rounds away canvas noise', () => {
    expect(layoutLabel(sampleToolRow().root.layout)).toBe('Row');
    expect(layoutLabel({ ...sampleToolRow().root.layout, wrap: true })).toBe('Wrapping row');
    expect(layoutLabel(blankNode().layout)).toBe('None');
    expect(round2(15.999999)).toBe(16);
    expect(round2(-0.001)).toBe(0);
    expect(round2(1.005)).toBe(1);
  });
});
