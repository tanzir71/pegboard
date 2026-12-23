import { describe, expect, it } from 'vitest';
import { compose, composeColor, drawableName } from './compose';
import { blankLayout, blankNode, blankText, type SnapNode, type SnapPaint } from './snapshot';
import { gradientPoints, swiftColor, swiftui } from './swiftui';

const BLUE = { r: 0x0d / 255, g: 0.6, b: 1, a: 1 };
const blue: SnapPaint = { kind: 'solid', color: BLUE, variable: 'accent/brand' };
const line = (r: number) => ({ tl: r, tr: r, br: r, bl: r });

const button = (over: Partial<SnapNode> = {}) =>
  blankNode({
    name: 'Button', width: 272, height: 40, sizing: { horizontal: 'fill', vertical: 'hug' }, radius: line(8), fills: [blue],
    layout: { ...blankLayout(), mode: 'row', gap: 8, justify: 'center', align: 'center', padding: { top: 10, right: 16, bottom: 10, left: 16 } }, bound: { gap: 'space/2' },
    children: [blankNode({ id: 'a' }), blankNode({ id: 'b' })], ...over,
  });
const label = (over = {}, node: Partial<SnapNode> = {}) =>
  blankNode({ name: 'Label', kind: 'text', type: 'TEXT', width: 80, height: 20, sizing: { horizontal: 'hug', vertical: 'hug' }, fills: [blue], text: blankText({ characters: 'Say "hi"\nfor $5', fontFamily: 'Inter', fontSize: 14, fontWeight: 600, lineHeight: { unit: 'px', value: 20 }, style: 'Label/M', ...over }), ...node });

