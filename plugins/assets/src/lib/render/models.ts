// The devices as solids, in millimetres. Original shapes with ordinary proportions: no maker's design and no marks.
// Slabs (phones, cards, windows) are centred on the origin, facing +z with their top towards +y. Things that stand on
// a foot (laptops, monitors) are modelled the way they stand, front towards +z.
import type { DeviceKind } from '../devices';
import { MAT } from './materials';
import { chain, normalize, point, rotateX, rotateY, rotateZ, translate, type Mat4, type Vec3 } from './math';
import { MeshBuilder, STRIDE, circle, hull, inset, roundRect, shift, type Mesh, type Outline, type UvMap } from './mesh';

/** slab: lies, stands on its edge or floats. standing: has a foot of its own. watch: rests on its strap. */
export type Stance = 'slab' | 'standing' | 'watch';

export interface Model {
  mesh: Mesh;
  stance: Stance;
  /** The size of the picture on it, for cropping. */
  screen: { width: number; height: number };
  /** Points that frame the model exactly. */
  hull: Vec3[];
  /** The picture is printed, so it takes the light of the scene. */
  printed: boolean;
}

interface Built {
  b: MeshBuilder;
  stance: Stance;
  screen: { width: number; height: number };
  printed?: boolean;
}

/** Texture positions for a picture of the given size centred at (cx, cy): 0, 0 is its top-left corner. */
const picture = (w: number, h: number, cx = 0, cy = 0): UvMap => (x, y) => [(x - cx) / w + 0.5, 0.5 - (y - cy) / h];

const BACK = rotateY(180);
const SMOOTH = 2.35;

/** A domed glass in a metal ring, with the darker rings of the lens inside. +z of `m` points out of it. */
function lens(b: MeshBuilder, m: Mat4, x: number, y: number, z: number, r: number): void {
  const at = chain(m, translate(x, y, z));
  b.slab(at, circle(r, 64), -0.2, 1.15, { side: MAT.polish, roundFront: 0.32, steps: 5, noFront: true, noBack: true });
  b.slab(at, circle(r - 0.3, 64), 0.7, 1.15, { side: MAT.dark, noBack: true });
  b.slab(at, circle(r * 0.8, 56), 1.15, 1.2, { side: MAT.dark, front: MAT.lens, noBack: true });
  b.slab(at, circle(r * 0.56, 48), 1.2, 1.24, { side: MAT.trim, front: MAT.dark, noBack: true });
  // The front element bulges, so it catches the lamps as small bright shapes.
  b.slab(at, circle(r * 0.5, 48), 1.24, 1.24 + r * 0.2, { side: MAT.glass, roundFront: r * 0.2, steps: 8, noBack: true });
}

/** A button on a side wall. `m` puts +z along the outward side, y along the edge. */
function sideButton(b: MeshBuilder, m: Mat4, long: number, wide: number): void {
  b.slab(m, roundRect(wide + 0.5, long + 0.5, (wide + 0.5) / 2, 8), -0.4, 0.03, { side: MAT.dark });
  b.slab(m, roundRect(wide, long, wide / 2, 8), -0.4, 0.42, { side: MAT.trim, roundFront: 0.22, steps: 3 });
}

type CutOut = 'speaker' | 'pill' | 'notch' | 'punch' | 'home' | 'none';

interface PhoneSpec {
  width: number;
  bezel: number;
  /** Extra glass above and below, for a home button. */
  forehead?: number;
  corner: number;
  thick: number;
  /** How round the sides are: near half the thickness gives a pebble edge. */
  round: number;
  cut: CutOut;
  lenses: number;
}

