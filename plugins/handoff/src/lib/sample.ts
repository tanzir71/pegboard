// Two small snapshots built by hand for the tests: a list row and an email. The browser preview has
// its own, larger samples in preview.json.
import type { RGBA } from '@ofp/shared';
import { blankLayout, blankNode, blankText, countNodes, type SnapNode, type SnapPaint, type SnapProp, type SnapText, type Snapshot } from './snapshot';

const rgb = (hex: string): RGBA => ({ r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255, a: 1 });
const solid = (hex: string, variable?: string): SnapPaint => (variable ? { kind: 'solid', color: rgb(hex), variable } : { kind: 'solid', color: rgb(hex) });

function text(id: string, name: string, characters: string, over: Partial<SnapNode>, font: Partial<SnapText>, fill: SnapPaint): SnapNode {
  return blankNode({ id, type: 'TEXT', kind: 'text', name, sizing: { horizontal: 'hug', vertical: 'hug' }, fills: [fill], text: blankText({ characters, ...font }), ...over });
}

function finish(root: SnapNode): Snapshot {
  return { root, count: countNodes(root), truncated: false };
}

/** A tool row: icon tile, two lines of copy, a tag and an arrow. Nine layers. */
export function sampleToolRow(): Snapshot {
  const icon = blankNode({ id: '1:3', type: 'VECTOR', kind: 'vector', name: 'Icon', x: 8, y: 8, width: 16, height: 16, pageX: 124, pageY: 120, fills: [solid('#12181F')] });
  const tile = blankNode({
    id: '1:2',
    name: 'Tile',
    x: 16,
    y: 12,
    width: 32,
    height: 32,
    pageX: 116,
    pageY: 112,
    layout: { ...blankLayout(), mode: 'row', justify: 'center', align: 'center' },
    fills: [solid('#E3E6EB', 'surface/card-2')],
    children: [icon],
  });
  const title = text('1:5', 'Title', 'Lint', { x: 0, y: 0, width: 190, height: 18, pageX: 160, pageY: 111, sizing: { horizontal: 'fill', vertical: 'hug' } }, { fontStyle: 'Medium', fontWeight: 500, fontSize: 13, lineHeight: { unit: 'px', value: 18 }, style: 'UI/Label' }, solid('#12181F', 'text/primary'));
  const description = text(
    '1:6',
    'Description',
    'Find detached styles',
    { x: 0, y: 18, width: 190, height: 16, pageX: 160, pageY: 129, sizing: { horizontal: 'fill', vertical: 'hug' } },
    { fontSize: 12, lineHeight: { unit: 'px', value: 16 }, style: 'UI/Small' },
    solid('#4A525E', 'text/muted'),
  );
  const copy = blankNode({
    id: '1:4',
    name: 'Copy',
    x: 60,
    y: 11,
    width: 190,
    height: 34,
    pageX: 160,
    pageY: 111,
    sizing: { horizontal: 'fill', vertical: 'hug' },
    layout: { ...blankLayout(), mode: 'column' },
    children: [title, description],
  });
  const tagLabel = text(
    '1:8',
    'Tag label',
    'New',
    { x: 6, y: 3, width: 20, height: 14, pageX: 368, pageY: 121 },
    { fontFamily: 'Geist Mono', fontStyle: 'Medium', fontWeight: 500, fontSize: 11, lineHeight: { unit: 'px', value: 14 }, letterSpacing: { unit: 'percent', value: 6 }, textCase: 'upper' },
    solid('#12181F'),
  );
  const tag = blankNode({
    id: '1:7',
    name: 'Tag',
    x: 262,
    y: 18,
    width: 32,
    height: 20,
    pageX: 362,
    pageY: 118,
    sizing: { horizontal: 'hug', vertical: 'hug' },
    layout: { ...blankLayout(), mode: 'row', align: 'center', padding: { top: 3, right: 6, bottom: 3, left: 6 } },
    fills: [solid('#EBCE87', 'accent/label')],
    children: [tagLabel],
  });
  const arrow = blankNode({ id: '1:9', type: 'VECTOR', kind: 'vector', name: 'Arrow', x: 306, y: 21, width: 14, height: 14, pageX: 406, pageY: 121, fills: [solid('#79818D')] });
  const root = blankNode({
    id: '1:1',
    name: 'Tool Row',
    x: 100,
    y: 100,
    width: 336,
    height: 56,
    pageX: 100,
    pageY: 100,
    sizing: { horizontal: 'fixed', vertical: 'hug' },
    layout: { ...blankLayout(), mode: 'row', gap: 12, align: 'center', padding: { top: 12, right: 16, bottom: 12, left: 16 } },
    fills: [solid('#FFFFFF', 'surface/card')],
    fillStyle: 'Surface/Card',
    stroke: { paints: [solid('#D8DDE3', 'surface/border')], weights: { top: 0, right: 0, bottom: 1, left: 0 }, align: 'inside', dashed: false },
    bound: { gap: 'space/3', paddingLeft: 'space/4', paddingRight: 'space/4' },
    children: [tile, copy, tag, arrow],
  });
  return finish(root);
}

