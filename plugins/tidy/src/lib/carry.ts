// What a layer keeps when it becomes an instance of another one, and what it cannot keep.
import { align, type Alignment, type Shape } from './match';

export type Pin = 'MIN' | 'CENTER' | 'MAX' | 'STRETCH' | 'SCALE';

/** A snapshot with everything that decides whether two layers look the same. */
export interface Detail extends Shape {
  kids: Detail[];
  visible: boolean;
  /** Fills, strokes, effects, corners and opacity, each as text to compare. */
  fill: string;
  stroke: string;
  effect: string;
  corner: string;
  opacity: number;
  /** Has a picture as a fill. */
  image: boolean;
  text: string | null;
  /** Fonts, sizes and the like, as text. */
  type_: string;
  /** Main component of an instance, with its property values. */
  main: string;
  /** Direction of auto layout, or NONE. An instance cannot change it. */
  mode: string;
  /** Gap, padding, alignment and the like of auto layout. An instance can change those. */
  flow: string;
  /** Placed by the parent's auto layout. */
  flowing: boolean;
  /** Its size follows its content or its parent, so it does not have to match. */
  freeW: boolean;
  freeH: boolean;
  /** Which part of its growth goes to the left or the top: 0 keeps that side in place, 1 the opposite one. */
  growX: number;
  growY: number;
  pinX: Pin;
  pinY: Pin;
  mask: boolean;
  rotation: number;
}

export interface Kept {
  texts: number;
  images: number;
  colors: number;
  hidden: number;
  swaps: number;
  /** Other strokes, effects, corners, opacity or type settings. */
  styles: number;
  resized: boolean;
}

export interface Loss {
  /** The layer it is about. */
  layer: string;
  what: string;
}

export interface Carry {
  keeps: Kept;
  loses: Loss[];
}

const round = (n: number): number => Math.round(n * 10) / 10;
const TOLERANCE = 1.01;
const DIRECTIONS: Record<string, string> = { HORIZONTAL: 'a row', VERTICAL: 'a column', GRID: 'a grid' };

/** A hugging frame grows away from the side it is pinned to, and to both sides when it is pinned to neither. */
export const growOf = (pin: Pin): number => (pin === 'MIN' ? 0 : pin === 'MAX' ? 1 : 0.5);

/** Where a pinned side ends up when the parent grows. */
function pinned(pin: Pin, at: number, size: number, was: number, now: number): { at: number; size: number } {
  const grown = now - was;
  if (pin === 'MAX') return { at: at + grown, size };
  if (pin === 'CENTER') return { at: at + grown / 2, size };
  if (pin === 'STRETCH') return { at, size: Math.max(0, size + grown) };
  if (pin === 'SCALE' && was > 0) return { at: (at * now) / was, size: (size * now) / was };
  return { at, size };
}

/** A group has no size of its own to pin to: what is in it follows the frame around the group. */
const loose = (node: Detail): boolean => (node.type === 'GROUP' || node.type === 'BOOLEAN_OPERATION') && !node.flowing;

type Pair = Alignment<Detail, Detail>['pairs'][number];