function phone(aspect: number, s: PhoneSpec): Built {
  const b = new MeshBuilder();
  const sw = s.width;
  const sh = sw / aspect;
  const head = s.forehead ?? 0;
  const metal = 1.25;
  const w = sw + (s.bezel + metal) * 2;
  const h = sh + (s.bezel + metal + head) * 2;
  const t = s.thick / 2;
  const body = roundRect(w, h, s.corner, 16, SMOOTH);

  b.slab(null, body, -t, t, { side: MAT.body, front: MAT.trim, back: MAT.back, roundFront: s.round, roundBack: s.round, steps: 8 });
  // The front glass sits a hair proud of the frame, with its own soft edge that catches the light.
  const plate = inset(body, Math.max(metal * 0.72, s.round * 0.62));
  b.slab(null, plate, t - 0.35, t + 0.18, { side: MAT.glass, roundFront: 0.3, steps: 4, noBack: true });
  // The back plate, let into the frame the same way.
  b.slab(BACK, inset(body, Math.max(1.1, s.round * 0.7)), t - 0.35, t + 0.1, { side: MAT.back, roundFront: 0.25, steps: 3, noBack: true });

  const top = t + 0.2;
  const corner = head > 0 ? 0.6 : Math.max(1, s.corner - s.bezel - metal);
  const glassShape = roundRect(sw, sh, corner, 16, head > 0 ? 2 : SMOOTH);
  b.face(null, glassShape, top, MAT.screen, { uv: picture(sw, sh), centre: [0, 0] });

  const over = top + 0.02;
  if (s.cut === 'pill') {
    const y = sh / 2 - sw * 0.06;
    b.face(null, shift(roundRect(sw * 0.27, sw * 0.078, sw * 0.039, 12), 0, y), over, MAT.glass);
    b.face(null, shift(circle(sw * 0.02, 28), sw * 0.094, y), over + 0.02, MAT.lens);
  } else if (s.cut === 'punch') {
    const y = sh / 2 - sw * 0.055;
    b.face(null, shift(circle(sw * 0.026, 36), 0, y), over, MAT.glass);
    b.face(null, shift(circle(sw * 0.014, 28), 0, y), over + 0.02, MAT.lens);
  } else if (s.cut === 'notch') {
    b.face(null, notch(sw * 0.46, sw * 0.075, sh / 2, s.bezel * 0.5), over, MAT.glass, { centre: [0, sh / 2 + s.bezel * 0.2] });
    b.face(null, shift(roundRect(sw * 0.12, sw * 0.011, sw * 0.0055, 6), 0, sh / 2 - sw * 0.018), over + 0.02, MAT.dark);
    b.face(null, shift(circle(sw * 0.017, 28), sw * 0.12, sh / 2 - sw * 0.032), over + 0.02, MAT.lens);
  } else if (s.cut === 'speaker' || s.cut === 'home') {
    const y = s.cut === 'home' ? sh / 2 + head * 0.55 : sh / 2 + s.bezel * 0.45;
    b.face(null, shift(roundRect(sw * 0.15, s.cut === 'home' ? 1.3 : 0.55, 0.5, 6), 0, y), over, MAT.dark);
  }
  if (s.cut === 'home') {
    const y = -(sh / 2 + head * 0.52);
    b.slab(translate(0, y, top - 0.05), circle(5.6, 56), 0, 0.12, { side: MAT.trim, noBack: true });
    b.face(translate(0, y, top - 0.05), circle(5.1, 56), 0.13, MAT.glass);
    b.face(null, shift(circle(0.9, 24), -sw * 0.13, sh / 2 + head * 0.55), over, MAT.lens);
  }

  // Volume on the left, power on the right.
  const left = (y: number) => chain(translate(-w / 2, y, 0), rotateY(-90));
  const right = (y: number) => chain(translate(w / 2, y, 0), rotateY(90));
  const wide = Math.min(2.7, s.thick * 0.36);
  sideButton(b, left(h * 0.2), 10.5, wide);
  sideButton(b, left(h * 0.2 - 14), 10.5, wide);
  sideButton(b, right(h * 0.17), 16, wide);
  // Port and speaker holes along the bottom.
  const under = (x: number) => chain(translate(x, -h / 2 - 0.02, 0), rotateX(90));
  b.slab(under(0), roundRect(8.6, 2.7, 1.35, 8), -0.6, 0.03, { side: MAT.dark });
  for (let i = 0; i < 5; i++) {
    for (const side of [-1, 1]) b.slab(under(side * (10 + i * 2.5)), circle(0.72, 16), -0.6, 0.03, { side: MAT.dark });
  }

  // Lenses on a raised strip at the back. Seen from behind, x runs the other way, which BACK takes care of.
  if (s.lenses > 0) {
    const r = Math.min(6.2, w * 0.075);
    const gap = r * 2.5;
    const long = gap * (s.lenses - 1) + r * 2 + 6;
    const cx = w / 2 - r - 8.5;
    const cy = h / 2 - long / 2 - 8.5;
    b.slab(chain(BACK, translate(cx, cy, 0)), roundRect(r * 2 + 6, long, r + 3, 18), t, t + 1.5, { side: MAT.back, roundFront: 0.7, steps: 5, noBack: true });
    for (let i = 0; i < s.lenses; i++) lens(b, BACK, cx, cy + (long / 2 - r - 3) - i * gap, t + 1.5, r);
    b.slab(chain(BACK, translate(cx - r - 9, cy + long / 2 - r - 3, 0)), circle(1.9, 28), t, t + 0.18, { side: MAT.paper, noBack: true });
  }
  return { b, stance: 'slab', screen: { width: sw, height: sh } };
}

