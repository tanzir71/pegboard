// Where the devices stand and where the camera looks from. A view is a placement (standing, lying, floating, one to
// three devices) plus a camera that circles it, so dragging only moves the camera and the shadows stay true.
import type { Stance } from './models';
import { sizeOf } from './models';
import { chain, dot, frustum, normalize, point, rad, rotateX, rotateY, rotateZ, translate, type Mat4, type Vec3 } from './math';

export type ViewId = 'front' | 'left' | 'right' | 'flat' | 'float' | 'pair' | 'trio' | 'iso';

export interface Camera {
  /** Degrees around the device. Positive looks at its right-hand side. */
  yaw: number;
  /** Degrees above the ground. 90 looks straight down. */
  pitch: number;
  /** Degrees the picture itself is turned. */
  roll: number;
  /** 0 is a long lens with almost no perspective, 100 is a wide one. */
  lens: number;
}

export interface ViewInfo {
  id: ViewId;
  label: string;
  /** Name for things that stand on a foot, where the slab name would be wrong. */
  standing?: string;
  devices: number;
}

export const VIEWS: ReadonlyArray<ViewInfo> = [
  { id: 'front', label: 'Front', devices: 1 },
  { id: 'left', label: 'From left', devices: 1 },
  { id: 'right', label: 'From right', devices: 1 },
  { id: 'flat', label: 'Lying flat', standing: 'From above', devices: 1 },
  { id: 'float', label: 'Floating', devices: 1 },
  { id: 'pair', label: 'Pair', devices: 2 },
  { id: 'trio', label: 'Trio', devices: 3 },
  { id: 'iso', label: 'Isometric', devices: 1 },
];

export function viewInfo(id: ViewId): ViewInfo {
  for (const v of VIEWS) if (v.id === id) return v;
  return VIEWS[0];
}

export const viewLabel = (id: ViewId, stance: Stance) => {
  const v = viewInfo(id);
  return (stance === 'standing' && v.standing) || v.label;
};

/** The camera a view starts with. */
export function viewCamera(id: ViewId, stance: Stance): Camera {
  const standing = stance === 'standing';
  switch (id) {
    case 'front':
      return standing ? { yaw: 0, pitch: 7, roll: 0, lens: 45 } : { yaw: 0, pitch: 90, roll: 0, lens: 30 };
    case 'left':
      return { yaw: -34, pitch: standing ? 15 : 9, roll: 0, lens: 55 };
    case 'right':
      return { yaw: 34, pitch: standing ? 15 : 9, roll: 0, lens: 55 };
    case 'flat':
      return standing ? { yaw: 30, pitch: 48, roll: 0, lens: 45 } : { yaw: -36, pitch: 34, roll: 0, lens: 55 };
    case 'float':
      return { yaw: standing ? -24 : 0, pitch: 12, roll: 0, lens: 60 };
    case 'pair':
      return standing ? { yaw: -20, pitch: 14, roll: 0, lens: 50 } : { yaw: -32, pitch: 46, roll: 0, lens: 45 };
    case 'trio':
      return { yaw: 0, pitch: standing ? 12 : 7, roll: 0, lens: 60 };
    case 'iso':
      return { yaw: 45, pitch: 35.26, roll: 0, lens: 0 };
  }
}

interface Pose {
  turn: Mat4;
  /** Sideways and depth offsets, in widths and heights of the device as posed. */
  x: number;
  z: number;
  /** Gap to the ground in device heights. */
  lift: number;
}

const LIE = rotateX(-90);

function poses(id: ViewId, stance: Stance): Pose[] {
  const at = (turn: Mat4, x = 0, z = 0, lift = 0): Pose => ({ turn, x, z, lift });
  if (stance === 'standing') {
    if (id === 'float') return [at(chain(rotateX(8), rotateZ(-5)), 0, 0, 0.16)];
    if (id === 'pair') return [at(rotateY(12), 0.3, 0.34), at(rotateY(-8), -0.42, -0.42)];
    if (id === 'trio') return [at(rotateY(0), 0, 0.42), at(rotateY(20), -0.66, -0.26), at(rotateY(-20), 0.66, -0.26)];
    return [at(rotateY(0))];
  }
  switch (id) {
    case 'left':
    case 'right':
      return [at(rotateY(0))];
    case 'float':
      return [at(chain(rotateY(-26), rotateX(-14), rotateZ(9)), 0, 0, 0.22)];
    case 'pair':
      // Two layers, the upper one hovering a little to the side.
      return [at(LIE, 0.36, -0.1, 0.13), at(LIE, -0.36, 0.1, 0)];
    case 'trio':
      return [at(rotateY(0), 0, 0.42), at(rotateY(26), -0.92, -0.16), at(rotateY(-26), 0.92, -0.16)];
    default:
      return [at(LIE)];
  }
}