interface Seat {
  /** The layer whose size decides, and where both layers sit in it. */
  home: Detail;
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/** Where every pair sits inside the frame it is pinned to. */
function seats(pairs: ReadonlyArray<Pair>): Map<Detail, Seat> {
  const out = new Map<Detail, Seat>();
  const byPath: Record<string, Pair> = {};
  for (const pair of pairs) {
    const { a, b, path } = pair;
    byPath[path.join('.')] = pair;
    if (path.length === 0) continue;
    const parent = byPath[path.slice(0, -1).join('.')];
    const above = path.length > 1 && loose(parent.a) ? out.get(parent.a) : undefined;
    if (above) out.set(a, { home: above.home, ax: above.ax + a.x, ay: above.ay + a.y, bx: above.bx + b.x, by: above.by + b.y });
    else out.set(a, { home: parent.a, ax: a.x, ay: a.y, bx: b.x, by: b.y });
  }
  return out;
}

const PINS: ReadonlyArray<Pin> = ['MIN', 'MAX', 'CENTER', 'STRETCH', 'SCALE'];

/**
 * Pins for what is in a group that becomes a component. Figma makes all of it scale, which would stretch icons in a wider
 * instance. This picks what fits the other layers best, and changes `main` accordingly.
 */
export function fitPins(main: Detail, others: ReadonlyArray<Alignment<Detail, Detail>>): Array<{ path: number[]; x: Pin; y: Pin }> {
  const out: Array<{ path: number[]; x: Pin; y: Pin }> = [];
  if (main.type !== 'GROUP') return out;
  const seen = others.map((plan) => ({ root: plan.pairs[0].b, places: seats(plan.pairs), twins: new Map<Detail, Detail>(plan.pairs.map((pair): [Detail, Detail] => [pair.a, pair.b])) }));
  const visit = (node: Detail, path: number[], left: number, top: number): void => {
    node.kids.forEach((kid, i) => {
      const at = path.concat(i);
      const x = left + kid.x;
      const y = top + kid.y;
      if (loose(kid)) {
        visit(kid, at, x, y);
        return;
      }
      const best = (across: boolean): Pin => {
        const place = across ? x : y;
        const size = across ? kid.w : kid.h;
        const whole = across ? main.w : main.h;
        const free = across ? kid.freeW : kid.freeH;
        const spans = Math.abs(place) < TOLERANCE && Math.abs(size - whole) < TOLERANCE;
        let pick: Pin = spans ? 'STRETCH' : 'MIN';
        let least = Infinity;
        for (const pin of [pick, ...PINS]) {
          let off = 0;
          for (const { root, places, twins } of seen) {
            const seat = places.get(kid);
            const twin = twins.get(kid);
            if (!seat || !twin) continue;
            const next = pinned(pin, place, size, whole, across ? root.w : root.h);
            const had = across ? twin.w : twin.h;
            const grow = kid.type === 'TEXT' ? (across ? kid.growX : kid.growY) : growOf(pin);
            const got = free ? had : next.size;
            off += Math.abs(next.at + (next.size - got) * grow - (across ? seat.bx : seat.by)) + Math.abs(got - had);
          }
          if (off < least - 0.5) {
            least = off;
            pick = pin;
          }
        }
        return pick;
      };
      kid.pinX = best(true);
      kid.pinY = best(false);
      if (kid.type !== 'TEXT') {
        kid.growX = growOf(kid.pinX);
        kid.growY = growOf(kid.pinY);
      }
      out.push({ path: at, x: kid.pinX, y: kid.pinY });
    });
  };
  visit(main, [], 0, 0);
  return out;
}

/**
 * Compare a layer with the one that becomes the main component.
 * An instance can change text, paints, effects, visibility, gaps, padding and its own size. Where its layers sit, how big
 * they are and how many there are comes from the main component, so those differences are lost and get listed.
 */
export function carry(main: Detail, member: Detail, alignment: Alignment<Detail, Detail> = align(main, member)): Carry {
  const keeps: Kept = { texts: 0, images: 0, colors: 0, hidden: 0, swaps: 0, styles: 0, resized: Math.abs(main.w - member.w) > TOLERANCE || Math.abs(main.h - member.h) > TOLERANCE };
  const loses: Loss[] = [];
  // The size every layer of the main has once the instance has the member's size.
  const box = new Map<Detail, { w: number; h: number }>();
  box.set(main, { w: member.w, h: member.h });
  const places = seats(alignment.pairs);

  for (const { a, b, path } of alignment.pairs) {
    if (a.visible !== b.visible) keeps.hidden++;
    if (a.text !== null && b.text !== null && a.text !== b.text) keeps.texts++;
    if (a.fill !== b.fill) {
      if (a.image || b.image) keeps.images++;
      else keeps.colors++;
    }
    if (a.stroke !== b.stroke || a.effect !== b.effect || a.corner !== b.corner || Math.abs(a.opacity - b.opacity) > 0.001 || a.type_ !== b.type_ || (a.mode === b.mode && a.flow !== b.flow)) keeps.styles++;
    if (a.main !== b.main) keeps.swaps++;
    if (a.mode !== b.mode) loses.push({ layer: b.name, what: a.mode === 'NONE' ? 'its auto layout' : b.mode === 'NONE' ? 'its free layout' : `${DIRECTIONS[b.mode] || 'direction'} becomes ${DIRECTIONS[a.mode] || 'another'}` });
    if (a.mask !== b.mask) loses.push({ layer: b.name, what: b.mask ? 'its mask' : 'becomes a mask' });
    if (path.length === 0) continue;

    const { home, ax, ay, bx, by } = places.get(a) as Seat;
    const now = box.get(home) || { w: home.w, h: home.h };
    const x = pinned(a.pinX, ax, a.w, home.w, now.w);
    const y = pinned(a.pinY, ay, a.h, home.h, now.h);
    const w = a.flowing || a.freeW ? b.w : x.size;
    const h = a.flowing || a.freeH ? b.h : y.size;
    box.set(a, a.type === 'GROUP' ? { w: a.w, h: a.h } : { w, h });
    // What cannot be seen in either does not matter. In auto layout the content decides where things sit.
    if (!b.visible || loose(a)) continue;
    if (a.flowing) {
      if ((!a.freeW && !b.freeW && Math.abs(a.w - b.w) > TOLERANCE) || (!a.freeH && !b.freeH && Math.abs(a.h - b.h) > TOLERANCE)) {
        loses.push({ layer: b.name, what: `size ${round(b.w)}×${round(b.h)} becomes ${round(a.w)}×${round(a.h)}` });
      }
      continue;
    }
    if (Math.abs(w - b.w) > TOLERANCE || Math.abs(h - b.h) > TOLERANCE) loses.push({ layer: b.name, what: `size ${round(b.w)}×${round(b.h)} becomes ${round(w)}×${round(h)}` });
    else {
      const dx = x.at + (x.size - w) * a.growX - bx;
      const dy = y.at + (y.size - h) * a.growY - by;
      if (Math.abs(dx) > TOLERANCE || Math.abs(dy) > TOLERANCE) loses.push({ layer: b.name, what: `moves by ${round(dx)}, ${round(dy)}` });
    }
    if (Math.abs(a.rotation - b.rotation) > 0.1) loses.push({ layer: b.name, what: `rotation ${round(b.rotation)}° becomes ${round(a.rotation)}°` });
  }
  // A layer the member does not have is hidden in its instance. One the main does not have has nowhere to go.
  for (const m of alignment.missing) if (m.a.visible) keeps.hidden++;
  for (const layer of alignment.extra) if (layer.visible) loses.push({ layer: layer.name, what: 'is not in the main component' });
  return { keeps, loses };
}

/** Text that differs, or a layer some have and others do not: things worth a component property. */
export interface Proposal {
  /** Child indexes from the main component down to the layer. */
  path: number[];
  layer: string;
  kind: 'text' | 'toggle';
  /** Text: the different values, the main's first. Toggle: how many show it. */
  values: string[];
  shown: number;
  total: number;
}

export function propose(main: Detail, members: ReadonlyArray<Alignment<Detail, Detail>>): Proposal[] {
  const out: Proposal[] = [];
  const visit = (node: Detail, path: number[]): void => {
    const key = path.join('.');
    const values: string[] = node.text === null ? [] : [node.text];
    let shown = node.visible ? 1 : 0;
    let total = 1;
    for (const member of members) {
      const pair = member.pairs.filter((p) => p.path.length === path.length && p.path.join('.') === key)[0];
      if (!pair) {
        // Gone together with the layer around it: that one gets the property, not everything in it.
        if (member.missing.some((m) => m.path.join('.') === key)) total++;
        continue;
      }
      total++;
      if (pair.b.visible) shown++;
      if (pair.b.text !== null && values.indexOf(pair.b.text) === -1) values.push(pair.b.text);
    }
    if (path.length > 0) {
      if (values.length > 1) out.push({ path, layer: node.name, kind: 'text', values, shown, total });
      if (shown > 0 && shown < total) out.push({ path, layer: node.name, kind: 'toggle', values: [], shown, total });
    }
    // The inside of a nested instance belongs to its own component.
    if (node.type !== 'INSTANCE') node.kids.forEach((kid, i) => visit(kid, path.concat(i)));
  };
  visit(main, []);
  return out;
}

/** Names for the properties: the layer's own, or the text itself when the layer is only called "Text". Never twice the same. */
export function propertyNames(proposals: ReadonlyArray<Proposal>): string[] {
  const used: Record<string, boolean> = {};
  return proposals.map((p) => {
    // Figma names a text layer after its text, which would make a poor property name.
    const plain = /^(text|frame|group|rectangle)?\s*\d*$/i.test(p.layer) || p.values.indexOf(p.layer) !== -1;
    let name = (plain ? (p.kind === 'text' ? 'Text' : 'Layer') : p.layer.split('/').pop() || p.layer).trim();
    name = name.charAt(0).toUpperCase() + name.slice(1, 40);
    if (p.kind === 'toggle') name = `Show ${name.charAt(0).toLowerCase()}${name.slice(1)}`;
    let next = name;
    for (let n = 2; used[next]; n++) next = `${name} ${n}`;
    used[next] = true;
    return next;
  });
}