/** The dark tab at the top of a screen, with small outward curves where it meets the edge. */
function notch(width: number, depth: number, top: number, above: number): Outline {
  const w = width / 2;
  const r = depth * 0.62;
  const ear = depth * 0.24;
  const pts: Array<[number, number]> = [];
  const arc = (cx: number, cy: number, rr: number, from: number, to: number) => {
    for (let i = 0; i <= 10; i++) {
      const a = ((from + ((to - from) * i) / 10) * Math.PI) / 180;
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
  };
  pts.push([w + ear, top + above], [-w - ear, top + above]);
  arc(-w - ear, top - ear, ear, 90, 0);
  arc(-w + r, top - depth + r, r, 180, 270);
  arc(w - r, top - depth + r, r, 270, 360);
  arc(w + ear, top - ear, ear, 180, 90);
  return pts.map(([x, y]) => ({ x, y, nx: 0, ny: 0 }));
}

function foldOpen(aspect: number): Built {
  const b = new MeshBuilder();
  const sh = 128;
  const sw = sh * aspect;
  const half = sw / 2;
  const bezel = 3.4;
  const w = half + bezel + 1.2;
  const h = sh + (bezel + 1.2) * 2;
  const t = 2.7;
  const lean = 9;
  const radius = 9;
  const uv = picture(sw, sh);
  for (const side of [-1, 1]) {
    // Each half turns about the line where the two meet, so the screen bends in the middle like an open book.
    const m = chain(translate(0, 0, t), rotateY(-side * lean), translate(0, 0, -t));
    const radii: [number, number, number, number] = side < 0 ? [radius, 1.2, 1.2, radius] : [1.2, radius, radius, 1.2];
    const body = shift(roundRect(w, h, radii, 12, 2.2), (side * w) / 2, 0);
    b.slab(m, body, -t, t, { side: MAT.body, front: MAT.trim, back: MAT.back, roundFront: 0.9, roundBack: 0.9, steps: 6 });
    const plateRadii: [number, number, number, number] = side < 0 ? [radius - 1.2, 0, 0, radius - 1.2] : [0, radius - 1.2, radius - 1.2, 0];
    b.slab(m, shift(roundRect(w - 1.2, h - 2.4, plateRadii, 12, 2.2), (side * (w - 1.2)) / 2, 0), t - 0.2, t + 0.12, { side: MAT.glass, noBack: true });
    const inner = radius - bezel - 1.2;
    const screenRadii: [number, number, number, number] = side < 0 ? [inner, 0, 0, inner] : [0, inner, inner, 0];
    const cx = (side * half) / 2;
    b.face(m, shift(roundRect(half, sh, screenRadii, 12, 2.2), cx, 0), t + 0.14, MAT.screen, { uv: (x, y) => uv(x, y), centre: [cx, 0] });
    if (side > 0) {
      b.face(m, shift(circle(1.7, 32), half * 0.62, sh / 2 - 5), t + 0.16, MAT.glass);
      b.face(m, shift(circle(0.9, 24), half * 0.62, sh / 2 - 5), t + 0.18, MAT.lens);
      sideButton(b, chain(m, translate(w, h * 0.16, 0), rotateY(90)), 15, 2.1);
    } else {
      const back = chain(m, BACK);
      b.slab(chain(back, translate(w - 13, h / 2 - 24, 0)), roundRect(15, 33, 7.5, 16), t, t + 1.4, { side: MAT.back, roundFront: 0.6, steps: 5, noBack: true });
      lens(b, back, w - 13, h / 2 - 16, t + 1.4, 4.8);
      lens(b, back, w - 13, h / 2 - 31, t + 1.4, 4.8);
    }
  }
  // The spine shows through the gap the halves leave behind.
  b.slab(chain(translate(0, 0, -t * 0.2), rotateX(90)), circle(2.1, 32), -h / 2 + 1.4, h / 2 - 1.4, { side: MAT.trim, roundFront: 0.4, roundBack: 0.4 });
  return { b, stance: 'slab', screen: { width: sw, height: sh } };
}

function foldClosed(aspect: number): Built {
  const b = new MeshBuilder();
  const sw = 60;
  const sh = sw / aspect;
  const bezel = 2.4;
  const w = sw + (bezel + 1.2) * 2;
  const h = sh + (bezel + 1.2) * 2;
  const leaf = 5.2;
  const gap = 0.7;
  const r = 9;
  const shape = roundRect(w, h, [3, r, r, 3], 14, 2.2);
  const front = translate(0, 0, (leaf + gap) / 2);
  const rear = translate(0, 0, -(leaf + gap) / 2);
  const t = leaf / 2;
  for (const m of [front, rear]) b.slab(m, shape, -t, t, { side: MAT.body, front: MAT.trim, back: MAT.back, roundFront: 0.8, roundBack: 0.8, steps: 6 });
  // The two leaves never quite touch: a dark core fills the slit.
  b.slab(null, inset(shape, 0.7), -gap, gap, { side: MAT.dark, noFront: true, noBack: true });
  b.slab(chain(translate(-w / 2 + 2.1, 0, 0), rotateX(90)), circle(leaf * 0.98, 40), -h / 2 + 2.6, h / 2 - 2.6, { side: MAT.trim, roundFront: 1.2, roundBack: 1.2 });
  b.slab(front, inset(shape, 0.95), t - 0.3, t + 0.16, { side: MAT.glass, roundFront: 0.25, steps: 4, noBack: true });
  b.face(front, roundRect(sw, sh, [1.4, r - 3.4, r - 3.4, 1.4], 12, 2.2), t + 0.18, MAT.screen, { uv: picture(sw, sh), centre: [0, 0] });
  b.face(front, shift(circle(1.75, 32), 0, sh / 2 - 4), t + 0.2, MAT.glass);
  b.face(front, shift(circle(0.9, 24), 0, sh / 2 - 4), t + 0.22, MAT.lens);
  sideButton(b, chain(front, translate(w / 2, h * 0.16, 0), rotateY(90)), 15, 2);
  const back = chain(rear, BACK);
  b.slab(chain(back, translate(w / 2 - 13, h / 2 - 27, 0)), roundRect(15.5, 40, 7.75, 16), t, t + 1.4, { side: MAT.back, roundFront: 0.6, steps: 5, noBack: true });
  for (let i = 0; i < 3; i++) lens(b, back, w / 2 - 13, h / 2 - 15 - i * 12.2, t + 1.4, 4.7);
  return { b, stance: 'slab', screen: { width: sw, height: sh } };
}

interface TabletSpec {
  short: number;
  bezel: number;
  corner: number;
  thick: number;
  round: number;
  home?: boolean;
}

/** Tablets are modelled upright; a wide frame turns them on their side. */
function tablet(aspect: number, s: TabletSpec): Built {
  const b = new MeshBuilder();
  const sw = s.short;
  const sh = sw / aspect;
  const w = sw + s.bezel * 2 + 2;
  const h = sh + s.bezel * 2 + 2 + (s.home ? 24 : 0);
  const t = s.thick / 2;
  const body = roundRect(w, h, s.corner, 16, SMOOTH);
  b.slab(null, body, -t, t, { side: MAT.body, front: MAT.trim, back: MAT.body, roundFront: Math.min(0.9, s.round), roundBack: s.round, steps: 8 });
  b.slab(null, inset(body, 0.9), t - 0.3, t + 0.16, { side: MAT.glass, roundFront: 0.25, steps: 4, noBack: true });
  const r = s.home ? 0.6 : Math.max(0.6, s.corner - s.bezel);
  b.face(null, roundRect(sw, sh, r, 14, s.home ? 2 : SMOOTH), t + 0.18, MAT.screen, { uv: picture(sw, sh), centre: [0, 0] });
  b.face(null, shift(circle(1.1, 28), 0, sh / 2 + s.bezel * 0.55 + (s.home ? 6 : 0)), t + 0.19, MAT.lens);
  if (s.home) {
    const y = -(sh / 2 + s.bezel * 0.5 + 6);
    b.slab(translate(0, y, t + 0.12), circle(6, 56), 0, 0.1, { side: MAT.trim, noBack: true });
    b.face(translate(0, y, t + 0.12), circle(5.4, 56), 0.12, MAT.glass);
  }
  const wide = Math.min(2.4, s.thick * 0.4);
  sideButton(b, chain(translate(w * 0.36, h / 2, 0), rotateX(-90), rotateZ(90)), 15, wide);
  sideButton(b, chain(translate(w / 2, h * 0.36, 0), rotateY(90)), 11, wide);
  sideButton(b, chain(translate(w / 2, h * 0.36 - 14, 0), rotateY(90)), 11, wide);
  b.slab(chain(translate(0, -h / 2 - 0.02, 0), rotateX(90)), roundRect(8.6, 2.6, 1.3, 8), -0.6, 0.03, { side: MAT.dark });
  lens(b, BACK, w / 2 - 14, h / 2 - 14, t - 0.3, 5);
  return { b, stance: 'slab', screen: { width: sw, height: sh } };
}

/** Lays a shape drawn in x-y flat on the ground: its top points away from the viewer and it faces up. */
const LAID = rotateX(-90);

const KEY_ROWS: ReadonlyArray<ReadonlyArray<number>> = [
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5],
  [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  [1.75, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.75],
  [2.25, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.25],
  [1, 1, 1, 1.25, 5, 1.25, 1],
];
const KEY_UNITS = 14.5;

function keyboard(b: MeshBuilder, deck: Mat4, width: number, top: number): number {
  const unit = width / KEY_UNITS;
  const gap = unit * 0.13;
  const key = (x: number, y: number, w: number, h: number) =>
    b.slab(chain(deck, translate(x + w / 2, y - h / 2, 0)), roundRect(w - gap, h - gap, unit * 0.1, 4), -0.2, 0.75, { side: MAT.key, roundFront: 0.3, steps: 2, noBack: true });
  const left = -width / 2;
  let y = top;
  const thin = unit * 0.62;
  for (let i = 0; i < 14; i++) key(left + (i * KEY_UNITS * unit) / 14, y, (KEY_UNITS * unit) / 14, thin);
  y -= thin;
  KEY_ROWS.forEach((row, r) => {
    let x = left;
    for (const w of row) {
      key(x, y, w * unit, unit);
      x += w * unit;
    }
    if (r === KEY_ROWS.length - 1) {
      // Arrow keys: up and down share one place.
      key(x, y - unit / 2, unit, unit / 2);
      key(x + unit, y, unit, unit / 2);
      key(x + unit, y - unit / 2, unit, unit / 2);
      key(x + unit * 2, y - unit / 2, unit, unit / 2);
    }
    y -= unit;
  });
  return y;
}

interface LaptopSpec {
  bezel: number;
  chin: number;
  corner: number;
  thick: number;
  lid: number;
  cut: boolean;
  open: number;
}

function laptop(aspect: number, s: LaptopSpec): Built {
  const b = new MeshBuilder();
  const sw = 300;
  const sh = sw / aspect;
  const w = sw + s.bezel * 2;
  const lidH = sh + s.bezel + s.chin;
  const depth = Math.min(Math.max(lidH * 0.99, 190), 235);
  const floor = 1.4;

  // The base, front edge towards the viewer, back edge at the hinge.
  const base = chain(translate(0, floor + s.thick / 2, 0), LAID);
  b.slab(base, roundRect(w, depth, [s.corner * 0.7, s.corner * 0.7, s.corner, s.corner], 12, SMOOTH), -s.thick / 2, s.thick / 2, { side: MAT.body, roundFront: 0.9, roundBack: Math.min(s.thick * 0.55, s.corner * 0.42), steps: 7 });
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.slab(chain(translate(x * w * 0.42, floor, z * depth * 0.42), rotateX(90)), circle(5, 24), -0.4, floor, { side: MAT.dark });

  const deck = chain(base, translate(0, 0, s.thick / 2));
  const keysTop = depth / 2 - 16;
  const well = w * 0.86;
  const unit = well / KEY_UNITS;
  const wellH = unit * 5.62;
  b.slab(chain(deck, translate(0, keysTop - wellH / 2, 0)), roundRect(well + 3, wellH + 3, 3, 6), -0.5, 0.04, { side: MAT.dark, noBack: true });
  keyboard(b, deck, well, keysTop);
  // The touch pad, outlined by the thin gap around it.
  const padTop = keysTop - wellH - 7;
  const padH = Math.max(30, depth / 2 + padTop - 8);
  const padY = padTop - padH / 2;
  const padW = w * 0.4;
  b.slab(chain(deck, translate(0, padY, 0)), roundRect(padW + 0.9, padH + 0.9, 4.4, 8), -0.5, 0.03, { side: MAT.dark, noBack: true });
  b.slab(chain(deck, translate(0, padY, 0)), roundRect(padW, padH, 4, 8), -0.5, 0.07, { side: MAT.body, noBack: true });

  // The lid turns about the hinge at the back edge.
  const hinge: Vec3 = [0, floor + s.thick - 0.6, -depth / 2 + 4.5];
  const lid = chain(translate(...hinge), rotateX(-(s.open - 90)), translate(0, lidH / 2 + 1.6, -s.lid / 2 + 1));
  b.slab(chain(translate(...hinge), rotateY(90)), circle(3.1, 28), -w * 0.41, w * 0.41, { side: MAT.dark });
  const shape = roundRect(w, lidH, [s.corner, s.corner, 2.5, 2.5], 14, SMOOTH);
  b.slab(lid, shape, -s.lid / 2, s.lid / 2, { side: MAT.body, roundFront: 0.6, roundBack: Math.min(1.3, s.lid * 0.42), steps: 6 });
  b.slab(lid, inset(shape, 0.9), s.lid / 2 - 0.2, s.lid / 2 + 0.1, { side: MAT.glass, roundFront: 0.1, steps: 2, noBack: true });
  const up = (s.chin - s.bezel) / 2;
  const at = chain(lid, translate(0, up, 0));
  const r = Math.max(0.4, s.corner - s.bezel);
  b.face(at, roundRect(sw, sh, [r, r, 0.4, 0.4], 12, SMOOTH), s.lid / 2 + 0.12, MAT.screen, { uv: picture(sw, sh), centre: [0, 0] });
  if (s.cut) {
    b.face(at, notch(26, 6.4, sh / 2, s.bezel * 0.5), s.lid / 2 + 0.14, MAT.glass, { centre: [0, sh / 2 + s.bezel * 0.2] });
    b.face(at, shift(circle(1.2, 24), 0, sh / 2 - 3), s.lid / 2 + 0.16, MAT.lens);
  } else b.face(at, shift(circle(1.2, 24), 0, sh / 2 + s.bezel * 0.5), s.lid / 2 + 0.14, MAT.lens);
  return { b, stance: 'standing', screen: { width: sw, height: sh } };
}

interface DisplaySpec {
  width: number;
  bezel: number;
  /** Below the screen: glass, or body colour when `solid`. */
  chin: number;
  solid?: boolean;
  thick: number;
  corner: number;
  foot: 'plate' | 'blades';
  /** Clear height under the panel. */
  rise: number;
}

function display(aspect: number, s: DisplaySpec): Built {
  const b = new MeshBuilder();
  const sw = s.width;
  const sh = sw / aspect;
  const w = sw + s.bezel * 2;
  const h = sh + s.bezel + s.chin;
  const middle = s.rise + h / 2;
  const t = s.thick / 2;
  const panel = translate(0, middle, 0);
  const shape = roundRect(w, h, s.corner, 12, SMOOTH);
  b.slab(panel, shape, -t, t, { side: MAT.body, roundFront: 0.9, roundBack: Math.min(t * 1.1, s.corner * 0.55), steps: 7 });
  const plateH = s.solid ? sh + s.bezel * 2 - 2 : h - 2;
  const plateY = s.solid ? h / 2 - 1 - plateH / 2 : 0;
  const rr: [number, number, number, number] = s.solid ? [s.corner - 1, s.corner - 1, 0.5, 0.5] : [s.corner - 1, s.corner - 1, s.corner - 1, s.corner - 1];
  b.slab(chain(panel, translate(0, plateY, 0)), roundRect(w - 2, plateH, rr, 12, SMOOTH), t - 0.4, t + 0.25, { side: MAT.glass, roundFront: 0.2, steps: 2, noBack: true });
  const up = (s.chin - s.bezel) / 2;
  const r = Math.max(0.5, s.corner - s.bezel);
  b.face(chain(panel, translate(0, up, 0)), roundRect(sw, sh, s.solid ? [r, r, 0.5, 0.5] : r, 10), t + 0.3, MAT.screen, { uv: picture(sw, sh), centre: [0, 0] });
  if (s.foot === 'plate') {
    const footW = Math.min(w * 0.42, 230);
    const footD = 170;
    b.slab(chain(translate(0, 3, -8), LAID), roundRect(footW, footD, 16, 12, SMOOTH), -3, 3, { side: MAT.body, roundFront: 1.4, roundBack: 0.8, steps: 6 });
    // A flat neck that leans back into the panel.
    const neckH = s.rise + h * 0.42;
    b.slab(chain(translate(0, 5, -footD * 0.25), rotateX(5), translate(0, neckH / 2, 0)), roundRect(Math.min(76, w * 0.18), neckH, 5, 8), -4.5, 4.5, { side: MAT.body, roundFront: 1.6, roundBack: 1.6, steps: 5 });
    b.slab(chain(panel, translate(0, -h * 0.02, -t - 9)), roundRect(Math.min(110, w * 0.24), Math.min(110, h * 0.34), 10, 10), -11, 11, { side: MAT.body, roundFront: 2, roundBack: 2, steps: 4 });
  } else {
    for (const side of [-1, 1]) {
      const x = side * w * 0.36;
      b.slab(chain(translate(x, s.rise * 0.5 + 8, 0), rotateY(90)), roundRect(9, s.rise + 14, 3, 6), -3.5, 3.5, { side: MAT.trim, roundFront: 1, roundBack: 1 });
      b.slab(chain(translate(x, 3, 0), LAID), roundRect(13, w * 0.19, 6.4, 10), -3, 3, { side: MAT.trim, roundFront: 1.4, roundBack: 0.6, steps: 5 });
    }
  }
  return { b, stance: 'standing', screen: { width: sw, height: sh } };
}

/** The strap leaves the case at `edge` and curves back as it would around a wrist, narrowing towards its end. */
function strap(b: MeshBuilder, edge: number, width: number, z: number): void {
  for (const side of [1, -1]) {
    const path: Array<{ y: number; z: number; width: number; thick: number }> = [];
    const steps = 44;
    const radius = 27;
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      // Straight out for a moment, then around.
      const a = Math.max(0, k - 0.05) * 2.2;
      const thick = 2.5 - 0.4 * k;
      path.push({ y: side * (edge - 2 + Math.min(k, 0.05) * 60 + Math.sin(a) * radius), z: z - (1 - Math.cos(a)) * radius, width: width - 3.6 * Math.min(1, k * 1.6), thick });
    }
    b.sweep(null, side > 0 ? path : path.slice().reverse(), MAT.strap);
  }
}

