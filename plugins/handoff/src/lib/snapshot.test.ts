import { describe, expect, it } from 'vitest';
import { sampleEmail, sampleToolRow } from './sample';
import { blankNode, cornersEqual, countNodes, eachNode, gradientAngle, hasStroke, inFlow, isItalicStyle, layoutLabel, round2, sidesEqual, topSolid, weightFromStyle, type SnapPaint } from './snapshot';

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

describe('gradientAngle', () => {
  it('reads left to right from the identity transform', () => {
    expect(gradientAngle([[1, 0, 0], [0, 1, 0]], 100, 100)).toBe(90);
  });
  it('reads top to bottom, which is how Figma makes a new gradient', () => {
    expect(gradientAngle([[0, 1, 0], [-1, 0, 1]], 100, 100)).toBe(180);
  });
  it('reads right to left and bottom to top', () => {
    expect(gradientAngle([[-1, 0, 1], [0, -1, 1]], 100, 100)).toBe(270);
    expect(gradientAngle([[0, -1, 1], [1, 0, 0]], 100, 100)).toBe(0);
  });
  it('accounts for the shape of the layer on a diagonal', () => {
    // Corner to corner: 45 degrees on a square, flatter on a wide box.
    const diagonal = [[0.5, 0.5, 0], [-0.5, 0.5, 0.5]];
    expect(gradientAngle(diagonal, 100, 100)).toBe(135);
    expect(gradientAngle(diagonal, 300, 100)).toBe(108);
  });
  it('falls back to top to bottom for a transform that cannot be inverted', () => {
    expect(gradientAngle([[0, 0, 0], [0, 0, 0]], 10, 10)).toBe(180);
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