/** One matrix per device, first the one that matters most. Every device rests on, or hovers above, the ground at y = 0. */
export function placeDevices(id: ViewId, stance: Stance, hull: ReadonlyArray<Vec3>, turned: boolean): Mat4[] {
  // A picture that is wider than tall turns a phone or a tablet on its side before it is posed.
  const root = turned ? rotateZ(90) : rotateZ(0);
  const own = sizeOf(hull, root);
  const width = own.max[0] - own.min[0];
  const height = own.max[1] - own.min[1];
  const list = poses(id, stance);
  const placed = list.map((pose) => {
    const m = chain(pose.turn, root);
    const box = sizeOf(hull, m);
    const deep = pose.turn === LIE || stance === 'standing' ? box.max[2] - box.min[2] : width;
    return chain(translate(pose.x * width - (box.min[0] + box.max[0]) / 2, pose.lift * height - box.min[1], pose.z * deep - (stance === 'standing' ? 0 : (box.min[2] + box.max[2]) / 2)), m);
  });
  return placed;
}

/** The framing points of every device, where they stand. */
export function placedPoints(hull: ReadonlyArray<Vec3>, devices: ReadonlyArray<Mat4>): Vec3[] {
  const out: Vec3[] = [];
  for (const m of devices) for (const p of hull) out.push(point(m, p));
  return out;
}

/** Unit vectors of a camera that circles the scene: sideways, up, and from the scene towards the camera. */
export function cameraAxes(camera: Camera): { right: Vec3; up: Vec3; back: Vec3 } {
  const y = rad(camera.yaw);
  const p = rad(camera.pitch);
  const right: Vec3 = [Math.cos(y), 0, -Math.sin(y)];
  const back: Vec3 = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
  const up: Vec3 = [-Math.sin(y) * Math.sin(p), Math.cos(p), -Math.cos(y) * Math.sin(p)];
  if (camera.roll === 0) return { right, up, back };
  const c = Math.cos(rad(camera.roll));
  const s = Math.sin(rad(camera.roll));
  const mix = (a: Vec3, b: Vec3, ka: number, kb: number): Vec3 => [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb];
  return { right: mix(right, up, c, s), up: mix(right, up, -s, c), back };
}

export interface Shot {
  /** World to camera. */
  view: Mat4;
  eye: Vec3;
  /** The picture window on the plane one unit in front of the camera. */
  window: { l: number; r: number; b: number; t: number };
  near: number;
  far: number;
  /** Radius of the ball around the devices, and its middle. */
  radius: number;
  centre: Vec3;
}

/** Camera distance in scene radii: far away for a long lens, close for a wide one. */
export function lensDistance(lens: number): number {
  const k = Math.min(100, Math.max(0, lens)) / 100;
  return 2.35 + 22 * Math.pow(1 - k, 2.6);
}

export interface Framing {
  /** Width over height of the picture. */
  aspect: number;
  /** Empty border as a share of the shorter side. */
  margin: number;
  /** 100 fits the devices in the picture; more moves in. */
  zoom: number;
}

/**
 * Frames the devices exactly: the picture window is cut around their outline as the camera sees it, so they are
 * centred and never cropped at 100 % zoom, whatever the angle. `reach` holds ground points the shadow falls on.
 */
export function frameShot(camera: Camera, points: ReadonlyArray<Vec3>, reach: ReadonlyArray<Vec3>, framing: Framing): Shot {
  const box = sizeOf(points);
  const centre: Vec3 = [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
  let radius = 1e-6;
  for (const p of points) radius = Math.max(radius, Math.hypot(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]));
  const { right, up, back } = cameraAxes(camera);
  const distance = radius * lensDistance(camera.lens);
  const eye: Vec3 = [centre[0] + back[0] * distance, centre[1] + back[1] * distance, centre[2] + back[2] * distance];
  const view: Mat4 = [right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, -dot(right, eye), -dot(up, eye), -dot(back, eye), 1];

  const span = (list: ReadonlyArray<Vec3>) => {
    const s = { l: Infinity, r: -Infinity, b: Infinity, t: -Infinity };
    for (const p of list) {
      const q = point(view, p);
      const z = Math.max(1e-3, -q[2]);
      s.l = Math.min(s.l, q[0] / z);
      s.r = Math.max(s.r, q[0] / z);
      s.b = Math.min(s.b, q[1] / z);
      s.t = Math.max(s.t, q[1] / z);
    }
    return s;
  };
  const device = span(points);
  const w = device.r - device.l;
  const h = device.t - device.b;
  // The shadow may widen the picture, but only so far: the device stays the subject.
  if (reach.length > 0) {
    const s = span(reach);
    device.l = Math.max(device.l - w * 0.16, Math.min(device.l, s.l));
    device.r = Math.min(device.r + w * 0.16, Math.max(device.r, s.r));
    device.b = Math.max(device.b - h * 0.16, Math.min(device.b, s.b));
    device.t = Math.min(device.t + h * 0.16, Math.max(device.t, s.t));
  }
  const cx = (device.l + device.r) / 2;
  const cy = (device.b + device.t) / 2;
  const pad = 1 - 2 * Math.min(0.4, Math.max(0, framing.margin));
  const need = Math.max((device.r - device.l) / framing.aspect, device.t - device.b) / pad / 2;
  // The margin is a share of the shorter side, so wide pictures do not get wide borders.
  const halfH = need / Math.max(0.1, framing.zoom / 100);
  const halfW = halfH * framing.aspect;
  const window = { l: cx - halfW, r: cx + halfW, b: cy - halfH, t: cy + halfH };
  return { view, eye, window, near: Math.max(radius * 0.02, distance - radius * 1.25), far: distance + radius * 6, radius, centre };
}