function watch(aspect: number, round: boolean): Built {
  const b = new MeshBuilder();
  const t = 5.4;
  if (round) {
    const r = 21.5;
    const sr = 17.8;
    b.slab(null, circle(r, 96), -t, t - 1.2, { side: MAT.body, roundFront: 1.2, roundBack: 2.4, steps: 7 });
    b.slab(null, circle(r - 0.5, 96), t - 1.4, t + 0.6, { side: MAT.polish, front: MAT.trim, roundFront: 1.6, bevel: true, noBack: true });
    b.slab(null, circle(sr + 1.6, 96), t, t + 0.9, { side: MAT.glass, roundFront: 0.7, steps: 6, noBack: true });
    b.face(null, circle(sr, 96), t + 0.92, MAT.screen, { uv: picture(sr * 2, sr * 2), centre: [0, 0] });
    // Lugs hold the strap.
    for (const y of [1, -1]) for (const x of [1, -1]) {
      b.slab(chain(translate(x * 11.4, y * (r - 0.4), -1.6), rotateX(y * 24)), roundRect(2.9, 8.4, 1.4, 8), -2.4, 2, { side: MAT.body, roundFront: 0.9, roundBack: 0.9, steps: 5 });
    }
    strap(b, r + 0.5, 19.4, -1.9);
    for (const y of [9.5, -9.5]) {
      const x = Math.sqrt(r * r - y * y);
      b.slab(chain(translate(x - 0.6, y, -0.6), rotateZ((Math.asin(y / r) * 180) / Math.PI), rotateY(90)), circle(1.7, 32), 0, 2.2, { side: MAT.trim, roundFront: 0.6, steps: 5 });
    }
    return { b, stance: 'watch', screen: { width: sr * 2, height: sr * 2 } };
  }
  const sw = 31;
  const sh = sw / aspect;
  const edge = 3.2;
  const w = sw + edge * 2 + 1.6;
  const h = sh + edge * 2 + 1.6;
  const corner = 11.4;
  const body = roundRect(w, h, corner, 20, SMOOTH);
  b.slab(null, body, -t, t - 0.8, { side: MAT.body, roundFront: 1.4, roundBack: 3.2, steps: 9 });
  // The glass rolls over at its edge, which is what makes a watch face look like one.
  b.slab(null, inset(body, 0.7), t - 1.6, t + 0.7, { side: MAT.glass, roundFront: 2, steps: 10, noBack: true });
  b.face(null, roundRect(sw, sh, corner - edge - 0.6, 18, SMOOTH), t + 0.72, MAT.screen, { uv: picture(sw, sh), centre: [0, 0] });
  strap(b, h / 2 + 0.6, 26, -1.2);
  const right = (y: number) => chain(translate(w / 2, y, -0.4), rotateY(90));
  b.slab(right(0), roundRect(4.2, 13, 2.1, 12), -0.6, 1.3, { side: MAT.trim, roundFront: 0.8, steps: 5 });
  return { b, stance: 'watch', screen: { width: sw, height: sh } };
}

