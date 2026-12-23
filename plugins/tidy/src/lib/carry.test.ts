import { describe, expect, it } from 'vitest';
import { carry, fitPins, propertyNames, propose, type Detail } from './carry';
import { align } from './match';

let n = 0;
const d = (type: string, name: string, x: number, y: number, w: number, h: number, patch: Partial<Detail> = {}): Detail => ({
  id: `d${++n}`,
  name,
  type,
  x,
  y,
  w,
  h,
  kids: [],
  visible: true,
  fill: '',
  stroke: '',
  effect: '',
  corner: '0',
  opacity: 1,
  image: false,
  text: type === 'TEXT' ? 'Basic' : null,
  type_: '',
  main: '',
  mode: 'NONE',
  flow: '',
  flowing: false,
  freeW: type === 'TEXT',
  freeH: type === 'TEXT',
  growX: 0,
  growY: 0,
  pinX: 'MIN',
  pinY: 'MIN',
  mask: false,
  rotation: 0,
  ...patch,
});
const card = (title: Partial<Detail> = {}, photo: Partial<Detail> = {}, patch: Partial<Detail> = {}) =>
  d('FRAME', 'Card', 0, 0, 320, 200, { kids: [d('RECTANGLE', 'Photo', 0, 0, 320, 120, photo), d('TEXT', 'Title', 16, 136, 60, 20, title)], ...patch });

describe('carry', () => {
  it('counts text, pictures, colours and visibility as kept', () => {
    const other = card({ text: 'Company', w: 90, fill: 'blue' }, { fill: 'photo-2', image: true });
    expect(carry(card({}, { fill: 'photo-1', image: true }), other)).toEqual({ keeps: { texts: 1, images: 1, colors: 1, hidden: 0, swaps: 0, styles: 0, resized: false }, loses: [] });
    expect(carry(card(), card({ visible: false })).keeps.hidden).toBe(1);
  });
  it('lists a layer that sits elsewhere or has another size', () => {
    expect(carry(card(), card({ y: 150 }, { h: 130 })).loses).toEqual([
      { layer: 'Photo', what: 'size 320×130 becomes 320×120' },
      { layer: 'Title', what: 'moves by 0, -14' },
    ]);
  });
  it('follows the constraints of the main when the member has another size', () => {
    const wide = card({}, { w: 640 }, { w: 640 });
    expect(carry(card({}, { pinX: 'STRETCH' }), wide)).toMatchObject({ keeps: { resized: true }, loses: [] });
    expect(carry(card({}, {}), wide).loses).toEqual([{ layer: 'Photo', what: 'size 640×120 becomes 320×120' }]);
  });
  it('hides what a member does not have and lists what only the member has', () => {
    const less = card();
    less.kids.pop();
    expect(carry(card(), less)).toMatchObject({ keeps: { hidden: 1 }, loses: [] });
    expect(carry(less, card()).loses).toEqual([{ layer: 'Title', what: 'is not in the main component' }]);
  });
  it('keeps other gaps and alignment, but not another direction', () => {
    const main = card({}, {}, { mode: 'VERTICAL', flow: '8' });
    expect(carry(main, card({}, {}, { mode: 'VERTICAL', flow: '12' }))).toMatchObject({ keeps: { styles: 1 }, loses: [] });
    expect(carry(main, card({}, {}, { mode: 'HORIZONTAL', flow: '8' })).loses).toEqual([{ layer: 'Card', what: 'a row becomes a column' }]);
    expect(carry(main, card()).loses).toEqual([{ layer: 'Card', what: 'its free layout' }]);
  });
  it('knows which side stays in place when content of another length makes a layer grow', () => {
    const tag = { text: 'Free today', w: 100, x: 200 };
    // Pinned to the right edge at 300, so 40 more to the left.
    expect(carry(card({ x: 240, w: 60, growX: 1, pinX: 'MAX' }), card(tag)).loses).toEqual([]);
    expect(carry(card({ x: 240, w: 60, growX: 0, pinX: 'MAX' }), card(tag)).loses).toEqual([{ layer: 'Title', what: 'moves by 40, 0' }]);
    expect(carry(card({ x: 220, w: 60, growX: 0.5, pinX: 'CENTER' }), card(tag)).loses).toEqual([]);
  });
  it('pins what is in a group to the frame around the group, as Figma does', () => {
    const framed = (w: number, x: number) => {
      const icon = d('RECTANGLE', 'Icon', 0, 0, 20, 20, { pinX: 'MAX' });
      return d('FRAME', 'Row', 0, 0, w, 40, { kids: [d('GROUP', 'Group', x, 10, 20, 20, { kids: [icon], freeW: true, freeH: true })] });
    };
    expect(carry(framed(200, 170), framed(300, 270)).loses).toEqual([]);
    expect(carry(framed(200, 170), framed(300, 170)).loses).toEqual([{ layer: 'Icon', what: 'moves by 100, 0' }]);
  });
  it('lists a mask, which an instance cannot have of its own', () => {
    expect(carry(card(), card({}, { mask: true })).loses).toEqual([{ layer: 'Photo', what: 'its mask' }]);
  });
});

describe('fitPins', () => {
  const chip = (w: number, right: number, type = 'GROUP') =>
    d(type, 'Chip', 0, 0, w, 48, { kids: [d('RECTANGLE', 'Bg', 0, 0, w, 48), d('ELLIPSE', 'Dot', 10, 10, 28, 28), d('ELLIPSE', 'Arrow', right, 18, 12, 12)] });
  it('picks the pins that fit what the other groups show', () => {
    const main = chip(170, 148);
    const others = [chip(200, 178), chip(240, 218)].map((o) => align(main, o));
    expect(fitPins(main, others)).toEqual([
      { path: [0], x: 'STRETCH', y: 'STRETCH' },
      { path: [1], x: 'MIN', y: 'MIN' },
      { path: [2], x: 'MAX', y: 'MIN' },
    ]);
    for (const plan of others) expect(carry(main, plan.pairs[0].b, plan).loses).toEqual([]);
  });
  it('leaves the pins of a frame alone', () => {
    const main = chip(170, 148, 'FRAME');
    expect(fitPins(main, [align(main, chip(200, 178))])).toEqual([]);
    expect(main.kids[2].pinX).toBe('MIN');
  });
});

describe('propose', () => {
  it('turns differing text and visibility into properties with names of their own', () => {
    const main = card({ name: 'Basic' });
    const less = card({ text: 'Team' });
    less.kids.shift();
    const others = [card({ text: 'Company' }), less];
    const found = propose(main, others.map((o) => align(main, o)));
    expect(found).toEqual([
      { path: [0], layer: 'Photo', kind: 'toggle', values: [], shown: 2, total: 3 },
      { path: [1], layer: 'Basic', kind: 'text', values: ['Basic', 'Company', 'Team'], shown: 3, total: 3 },
    ]);
    expect(propertyNames(found)).toEqual(['Show photo', 'Text']);
  });
  it('never gives two properties one name', () => {
    const p = { path: [0], layer: 'Label', kind: 'text' as const, values: ['a', 'b'], shown: 1, total: 1 };
    expect(propertyNames([p, { ...p, path: [1] }])).toEqual(['Label', 'Label 2']);
  });
});