export interface Tile {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The projection for one tile of a picture, moved by a part of a pixel for smooth edges. Tiles count from the top left. */
export function tileProjection(shot: Shot, width: number, height: number, tile: Tile, jitterX = 0, jitterY = 0): Mat4 {
  const { l, r, b, t } = shot.window;
  const px = (r - l) / width;
  const py = (t - b) / height;
  const x0 = l + (tile.x + jitterX) * px;
  const y1 = t - (tile.y + jitterY) * py;
  return frustum(x0, x0 + tile.width * px, y1 - tile.height * py, y1, shot.near, shot.far);
}

/** Cuts a picture into tiles no larger than `size`. */
export function tiles(width: number, height: number, size: number): Tile[] {
  const out: Tile[] = [];
  for (let y = 0; y < height; y += size) for (let x = 0; x < width; x += size) out.push({ x, y, width: Math.min(size, width - x), height: Math.min(size, height - y) });
  return out;
}

export type LightSide = 'left' | 'top' | 'right';

/** One direction the scene is lit from, for one pass. Directions point towards the light, in the camera's compass. */
export interface LightSample {
  direction: Vec3;
  /** True for the main lamp, false for the light that comes from all around. */
  key: boolean;
}

/** Where the middle of the main lamp hangs, seen from the camera's side: x to the right, y up, z towards the camera. */
export function lampDirection(side: LightSide, pitch: number): Vec3 {
  // Looking down on something lying flat, the lamp has to stay off to the top of the picture to throw a shadow towards us.
  const down = Math.min(1, Math.max(0, (pitch - 35) / 55));
  const x = side === 'left' ? -0.62 : side === 'right' ? 0.62 : 0;
  return normalize([x, 1.35 - 0.3 * down, 0.66 * (1 - down) - 0.72 * down]);
}

const halton = (i: number, base: number) => {
  let f = 1;
  let r = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    f /= base;
    r += f * (n % base);
  }
  return r;
};

/** Offsets inside a pixel for pass i, spread evenly and weighted towards the middle. */
export function jitter(i: number): [number, number] {
  const tent = (u: number) => (u < 0.5 ? Math.sqrt(2 * u) - 1 : 1 - Math.sqrt(2 - 2 * u));
  return [tent(halton(i + 1, 2)) * 0.85, tent(halton(i + 1, 3)) * 0.85];
}

/** Light samples for pass i of a picture, alternating between the lamp and the room. `softness` is 0 to 100. */
export function lightSample(i: number, lamp: Vec3, softness: number): LightSample {
  const n = Math.floor(i / 2) + 1;
  const u = halton(n, 5);
  const v = halton(n, 7);
  if (i % 2 === 0) {
    // An even spread over a round lamp.
    const spread = 0.1 + (Math.min(100, Math.max(0, softness)) / 100) * 0.62;
    const r = Math.sqrt(u) * spread;
    const a = v * Math.PI * 2;
    const side = normalize(Math.abs(lamp[1]) > 0.95 ? [1, 0, 0] : [lamp[2], 0, -lamp[0]]);
    const over: Vec3 = [lamp[1] * side[2] - lamp[2] * side[1], lamp[2] * side[0] - lamp[0] * side[2], lamp[0] * side[1] - lamp[1] * side[0]];
    const d: Vec3 = [0, 1, 2].map((k) => lamp[k] + (side[k] * Math.cos(a) + over[k] * Math.sin(a)) * r) as Vec3;
    return { direction: normalize([d[0], Math.max(0.12, d[1]), d[2]]), key: true };
  }
  // The room: more light from above, none from below or right along the ground.
  const y = 0.2 + 0.8 * Math.sqrt(u);
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const a = v * Math.PI * 2;
  return { direction: [Math.cos(a) * r, y, Math.sin(a) * r], key: false };
}

/** Turns a direction from the camera's compass to the world's. */
export function toWorld(d: Vec3, yaw: number): Vec3 {
  const c = Math.cos(rad(yaw));
  const s = Math.sin(rad(yaw));
  return [d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c];
}

/** The ground points the lamp's shadow reaches, for framing. */
export function shadowReach(points: ReadonlyArray<Vec3>, lampWorld: Vec3): Vec3[] {
  const k = 1 / Math.max(0.2, lampWorld[1]);
  return points.map((p) => [p[0] - lampWorld[0] * p[1] * k, 0, p[2] - lampWorld[2] * p[1] * k] as Vec3);
}