/** Window buttons, address field and tabs are laid on the bar as thin shapes, in the same places as the flat drawing. */
function browser(aspect: number, style: 'bar' | 'tabs' | 'minimal'): Built {
  const b = new MeshBuilder();
  const sw = 300;
  const sh = sw / aspect;
  const bar = style === 'tabs' ? 21 : style === 'minimal' ? 8.4 : 11;
  const h = sh + bar;
  const t = 2.2;
  const r = 4.2;
  b.slab(null, roundRect(sw, h, r, 12, SMOOTH), -t, t, { side: MAT.bar, roundFront: 0.5, roundBack: 0.5, steps: 4 });
  const front = t + 0.03;
  const lay = (outline: Outline, x: number, y: number, mat: number, up = 0) => b.face(null, shift(outline, x, y), front + up, mat);
  const top = h / 2;
  const row = style === 'tabs' ? 5.4 : bar / 2;
  const d = style === 'minimal' ? 2.4 : 2.9;
  for (let i = 0; i < 3; i++) lay(circle(d / 2, 28), -sw / 2 + 6 + i * d * 1.65, top - row, MAT.detail);
  if (style === 'bar') {
    const x0 = -sw / 2 + 24;
    const w = sw - 24 - 6;
    lay(roundRect(w, 6.2, 1.9, 8), x0 + w / 2, top - bar / 2, MAT.field);
  } else if (style === 'tabs') {
    lay(roundRect(64, 8.2, [2.4, 2.4, 0, 0], 8), -sw / 2 + 24 + 32, top - 10.8 + 4.1, MAT.field);
    lay(roundRect(sw, 10.2, 0), 0, top - 10.8 - 5.1, MAT.field);
    lay(roundRect(26, 1.4, 0.7, 6), -sw / 2 + 24 + 19, top - 6.6, MAT.detail, 0.02);
    for (let i = 0; i < 3; i++) lay(circle(1.3, 24), -sw / 2 + 8 + i * 6.4, top - 15.9, MAT.detail, 0.02);
    lay(roundRect(sw - 44, 6.2, 3.1, 10), 12, top - 15.9, MAT.bar, 0.02);
  }
  const uv = picture(sw, sh);
  b.face(chain(translate(0, -bar / 2, 0)), roundRect(sw - 0.4, sh - 0.2, [0, 0, r - 0.2, r - 0.2], 12, SMOOTH), front + 0.01, MAT.screen, { uv, centre: [0, 0] });
  return { b, stance: 'slab', screen: { width: sw, height: sh } };
}

