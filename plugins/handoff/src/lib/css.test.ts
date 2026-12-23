import { describe, expect, it } from 'vitest';
import { colorValue, declLines, length, nodeStyle, paddingValue, px, variableName, type CssOptions } from './css';
import { sampleToolRow } from './sample';
import { blankLayout, blankNode, blankText, type SnapNode, type SnapPaint } from './snapshot';

const PX: CssOptions = { units: 'px', useVariables: false };
const VARS: CssOptions = { units: 'px', useVariables: true };
const red: SnapPaint = { kind: 'solid', color: { r: 1, g: 0, b: 0, a: 1 } };
const blue: SnapPaint = { kind: 'solid', color: { r: 0, g: 0, b: 1, a: 1 } };
const css = (node: SnapNode, parent: SnapNode | null = null, o: CssOptions = PX) => declLines(nodeStyle(node, parent, o).decls);

describe('values', () => {
  it('writes lengths in px or rem and drops the unit on zero', () => {
    expect(length(16, 'px')).toBe('16px');
    expect(length(16, 'rem')).toBe('1rem');
    expect(length(13, 'rem')).toBe('0.8125rem');
    expect(length(0, 'rem')).toBe('0');
    expect(px(1.5)).toBe('1.5px');
  });
  it('writes colours as hex, rgba or a variable', () => {
    expect(colorValue({ r: 1, g: 0, b: 0, a: 1 }, 'brand/red', PX)).toBe('#FF0000');
    expect(colorValue({ r: 1, g: 0, b: 0, a: 0.5 }, undefined, PX)).toBe('rgba(255, 0, 0, 0.5)');
    expect(colorValue({ r: 1, g: 0, b: 0, a: 1 }, 'brand/red', VARS)).toBe('var(--brand-red)');
    expect(colorValue({ r: 1, g: 0, b: 0, a: 0.5 }, 'brand/red', VARS)).toBe('color-mix(in srgb, var(--brand-red) 50%, transparent)');
    expect(variableName('Surface/Card 2')).toBe('--surface-card-2');
  });
  it('shortens padding the way a person would', () => {
    expect(paddingValue({ top: 16, right: 16, bottom: 16, left: 16 }, 'px')).toBe('16px');
    expect(paddingValue({ top: 8, right: 16, bottom: 8, left: 16 }, 'px')).toBe('8px 16px');
    expect(paddingValue({ top: 8, right: 16, bottom: 4, left: 0 }, 'px')).toBe('8px 16px 4px 0');
    expect(paddingValue({ top: 0, right: 0, bottom: 0, left: 0 }, 'px')).toBeNull();
  });
});

describe('auto-layout to flexbox', () => {
  const row = sampleToolRow().root;
  it('writes the root row with its gap, padding, fill and bottom border', () => {
    expect(css(row, null, VARS)).toEqual([
      'display: flex;',
      'align-items: center;',
      'gap: 12px;',
      'padding: 12px 16px;',
      'width: 336px;',
      'background: var(--surface-card);',
      'border-bottom: 1px solid var(--surface-border);',
    ]);
  });
  it('keeps a fixed child from shrinking and centres its content', () => {
    expect(css(row.children[0], row)).toEqual(['display: flex;', 'justify-content: center;', 'align-items: center;', 'flex-shrink: 0;', 'width: 32px;', 'height: 32px;', 'background: #E3E6EB;']);
  });
  it('lets a fill child take the free space on the main axis and stretch on the cross axis', () => {
    const copy = row.children[1];
    expect(css(copy, row)).toEqual(['display: flex;', 'flex-direction: column;', 'align-items: flex-start;', 'flex: 1 1 0%;', 'min-width: 0;']);
    expect(css(copy.children[0], copy)).toEqual(['align-self: stretch;', 'font-family: "Inter", sans-serif;', 'font-size: 13px;', 'font-weight: 500;', 'line-height: 18px;', 'color: #12181F;']);
  });
  it('writes nothing for hug sizing, and inline-flex for a root that hugs', () => {
    const tag = row.children[2];
    expect(css(tag, row)).toEqual(['display: flex;', 'align-items: center;', 'padding: 3px 6px;', 'background: #EBCE87;']);
    expect(css(tag, null)[0]).toBe('display: inline-flex;');
  });
  it('uses space-between instead of a gap for auto spacing', () => {
    const node = blankNode({ layout: { ...blankLayout(), mode: 'row', gap: 40, justify: 'between' }, sizing: { horizontal: 'fixed', vertical: 'hug' }, width: 200 });
    expect(css(node)).toEqual(['display: flex;', 'justify-content: space-between;', 'align-items: flex-start;', 'width: 200px;']);
  });
  it('writes wrap with a row gap and a column gap', () => {
    const node = blankNode({ layout: { ...blankLayout(), mode: 'row', wrap: true, gap: 8, crossGap: 16, align: 'end' }, width: 200, height: 90 });
    expect(css(node)).toEqual(['display: flex;', 'flex-wrap: wrap;', 'align-items: flex-end;', 'gap: 16px 8px;', 'width: 200px;', 'height: 90px;']);
  });
  it('writes a grid with its column count', () => {
    const node = blankNode({ layout: { ...blankLayout(), mode: 'grid', columns: 3, gap: 8, crossGap: 8 }, sizing: { horizontal: 'hug', vertical: 'hug' } });
    expect(css(node)).toEqual(['display: grid;', 'grid-template-columns: repeat(3, minmax(0, 1fr));', 'gap: 8px;']);
  });
  it('converts lengths to rem but leaves border widths alone', () => {
    expect(css(row, null, { units: 'rem', useVariables: false })).toEqual([
      'display: flex;',
      'align-items: center;',
      'gap: 0.75rem;',
      'padding: 0.75rem 1rem;',
      'width: 21rem;',
      'background: #FFFFFF;',
      'border-bottom: 1px solid #D8DDE3;',
    ]);
  });
});

