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
      'gap: var(--space-3);',
      'padding: 12px var(--space-4);',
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
  it('keeps text in the middle or at the end of a taller box', () => {
    const text = (alignV: 'top' | 'center' | 'bottom', vertical: 'hug' | 'fixed') => css(blankNode({ name: 'Label', kind: 'text', type: 'TEXT', width: 80, height: 60, sizing: { horizontal: 'fixed', vertical }, text: blankText({ alignV }) })).filter((d) => /^align/.test(d));
    expect(text('center', 'fixed')).toEqual(['align-content: center;']);
    expect(text('bottom', 'fixed')).toEqual(['align-content: end;']);
    expect(text('top', 'fixed').concat(text('center', 'hug'))).toEqual([]);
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
  it('keeps what does not fill its grid cell at its own size', () => {
    const parent = blankNode({ layout: { ...blankLayout(), mode: 'grid', columns: 2 } });
    const cell = { column: 2, row: 1, columnSpan: 1, rowSpan: 1 };
    const inCell = (over: Partial<SnapNode>) => css(blankNode({ name: 'Card', width: 40, height: 20, sizing: { horizontal: 'fill', vertical: 'hug' }, cell, ...over }), parent);
    expect(inCell({})).toEqual(['grid-column: 2 / span 1;', 'grid-row: 1 / span 1;', 'align-self: start;']);
    expect(inCell({ cell: { ...cell, flows: true } })).toEqual(['align-self: start;']);
    expect(inCell({ cell: { ...cell, columnSpan: 2, flows: true }, sizing: { horizontal: 'fill', vertical: 'fill' } })).toEqual(['grid-column: span 2;']);
    expect(inCell({ cell: { ...cell, flows: true, alignX: 'center', alignY: 'end' }, sizing: { horizontal: 'fixed', vertical: 'fixed' } })).toEqual(['justify-self: center;', 'align-self: end;', 'width: 40px;', 'height: 20px;']);
  });
  it('writes a grid with its column count', () => {
    const node = blankNode({ layout: { ...blankLayout(), mode: 'grid', columns: 3, gap: 8, crossGap: 8 }, sizing: { horizontal: 'hug', vertical: 'hug' } });
    expect(css(node)).toEqual(['display: inline-grid;', 'grid-template-columns: repeat(3, minmax(0, 1fr));', 'gap: 8px;']);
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
  it('moves the stops of a gradient whose handles are not at the corners, and places round ones', () => {
    const stops = [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }, { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }];
    const fill = (over: object) => css(box({ fills: [{ kind: 'gradient', type: 'linear', angle: 90, opacity: 1, stops, ...over } as SnapPaint] }))[0];
    expect(fill({ reach: [-0.5, 1.5] })).toBe('background: linear-gradient(90deg, #FF0000 25%, #0000FF 75%);');
    expect(fill({ type: 'radial' })).toBe('background: radial-gradient(50% 50% at 50% 50%, #FF0000 0%, #0000FF 100%);');
    expect(fill({ type: 'radial', oval: { x: 0.25, y: 0.5, rx: 0.3, ry: 0.6 } })).toBe('background: radial-gradient(30% 60% at 25% 50%, #FF0000 0%, #0000FF 100%);');
    expect(fill({ type: 'angular' })).toBe('background: conic-gradient(from 90deg, #FF0000 0%, #0000FF 100%);');
    expect(fill({ type: 'angular', angle: 0, oval: { x: 0.25, y: 0.5, rx: 0.5, ry: 0.5 } })).toBe('background: conic-gradient(from 0deg at 25% 50%, #FF0000 0%, #0000FF 100%);');
  });
  it('counts padding and fixed places from inside a border, as CSS does', () => {
    const dashed = { paints: [red], weights: { top: 1, right: 1, bottom: 1, left: 1 }, align: 'inside' as const, dashed: true };
    const pinned = blankNode({ name: 'Badge', kind: 'rect', x: 80, y: -10, width: 10, height: 10, absolute: true, pin: { right: true } });
    const framed = (inLayout: boolean) => blankNode({ name: 'Card', width: 100, height: 60, layout: { ...blankLayout(), mode: 'row', padding: { top: 16, right: 16, bottom: 16, left: 16 } }, stroke: { ...dashed, inLayout }, bound: { paddingLeft: 'space/4' }, children: [pinned] });
    const o: CssOptions = { units: 'px', useVariables: true, pictures: true };
    expect(css(framed(false), null, o)).toContain('padding: 15px 15px 15px calc(var(--space-4) - 1px);');
    expect(css(framed(true), null, o)).toContain('padding: 16px 16px 16px var(--space-4);');
    expect(css(pinned, framed(false), o).slice(1, 3)).toEqual(['right: 9px;', 'top: -11px;']);
  });
  it('stacks several fills top first, with upper colours as flat gradients', () => {
    expect(css(box({ fills: [red, blue] }))).toEqual(['background: linear-gradient(#0000FF, #0000FF), #FF0000;']);
  });
  it('replaces an image fill with a placeholder and says which layer it was', () => {
    const style = nodeStyle(box({ name: 'Hero photo', fills: [{ kind: 'image', scaleMode: 'fill', opacity: 1 }] }), null, PX);
    expect(declLines(style.decls)).toEqual(['background-color: #E5E7EB;', 'background-size: cover;', 'background-position: center;', 'background-repeat: no-repeat;']);
    expect(style.notes).toEqual([`Image fill on "Hero photo": export it and set it as this element's background-image.`]);
  });
  it('writes a gradient stroke as a gradient under the border, when the fill hides the rest of it', () => {
    const stops = [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }, { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }];
    const stroke = { paints: [{ kind: 'gradient', type: 'linear', angle: 90, opacity: 1, stops } as SnapPaint], weights: { top: 2, right: 2, bottom: 2, left: 2 }, align: 'inside' as const, dashed: false };
    const style = nodeStyle(box({ fills: [red], stroke }), null, PX);
    expect(declLines(style.decls)).toEqual(['background: linear-gradient(#FF0000, #FF0000) padding-box, linear-gradient(90deg, #FF0000 0%, #0000FF 100%) border-box;', 'border: 2px solid transparent;']);
    expect(style.notes).toEqual([]);
    // Nothing would hide the middle of it here.
    expect(css(box({ stroke }))).toEqual(['border: 2px solid #FF0000;']);
  });
  it('draws a line beside its place, and gives back the room its border takes', () => {
    const stroke = { paints: [red], weights: { top: 2, right: 2, bottom: 2, left: 2 }, align: 'center' as const, dashed: false };
    const line = (upright: boolean, before: boolean, over: Partial<SnapNode> = {}) =>
      blankNode({ name: 'Rule', kind: 'line', type: 'LINE', x: 10, y: 20, width: upright ? 0 : 60, height: upright ? 60 : 0, stroke, line: { upright, before }, ...over });
    const free = blankNode({ width: 200, height: 100 });
    expect(css(line(false, true), free)).toEqual(['position: absolute;', 'left: 10px;', 'top: 18px;', 'width: 60px;', 'border-top: 2px solid #FF0000;']);
    expect(css(line(true, false), free)).toEqual(['position: absolute;', 'left: 10px;', 'top: 20px;', 'height: 60px;', 'border-left: 2px solid #FF0000;']);
    expect(css(line(true, true, { pin: { right: true } }), free).slice(1, 3)).toEqual(['right: 190px;', 'top: 20px;']);
    const column = blankNode({ layout: { ...blankLayout(), mode: 'column', gap: 12 } });
    expect(css(line(false, true, { sizing: { horizontal: 'fill', vertical: 'fixed' } }), column)).toEqual(['align-self: stretch;', 'margin-top: -2px;', 'border-top: 2px solid #FF0000;']);
    const row = blankNode({ layout: { ...blankLayout(), mode: 'row', gap: 12 } });
    expect(css(line(true, false, { sizing: { horizontal: 'fixed', vertical: 'fill' } }), row)).toEqual(['align-self: stretch;', 'margin-right: -2px;', 'border-left: 2px solid #FF0000;']);
  });
  it('puts the first of several overlapping layers on top when Figma does', () => {
    const kids = ['a', 'b', 'c'].map((id) => blankNode({ id, name: 'Avatar', width: 24, height: 24 }));
    const parent = blankNode({ width: 80, height: 24, sizing: { horizontal: 'fill', vertical: 'hug' }, layout: { ...blankLayout(), mode: 'row', gap: -8, firstOnTop: true }, children: kids });
    expect(css(parent, parent)[0]).toBe('isolation: isolate;');
    expect(kids.map((k) => css(k, parent).filter((d) => /z-index/.test(d))[0])).toEqual(['z-index: 3;', 'z-index: 2;', 'z-index: 1;']);
  });
  it('writes a stroke over the edge as an outline that takes no room', () => {
    const stroke = { paints: [blue], weights: { top: 3, right: 3, bottom: 3, left: 3 }, align: 'center' as const, dashed: false, inLayout: true };
    expect(css(box({ stroke }))).toEqual(['outline: 3px solid #0000FF;', 'outline-offset: -1.5px;']);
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