/** A flat border between two outlines with the same number of points, and the wall down to what it frames. */
function border(b: MeshBuilder, m: Mat4 | null, outer: Outline, inner: Outline, z: number, depth: number, material: number): void {
  const n = outer.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [a, c, d, e] = [outer[i], outer[j], inner[j], inner[i]];
    const up: Vec3 = [0, 0, 1];
    const ids = [a, c, d, e].map((p) => b.vertex(m, [p.x, p.y, z], up, 0, 0, material));
    b.triangle(ids[0], ids[1], ids[2]);
    b.triangle(ids[0], ids[2], ids[3]);
    const inward = (p: { nx: number; ny: number }): Vec3 => [-p.nx, -p.ny, 0];
    const wall = [
      b.vertex(m, [e.x, e.y, z], inward(e), 0, 0, material),
      b.vertex(m, [d.x, d.y, z], inward(d), 0, 0, material),
      b.vertex(m, [d.x, d.y, z - depth], inward(d), 0, 0, material),
      b.vertex(m, [e.x, e.y, z - depth], inward(e), 0, 0, material),
    ];
    b.triangle(wall[0], wall[1], wall[2]);
    b.triangle(wall[0], wall[2], wall[3]);
  }
}

function poster(aspect: number, framed: boolean): Built {
  const b = new MeshBuilder();
  const sw = 200;
  const sh = sw / aspect;
  const uv = picture(sw, sh);
  if (!framed) {
    b.slab(null, roundRect(sw, sh, 0), -0.35, 0.35, { side: MAT.paper, front: MAT.print, uv });
    return { b, stance: 'slab', screen: { width: sw, height: sh }, printed: true };
  }
  const edge = 5;
  const outer = roundRect(sw + edge * 2, sh + edge * 2, 0.5, 4);
  const inner = roundRect(sw, sh, 0.5, 4);
  const t = 6;
  b.slab(null, outer, -t, t, { side: MAT.body, roundFront: 0.45, roundBack: 0.4, steps: 3, noFront: true });
  border(b, null, inset(outer, 0.45), inner, t, 5, MAT.body);
  b.face(null, inner, t - 5, MAT.print, { uv });
  return { b, stance: 'slab', screen: { width: sw, height: sh }, printed: true };
}