describe('frames without auto-layout', () => {
  const child = blankNode({ name: 'Badge', kind: 'rect', type: 'RECTANGLE', x: 12, y: 20, width: 40, height: 16, fills: [red] });
  const plain = blankNode({ name: 'Card', width: 200, height: 100, clips: true, children: [child] });
  it('makes the parent relative and the child absolute', () => {
    expect(css(plain)).toEqual(['position: relative;', 'width: 200px;', 'height: 100px;', 'overflow: hidden;']);
    expect(css(child, plain)).toEqual(['position: absolute;', 'left: 12px;', 'top: 20px;', 'width: 40px;', 'height: 16px;', 'background: #FF0000;']);
  });
  it('treats a child that ignores auto-layout the same way', () => {
    const floating = blankNode({ ...child, absolute: true });
    const parent = blankNode({ layout: { ...blankLayout(), mode: 'column' }, sizing: { horizontal: 'hug', vertical: 'hug' }, children: [floating] });
    expect(css(parent)[0]).toBe('position: relative;');
    expect(css(floating, parent).slice(0, 3)).toEqual(['position: absolute;', 'left: 12px;', 'top: 20px;']);
  });
  it('rotates around the corner Figma measures from', () => {
    const turned = blankNode({ ...child, rotation: 15 });
    expect(css(turned, plain).slice(-2)).toEqual(['transform-origin: 0 0;', 'transform: rotate(-15deg);']);
  });
});