/** Brackets close in the order they were opened, outside strings and comments. */
function balanced(code: string): boolean {
  const open: string[] = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  for (const raw of code.split('\n')) {
    const text = raw.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\/\/.*$/, '');
    for (const ch of text) {
      if ('([{'.indexOf(ch) !== -1) open.push(ch);
      else if (pairs[ch] && open.pop() !== pairs[ch]) return false;
    }
    if ((text.match(/"/g) || []).length % 2 !== 0) return false;
  }
  return open.length === 0;
}

const SHAPES: SnapNode[] = [
  button(),
  label(),
  label({ italic: true, truncate: true, maxLines: 2, decoration: 'underline', textCase: 'upper', alignH: 'center', letterSpacing: { unit: 'percent', value: 2 } }),
  button({ layout: { ...blankLayout(), mode: 'column', gap: 0, justify: 'between', align: 'end' }, stroke: { paints: [blue], weights: { top: 0, right: 0, bottom: 1, left: 0 }, align: 'inside', dashed: false } }),
  button({ layout: { ...blankLayout(), mode: 'grid', columns: 3, gap: 12, crossGap: 16 }, radius: { tl: 8, tr: 8, br: 0, bl: 0 }, clips: true }),
  button({ layout: { ...blankLayout(), mode: 'row', wrap: true, gap: 8, crossGap: 4 }, opacity: 0.5, rotation: 15 }),
  blankNode({ name: 'Photo', kind: 'rect', width: 100, height: 60, radius: line(6), fills: [{ kind: 'image', scaleMode: 'fill', opacity: 1 }], alt: 'A "red" door' }),
  blankNode({ name: 'Icon / Check', kind: 'vector', type: 'VECTOR', width: 24, height: 24, fills: [blue] }),
  blankNode({ name: 'Dot', kind: 'ellipse', width: 8, height: 8, fills: [{ kind: 'gradient', type: 'radial', angle: 0, opacity: 1, stops: [{ position: 0, color: BLUE }, { position: 1, color: { ...BLUE, a: 0 } }] }] }),
  button({ effects: [{ kind: 'drop-shadow', x: 0, y: 4, blur: 12, spread: 1, color: { r: 0, g: 0, b: 0, a: 0.2 } }, { kind: 'inner-shadow', x: 0, y: 1, blur: 2, spread: 0, color: { r: 1, g: 1, b: 1, a: 0.5 } }, { kind: 'layer-blur', x: 0, y: 0, blur: 4, spread: 0 }] }),
];

describe('swiftui', () => {
  it('writes a stack with its modifiers from the inside out', () => {
    expect(swiftui(button())).toBe(
      [
        'HStack(alignment: .center, spacing: 8) {',
        '    // 2 layers',
        '}',
        '    .padding(.horizontal, 16)',
        '    .padding(.vertical, 10)',
        '    .frame(maxWidth: .infinity)',
        '    .background(Color(red: 0.051, green: 0.6, blue: 1), in: RoundedRectangle(cornerRadius: 8)) // accent/brand',
      ].join('\n'),
    );
  });
  it('writes text with its font, weight and escaped words', () => {
    const code = swiftui(label());
    expect(code.split('\n').slice(0, 5)).toEqual([
      'Text("Say \\"hi\\"\\nfor $5")',
      '    .font(.custom("Inter", size: 14)) // Label/M',
      '    .fontWeight(.semibold)',
      '    .lineSpacing(3.2) // line height 20',
      '    .foregroundStyle(Color(red: 0.051, green: 0.6, blue: 1)) // accent/brand',
    ]);
  });
  it('halves the blur of a shadow, and draws a border on one side', () => {
    expect(swiftui(SHAPES[9])).toContain('.shadow(color: Color.black.opacity(0.2), radius: 6, x: 0, y: 4)');
    expect(swiftui(SHAPES[3])).toContain('.overlay(alignment: .bottom) { Rectangle().fill(Color(red: 0.051, green: 0.6, blue: 1)).frame(height: 1) } // accent/brand');
  });
  it('writes a line as the thin box it looks like', () => {
    const line = blankNode({ name: 'Rule', kind: 'line', type: 'LINE', width: 0, height: 40, line: { upright: true, before: false }, stroke: { paints: [blue], weights: { top: 2, right: 2, bottom: 2, left: 2 }, align: 'center', dashed: false } });
    expect(swiftui(line)).toContain('.fill(Color(red: 0.051, green: 0.6, blue: 1))');
    expect(swiftui(line)).toContain('.frame(width: 2, height: 40)');
    expect(compose(line, null)).toContain('width = 2.dp');
  });
  it('keeps the ends of a gradient whose handles stop short of the corners', () => {
    expect(gradientPoints(90, 200, 100, [-0.5, 1.5])).toEqual({ start: [0.25, 0.5], end: [0.75, 0.5] });
  });
  it('turns a CSS angle into start and end points', () => {
    expect(gradientPoints(180, 200, 100)).toEqual({ start: [0.5, 0], end: [0.5, 1] });
    expect(gradientPoints(90, 200, 100)).toEqual({ start: [0, 0.5], end: [1, 0.5] });
    expect(gradientPoints(135, 100, 100)).toEqual({ start: [0, 0], end: [1, 1] });
  });
  it('names plain colours', () => {
    expect(swiftColor({ r: 1, g: 1, b: 1, a: 0.5 })).toBe('Color.white.opacity(0.5)');
  });
});

describe('compose', () => {
  it('writes a row that fills a column', () => {
    const parent = blankNode({ layout: { ...blankLayout(), mode: 'column' } });
    expect(compose(button(), parent)).toBe(
      [
        'Row(',
        '    modifier = Modifier',
        '        .fillMaxWidth()',
        '        .background(Color(0xFF0D99FF), RoundedCornerShape(8.dp)) // accent/brand',
        '        .padding(horizontal = 16.dp, vertical = 10.dp),',
        '    horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), // space/2',
        '    verticalAlignment = Alignment.CenterVertically,',
        ') {',
        '    // 2 layers',
        '}',
      ].join('\n'),
    );
  });
  it('takes a share of a row instead of its whole width', () => {
    expect(compose(button(), blankNode({ layout: { ...blankLayout(), mode: 'row' } }))).toContain('.weight(1f)');
  });
  it('writes text, with the comma in front of a comment', () => {
    const code = compose(label(), null);
    expect(code).toContain('    text = "Say \\"hi\\"\\nfor \\$5",');
    expect(code).toContain('    color = Color(0xFF0D99FF), // accent/brand');
    expect(code).toContain('    fontWeight = FontWeight.SemiBold,');
    expect(code).toContain('    lineHeight = 20.sp,');
  });
  it('keeps a comma out of a comment that ends a chain', () => {
    const code = compose(button({ layout: { ...blankLayout(), mode: 'row' }, bound: {}, children: [] }), null);
    expect(code).toContain('        .background(Color(0xFF0D99FF), RoundedCornerShape(8.dp)), // accent/brand');
  });
  it('makes names Android accepts', () => {
    expect(drawableName('Icon / Check')).toBe('icon_check');
    expect(drawableName('2x Größe')).toMatch(/^[a-z][a-z0-9_]*$/);
    expect(composeColor({ r: 1, g: 0, b: 0, a: 0.5 })).toBe('Color(0x80FF0000)');
  });
});

describe('both', () => {
  it('leave no bracket or quote open, whatever the layer', () => {
    for (const node of SHAPES) {
      expect([node.name, balanced(swiftui(node))]).toEqual([node.name, true]);
      expect([node.name, balanced(compose(node, null))]).toEqual([node.name, true]);
    }
  });
});