function book(aspect: number): Built {
  const b = new MeshBuilder();
  const sw = 150;
  const sh = sw / aspect;
  const uv = picture(sw, sh);
  const t = 11;
  const board = 1.9;
  const radii: [number, number, number, number] = [0.6, 1.6, 1.6, 0.6];
  // Two boards, the spine that joins them, and the pages set back between them.
  b.slab(null, roundRect(sw, sh, radii, 6), t - board, t, { side: MAT.body, front: MAT.print, roundFront: 0.35, steps: 3, uv });
  b.slab(null, roundRect(sw, sh, radii, 6), -t, -t + board, { side: MAT.body, roundBack: 0.35, steps: 3 });
  const spine = shift(roundRect(5, t * 2 - 0.2, [2.4, 0.2, 0.2, 2.4], 10), -sw / 2 + 1.2, 0);
  b.slab(rotateX(90), spine, -sh / 2 + 0.05, sh / 2 - 0.05, { side: MAT.body });
  b.slab(null, shift(roundRect(sw - 6, sh - 6.4, [0.2, 0.8, 0.8, 0.2], 4), -0.6, 0), -t + board, t - board, { side: MAT.pages, noFront: true, noBack: true });
  return { b, stance: 'slab', screen: { width: sw, height: sh }, printed: true };
}

function card(aspect: number): Built {
  const b = new MeshBuilder();
  const sw = 85;
  const sh = sw / aspect;
  b.slab(null, roundRect(sw, sh, 1.6, 8), -0.45, 0.45, { side: MAT.body, front: MAT.print, back: MAT.paper, uv: picture(sw, sh) });
  return { b, stance: 'slab', screen: { width: sw, height: sh }, printed: true };
}

function billboard(aspect: number): Built {
  const b = new MeshBuilder();
  const sw = 600;
  const sh = sw / aspect;
  const rise = 210;
  const edge = 9;
  const panel = translate(0, rise + sh / 2 + edge, 0);
  const outer = roundRect(sw + edge * 2, sh + edge * 2, 1, 4);
  const inner = roundRect(sw, sh, 1, 4);
  const t = 15;
  b.slab(panel, outer, -t, t, { side: MAT.body, roundFront: 0.8, roundBack: 0.8, steps: 3, noFront: true });
  border(b, panel, inset(outer, 0.8), inner, t, 4, MAT.body);
  b.face(panel, inner, t - 4, MAT.print, { uv: picture(sw, sh) });
  for (const side of [-1, 1]) {
    const x = side * sw * 0.27;
    const tall = rise + sh * 0.55;
    b.slab(chain(translate(x, tall / 2, -t - 12), rotateX(90)), circle(11, 40), -tall / 2, tall / 2, { side: MAT.trim });
    b.slab(chain(translate(x, 2.5, -t - 12), LAID), roundRect(58, 58, 4, 6), -2.5, 2.5, { side: MAT.trim, roundFront: 0.8 });
    for (const y of [0.28, 0.72]) b.slab(chain(panel, translate(x, (y - 0.5) * sh * 0.8, -t - 7)), roundRect(40, 12, 2, 4), -8, 8, { side: MAT.trim });
  }
  // Three lamps on arms along the lower edge.
  for (const k of [-1, 0, 1]) {
    const x = k * sw * 0.33;
    b.slab(chain(translate(x, rise - 5, t + 26)), roundRect(3.4, 3.4, 1.6, 6), -34, 22, { side: MAT.trim });
    b.slab(chain(translate(x, rise - 1, t + 50), rotateX(-35)), roundRect(52, 9, 3, 8), -5, 5, { side: MAT.trim, roundFront: 1.5, roundBack: 1.5 });
  }
  return { b, stance: 'standing', screen: { width: sw, height: sh }, printed: true };
}