describe('paint, stroke, radius, effects', () => {
  const box = (over: Partial<SnapNode>) => blankNode({ name: 'Box', kind: 'rect', type: 'RECTANGLE', sizing: { horizontal: 'hug', vertical: 'hug' }, ...over });
  it('writes a linear gradient with its angle and stops', () => {
    const paint: SnapPaint = {
      kind: 'gradient',
      type: 'linear',
      angle: 180,
      opacity: 1,
      stops: [
        { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
        { position: 1, color: { r: 0, g: 0, b: 1, a: 0.5 }, variable: 'brand/blue' },
      ],
    };
    expect(css(box({ fills: [paint] }))).toEqual(['background: linear-gradient(180deg, #FF0000 0%, rgba(0, 0, 255, 0.5) 100%);']);
    expect(css(box({ fills: [paint] }), null, VARS)).toEqual(['background: linear-gradient(180deg, #FF0000 0%, color-mix(in srgb, var(--brand-blue) 50%, transparent) 100%);']);
  });
  it('stacks several fills top first, with upper colours as flat gradients', () => {
    expect(css(box({ fills: [red, blue] }))).toEqual(['background: linear-gradient(#0000FF, #0000FF), #FF0000;']);
  });
  it('replaces an image fill with a placeholder and says which layer it was', () => {
    const style = nodeStyle(box({ name: 'Hero photo', fills: [{ kind: 'image', scaleMode: 'fill', opacity: 1 }] }), null, PX);
    expect(declLines(style.decls)).toEqual(['background-color: #E5E7EB;', 'background-size: cover;', 'background-position: center;', 'background-repeat: no-repeat;']);
    expect(style.notes).toEqual([`Image fill on "Hero photo": export it and set it as this element's background-image.`]);
  });
  it('writes inside strokes as a border and outside strokes as an outline', () => {
    const stroke = { paints: [blue], weights: { top: 2, right: 2, bottom: 2, left: 2 }, align: 'inside' as const, dashed: false };
    expect(css(box({ stroke }))).toEqual(['border: 2px solid #0000FF;']);
    expect(css(box({ stroke: { ...stroke, align: 'outside', dashed: true } }))).toEqual(['outline: 2px dashed #0000FF;']);
  });
  it('writes radius for all corners, each corner, and ellipses', () => {
    expect(css(box({ radius: { tl: 8, tr: 8, br: 8, bl: 8 } }))).toEqual(['border-radius: 8px;']);
    expect(css(box({ radius: { tl: 8, tr: 8, br: 0, bl: 0 } }))).toEqual(['border-radius: 8px 8px 0 0;']);
    expect(css(box({ kind: 'ellipse' }))).toEqual(['border-radius: 50%;']);
  });
  it('writes drop and inner shadows, blur, opacity and blend mode', () => {
    const node = box({
      opacity: 0.5,
      blend: 'multiply',
      effects: [
        { kind: 'drop-shadow', color: { r: 0, g: 0, b: 0, a: 0.25 }, x: 0, y: 4, blur: 12, spread: -2 },
        { kind: 'inner-shadow', color: { r: 1, g: 1, b: 1, a: 1 }, x: 0, y: 1, blur: 0, spread: 0 },
        { kind: 'layer-blur', x: 0, y: 0, blur: 8, spread: 0 },
        { kind: 'background-blur', x: 0, y: 0, blur: 20, spread: 0 },
      ],
    });
    expect(css(node)).toEqual(['box-shadow: 0 4px 12px -2px rgba(0, 0, 0, 0.25), inset 0 1px 0 #FFFFFF;', 'filter: blur(4px);', 'backdrop-filter: blur(10px);', 'opacity: 0.5;', 'mix-blend-mode: multiply;']);
  });
  it('draws a line as a top border', () => {
    const line = blankNode({ kind: 'line', type: 'LINE', width: 120, height: 0, stroke: { paints: [red], weights: { top: 2, right: 2, bottom: 2, left: 2 }, align: 'center', dashed: false } });
    expect(css(line)).toEqual(['width: 120px;', 'border-top: 2px solid #FF0000;']);
  });
});

describe('text', () => {
  const label = (over: Partial<ReturnType<typeof blankText>>, node: Partial<SnapNode> = {}) =>
    blankNode({ name: 'Label', kind: 'text', type: 'TEXT', sizing: { horizontal: 'fixed', vertical: 'hug' }, width: 200, fills: [red], text: blankText({ characters: 'Hello', fontSize: 16, ...over }), ...node });
  it('writes font declarations and the fill as the text colour', () => {
    expect(css(label({ fontFamily: 'IBM Plex Serif', fontStyle: 'Bold Italic', fontWeight: 700, italic: true, lineHeight: { unit: 'percent', value: 150 }, letterSpacing: { unit: 'percent', value: -2 }, alignH: 'center', textCase: 'upper', decoration: 'underline' }))).toEqual([
      'width: 200px;',
      'font-family: "IBM Plex Serif", serif;',
      'font-size: 16px;',
      'font-weight: 700;',
      'font-style: italic;',
      'line-height: 1.5;',
      'letter-spacing: -0.02em;',
      'text-align: center;',
      'text-transform: uppercase;',
      'text-decoration: underline;',
      'color: #FF0000;',
    ]);
  });
  it('keeps auto-width text on one line and uses the font line height for auto', () => {
    expect(css(label({}, { sizing: { horizontal: 'hug', vertical: 'hug' } }))).toEqual(['font-family: "Inter", sans-serif;', 'font-size: 16px;', 'font-weight: 400;', 'line-height: normal;', 'white-space: nowrap;', 'color: #FF0000;']);
  });
  it('truncates on one line or clamps to several', () => {
    expect(css(label({ truncate: true, maxLines: 1 })).slice(5, 8)).toEqual(['overflow: hidden;', 'text-overflow: ellipsis;', 'white-space: nowrap;']);
    expect(css(label({ truncate: true, maxLines: 3 })).slice(5, 9)).toEqual(['display: -webkit-box;', '-webkit-box-orient: vertical;', '-webkit-line-clamp: 3;', 'overflow: hidden;']);
  });
  it('clips a gradient to the glyphs and uses a text shadow', () => {
    const gradient: SnapPaint = { kind: 'gradient', type: 'linear', angle: 90, opacity: 1, stops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }, { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }] };
    const out = css(label({}, { fills: [gradient], effects: [{ kind: 'drop-shadow', color: { r: 0, g: 0, b: 0, a: 1 }, x: 0, y: 1, blur: 2, spread: 0 }] }));
    expect(out.slice(-5)).toEqual(['background: linear-gradient(90deg, #FF0000 0%, #0000FF 100%);', '-webkit-background-clip: text;', 'background-clip: text;', 'color: transparent;', 'text-shadow: 0 1px 2px #000000;']);
  });
});

describe('what cannot be converted', () => {
  it('leaves a vector as a sized box with a note', () => {
    const row = sampleToolRow().root;
    const icon = row.children[0].children[0];
    const style = nodeStyle(icon, row.children[0], PX);
    expect(declLines(style.decls)).toEqual(['flex-shrink: 0;', 'width: 16px;', 'height: 16px;']);
    expect(style.notes).toEqual(['Vector "Icon" is not converted: export it as SVG and place it in this box.']);
  });
  it('says when mixed values were reduced to the first', () => {
    const node = blankNode({ name: 'Rich', kind: 'text', type: 'TEXT', text: blankText({ characters: 'a' }), mixed: ['font size', 'fill'] });
    expect(nodeStyle(node, null, PX).notes).toEqual(['"Rich" mixes several values for font size, fill. The first one is used.']);
  });
});