/** A 600 px email: logo, heading, paragraph, a button, a divider and a footer line. */
export function sampleEmail(): Snapshot {
  const ink = solid('#12181F');
  const logo = blankNode({ id: '2:2', type: 'VECTOR', kind: 'vector', name: 'Logo', x: 40, y: 40, width: 120, height: 28, pageX: 40, pageY: 40, fills: [ink] });
  const heading = text(
    '2:3',
    'Heading',
    'Your weekly design digest',
    { x: 40, y: 92, width: 520, height: 34, pageX: 40, pageY: 92, sizing: { horizontal: 'fill', vertical: 'hug' } },
    { fontStyle: 'Bold', fontWeight: 700, fontSize: 28, lineHeight: { unit: 'px', value: 34 }, letterSpacing: { unit: 'percent', value: -1 } },
    ink,
  );
  const body = text(
    '2:4',
    'Body',
    'Twelve files changed this week. Three need a second look before Friday.\nOpen the digest to see what moved.',
    { x: 40, y: 150, width: 520, height: 72, pageX: 40, pageY: 150, sizing: { horizontal: 'fill', vertical: 'hug' } },
    { fontSize: 16, lineHeight: { unit: 'px', value: 24 } },
    solid('#4A525E'),
  );
  const buttonLabel = text('2:6', 'Label', 'Read the digest', { x: 24, y: 12, width: 110, height: 20, pageX: 64, pageY: 258 }, { fontStyle: 'Semi Bold', fontWeight: 600, fontSize: 14, lineHeight: { unit: 'px', value: 20 } }, solid('#FFFFFF'));
  const button = blankNode({
    id: '2:5',
    name: 'Button / Primary',
    x: 40,
    y: 246,
    width: 158,
    height: 44,
    pageX: 40,
    pageY: 246,
    sizing: { horizontal: 'hug', vertical: 'hug' },
    layout: { ...blankLayout(), mode: 'row', justify: 'center', align: 'center', padding: { top: 12, right: 24, bottom: 12, left: 24 } },
    fills: [solid('#6A4366')],
    radius: { tl: 4, tr: 4, br: 4, bl: 4 },
    children: [buttonLabel],
  });
  const divider = blankNode({ id: '2:7', type: 'RECTANGLE', kind: 'rect', name: 'Divider', x: 40, y: 314, width: 520, height: 1, pageX: 40, pageY: 314, sizing: { horizontal: 'fill', vertical: 'fixed' }, fills: [solid('#D8DDE3')] });
  const footer = text(
    '2:8',
    'Footer',
    'You get this because you follow the Pegboard file.',
    { x: 40, y: 339, width: 520, height: 16, pageX: 40, pageY: 339, sizing: { horizontal: 'fill', vertical: 'hug' } },
    { fontSize: 12, lineHeight: { unit: 'px', value: 16 }, alignH: 'center' },
    solid('#79818D'),
  );
  const root = blankNode({
    id: '2:1',
    name: 'Email / Weekly digest',
    width: 600,
    height: 395,
    sizing: { horizontal: 'fixed', vertical: 'hug' },
    layout: { ...blankLayout(), mode: 'column', gap: 24, padding: { top: 40, right: 40, bottom: 40, left: 40 } },
    fills: [solid('#FFFFFF')],
    children: [logo, heading, body, button, divider, footer],
  });
  return finish(root);
}