function construct(kind: DeviceKind, aspect: number): Built {
  switch (kind) {
    case 'phone-pill':
      return phone(aspect, { width: 69, bezel: 1.7, corner: 11.4, thick: 8, round: 1.7, cut: 'pill', lenses: 2 });
    case 'phone-notch':
      return phone(aspect, { width: 66, bezel: 2.7, corner: 10.6, thick: 7.8, round: 0.9, cut: 'notch', lenses: 2 });
    case 'phone-punch':
      return phone(aspect, { width: 70, bezel: 1.6, corner: 8.2, thick: 7.8, round: 2.4, cut: 'punch', lenses: 3 });
    case 'phone-home':
      return phone(aspect, { width: 59, bezel: 2.4, forehead: 14, corner: 10, thick: 7.4, round: 3.4, cut: 'home', lenses: 1 });
    case 'fold-open':
      return foldOpen(aspect);
    case 'fold-closed':
      return foldClosed(aspect);
    case 'tablet':
      return tablet(aspect, { short: 160, bezel: 8.6, corner: 11, thick: 6.4, round: 2.6 });
    case 'tablet-slim':
      return tablet(aspect, { short: 172, bezel: 5.6, corner: 12.4, thick: 5.6, round: 0.9 });
    case 'tablet-home':
      return tablet(aspect, { short: 150, bezel: 6, corner: 10, thick: 7, round: 3.2, home: true });
    case 'laptop':
      return laptop(aspect, { bezel: 6.4, chin: 12, corner: 7, thick: 13, lid: 5, cut: false, open: 112 });
    case 'laptop-slim':
      return laptop(aspect, { bezel: 3.6, chin: 7, corner: 8.4, thick: 10.4, lid: 4, cut: true, open: 110 });
    case 'monitor':
      return display(aspect, { width: 540, bezel: 7, chin: 15, thick: 20, corner: 6, foot: 'plate', rise: 118 });
    case 'monitor-wide':
      return display(aspect, { width: 760, bezel: 7, chin: 9, thick: 22, corner: 6, foot: 'plate', rise: 118 });
    case 'desktop':
      return display(aspect, { width: 520, bezel: 9, chin: 34, solid: true, thick: 13, corner: 9, foot: 'plate', rise: 88 });
    case 'tv':
      return display(aspect, { width: 1000, bezel: 6, chin: 10, thick: 24, corner: 3, foot: 'blades', rise: 62 });
    case 'watch':
      return watch(aspect, false);
    case 'watch-round':
      return watch(1, true);
    case 'browser':
      return browser(aspect, 'bar');
    case 'browser-tabs':
      return browser(aspect, 'tabs');
    case 'browser-minimal':
      return browser(aspect, 'minimal');
    case 'poster':
      return poster(aspect, false);
    case 'poster-frame':
      return poster(aspect, true);
    case 'book':
      return book(aspect);
    case 'card':
      return card(aspect);
    case 'billboard':
      return billboard(aspect);
    default:
      return phone(aspect, { width: 68, bezel: 2.5, corner: 9.8, thick: 7.8, round: 2.9, cut: 'speaker', lenses: 2 });
  }
}

/** How a device stands, without building it. */
export function stanceOf(kind: DeviceKind): Stance {
  if (kind === 'watch' || kind === 'watch-round') return 'watch';
  const feet: DeviceKind[] = ['laptop', 'laptop-slim', 'monitor', 'monitor-wide', 'desktop', 'tv', 'billboard'];
  return feet.indexOf(kind) === -1 ? 'slab' : 'standing';
}

/** Makes a slab thicker or thinner. Rounded edges stretch with it, so their normals are turned to match. */
function deepen(mesh: Mesh, k: number): void {
  const v = mesh.vertices;
  for (let o = 0; o < v.length; o += STRIDE) {
    v[o + 2] *= k;
    const [x, y, z] = normalize([v[o + 3], v[o + 4], v[o + 5] / k]);
    v[o + 3] = x;
    v[o + 4] = y;
    v[o + 5] = z;
  }
}

/** The solid for a device whose picture has the given proportions (width over height). `depth` scales the thickness of
 * things without a foot; 1 is how they are made. */
export function buildModel(kind: DeviceKind, aspect: number, depth = 1): Model {
  const built = construct(kind, Math.min(6, Math.max(0.16, aspect)));
  const mesh = built.b.build();
  if (depth !== 1 && built.stance === 'slab') deepen(mesh, Math.min(4, Math.max(0.25, depth)));
  return { mesh, stance: built.stance, screen: built.screen, hull: hull(mesh), printed: built.printed === true };
}

/** The outer box of a model, for placing copies beside each other. */
export function sizeOf(points: ReadonlyArray<Vec3>, m?: Mat4): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    const q = m ? point(m, p) : p;
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], q[i]);
      max[i] = Math.max(max[i], q[i]);
    }
  }
  return { min, max };
}
