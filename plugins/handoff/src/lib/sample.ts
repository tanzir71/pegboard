// Two small snapshots built by hand for the tests: a list row and an email. The browser preview has
// its own, larger samples in preview.json.
import type { RGBA } from '@ofp/shared';
import { blankLayout, blankNode, blankText, countNodes, type SnapNode, type SnapPaint, type SnapText, type Snapshot } from './snapshot';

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