const CHECK = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 8.5L6.5 12L13 4.5" stroke="#0B7A75" stroke-width="1.5" stroke-linecap="round"/></svg>';
const CROSS = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 4L12 12M12 4L4 12" stroke="#C62A52" stroke-width="1.5" stroke-linecap="round"/></svg>';
const BADGE =
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><g clip-path="url(#clip0_1_2)"><circle cx="12" cy="12" r="10" fill="url(#paint0_linear_1_2)"/></g><defs><linearGradient id="paint0_linear_1_2" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop stop-color="#7B4DDB"/><stop offset="1" stop-color="#1769D2"/></linearGradient><clipPath id="clip0_1_2"><rect width="24" height="24" fill="white"/></clipPath></defs></svg>';

/** The artwork inside samplePage, by layer id, as Figma would export it. */
export const samplePageArt: Record<string, { svg: string }> = {
  '3:3': { svg: BADGE },
  'I3:21;9:2': { svg: CHECK },
  'I3:22;9:2': { svg: CHECK },
  'I3:23;9:2': { svg: CROSS },
};

const both = (horizontal: 'fixed' | 'hug' | 'fill', vertical: 'fixed' | 'hug' | 'fill') => ({ horizontal, vertical });

/** A page with most of what the code writer has to know: a nav, a photo, mixed text, repeated components, a field. */
export function samplePage(): Snapshot {
  const ink = solid('#12181F', 'text/primary');
  const row = { ...blankLayout(), mode: 'row' as const, align: 'center' as const };
  const column = { ...blankLayout(), mode: 'column' as const };
  const link = (id: string, label: string, url: string) => text(id, label, label, { link: url }, { fontSize: 14 }, ink);
  const nav = blankNode({
    id: '3:2',
    name: 'Nav',
    width: 720,
    height: 56,
    sizing: both('fill', 'hug'),
    layout: { ...row, gap: 24, padding: { top: 16, right: 24, bottom: 16, left: 24 } },
    children: [blankNode({ id: '3:3', name: 'Logo', type: 'VECTOR', kind: 'vector', width: 24, height: 24 }), link('3:4', 'Plans', 'https://example.com/plans?a=1&b=2'), link('3:5', 'Help', 'https://example.com/help')],
  });
  const photo = blankNode({ id: '3:6', name: 'Studio desk', type: 'RECTANGLE', kind: 'rect', width: 672, height: 240, sizing: both('fill', 'fixed'), radius: { tl: 12, tr: 12, br: 12, bl: 12 }, fills: [{ kind: 'image', scaleMode: 'fill', opacity: 1, hash: 'desk' }] });
  const heading = text('3:7', 'Page title', 'Plans for {every} team', { sizing: both('fill', 'hug') }, { fontSize: 40, fontWeight: 700, lineHeight: { unit: 'percent', value: 110 } }, ink);
  const run = { fontFamily: 'Inter', fontStyle: 'Regular', fontWeight: 400, italic: false, fontSize: 16, lineHeight: { unit: 'auto' as const }, letterSpacing: { unit: 'percent' as const, value: 0 }, textCase: 'none' as const, decoration: 'none' as const, fill: ink };
  const intro = text(
    '3:8',
    'Intro',
    'Start free. Read the terms & more.',
    { sizing: both('fill', 'hug') },
    { fontSize: 16, runs: [{ ...run, characters: 'Start ' }, { ...run, characters: 'free', fontWeight: 700, fontStyle: 'Bold' }, { ...run, characters: '. Read the ' }, { ...run, characters: 'terms & more', link: 'https://example.com/terms', decoration: 'underline' }, { ...run, characters: '.' }] },
    ink,
  );
  const feature = (n: number, label: string, included: boolean, soon: boolean) => {
    const id = `3:2${n}`;
    const props: SnapProp[] = [
      { name: 'Label', type: 'text', value: label },
      { name: 'Included', type: 'variant', value: included ? 'True' : 'False' },
      { name: 'Soon', type: 'boolean', value: soon },
    ];
    const kids = [
      blankNode({ id: `I${id};9:2`, name: 'Mark', type: 'VECTOR', kind: 'vector', width: 16, height: 16 }),
      text(`I${id};9:3`, 'Label', label, { sizing: both('fill', 'hug'), refs: { text: 'Label' } }, { fontSize: 14 }, included ? ink : solid('#79818D', 'text/muted')),
    ];
    if (soon) kids.push(text(`I${id};9:4`, 'Soon', 'Soon', { refs: { visible: 'Soon' } }, { fontSize: 11 }, ink));
    return blankNode({ id, name: 'Feature row', type: 'INSTANCE', width: 672, height: 20, sizing: both('fill', 'hug'), layout: { ...row, gap: 8 }, instance: { key: '9:1', name: 'Feature row', props }, children: kids });
  };
  const list = blankNode({ id: '3:20', name: 'Features', width: 672, height: 76, sizing: both('fill', 'hug'), layout: { ...column, gap: 8 }, children: [feature(1, 'Unlimited files', true, false), feature(2, 'Shared "libraries"', true, true), feature(3, 'Branching', false, false)] });
  const button = (n: number, label: string, size: string, x: number) => {
    const large = size === 'Large';
    const id = `3:3${n}`;
    return blankNode({
      id,
      name: 'Button',
      type: 'INSTANCE',
      x,
      y: 0,
      width: 120,
      height: large ? 44 : 32,
      sizing: both('hug', 'hug'),
      layout: { ...row, justify: 'center', padding: large ? { top: 12, right: 20, bottom: 12, left: 20 } : { top: 6, right: 12, bottom: 6, left: 12 } },
      fills: [solid('#6A4366', 'accent/base')],
      radius: { tl: 6, tr: 6, br: 6, bl: 6 },
      bound: { radius: 'radius/control' },
      instance: { key: '8:1', name: 'Button', props: [{ name: 'Size', type: 'variant', value: size }] },
      children: [text(`I${id};8:2`, label, label, {}, { fontSize: large ? 16 : 13, fontWeight: 600 }, solid('#FFFFFF'))],
    });
  };
  const actions = blankNode({ id: '3:30', name: 'Actions', width: 672, height: 44, sizing: both('fill', 'fixed'), children: [button(1, 'Choose Team', 'Large', 0), button(2, 'Compare', 'Small', 160)] });
  const field = blankNode({
    id: '3:40',
    name: 'Email input',
    width: 280,
    height: 40,
    layout: { ...row, padding: { top: 10, right: 12, bottom: 10, left: 12 } },
    limits: { minWidth: 200, maxWidth: 360 },
    stroke: { paints: [solid('#D8DDE3')], weights: { top: 1, right: 1, bottom: 1, left: 1 }, align: 'inside', dashed: false },
    children: [text('3:41', 'Placeholder', 'you@example.com', { sizing: both('fill', 'hug') }, { fontSize: 14 }, solid('#79818D', 'text/muted'))],
  });
  const root = blankNode({
    id: '3:1',
    name: 'Plans page',
    width: 720,
    height: 800,
    sizing: both('fixed', 'hug'),
    layout: { ...column, gap: 24, padding: { top: 0, right: 24, bottom: 40, left: 24 } },
    fills: [solid('#FFFFFF', 'surface/page')],
    bound: { gap: 'space/6' },
    children: [nav, photo, heading, intro, list, actions, field],
  });
  const colour = (name: string, light: string, dark: string) => ({ name, type: 'color' as const, collection: 'Theme', collectionId: 'c:1', modes: [{ id: '1:0', name: 'Light', value: rgb(light) }, { id: '1:1', name: 'Dark', value: rgb(dark) }] });
  const size = (name: string, value: number) => ({ name, type: 'number' as const, collection: 'Size', collectionId: 'c:2', modes: [{ id: '2:0', name: 'Default', value }] });
  return { ...finish(root), variables: [colour('text/primary', '#12181F', '#F2F4F7'), colour('text/muted', '#79818D', '#98A1AE'), colour('surface/page', '#FFFFFF', '#12181F'), colour('accent/base', '#6A4366', '#C79BC2'), size('space/6', 24), size('radius/control', 6)] };
}
