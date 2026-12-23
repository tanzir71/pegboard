// What a mockup is made of, apart from its pixels: the settings of a 3D view and of a photo, the picture's shape, and the
// recipe that is kept on a placed mockup so it can be made again when its frame changes. No DOM and no figma here.
import { DEFAULT_CUSTOM_SHELL, DEVICES, FINISHES, type DeviceKind, type FitMode, type ShellChoice } from './devices';
import { stanceOf } from './render/models';
import { VIEWS, viewCamera, type Camera, type LightSide, type ViewId } from './render/scene';
import type { Point } from './warp';

export type PictureShape = 'wide' | 'landscape' | 'square' | 'portrait' | 'story';

export const PICTURE_SHAPES: ReadonlyArray<{ id: PictureShape; label: string; aspect: number }> = [
  { id: 'wide', label: 'Wide 16:9', aspect: 16 / 9 },
  { id: 'landscape', label: 'Landscape 4:3', aspect: 4 / 3 },
  { id: 'square', label: 'Square 1:1', aspect: 1 },
  { id: 'portrait', label: 'Portrait 4:5', aspect: 4 / 5 },
  { id: 'story', label: 'Story 9:16', aspect: 9 / 16 },
];

/** Longest side of the finished picture in px. Figma images stop at 4096. */
export const PICTURE_SIZES = [1024, 2048, 3072, 4096] as const;

export function pictureSize(shape: PictureShape, longest: number): { width: number; height: number } {
  const found = PICTURE_SHAPES.filter((s) => s.id === shape)[0] || PICTURE_SHAPES[1];
  const side = Math.min(4096, Math.max(64, Math.round(longest)));
  return found.aspect >= 1 ? { width: side, height: Math.round(side / found.aspect) } : { width: Math.round(side * found.aspect), height: side };
}

/** The device, its colour and how the frame sits in it. Shared by the flat and the 3D mockups. */
export interface Body {
  device: DeviceKind;
  shell: ShellChoice;
  custom: string;
  fit: FitMode;
}

export interface SolidLook {
  view: ViewId;
  /** Where the camera stands now; the view's own camera until the person turns the device. */
  camera: Camera;
  light: LightSide;
  /** These run from 0 to 100. */
  softness: number;
  shadow: number;
  reflection: number;
  glare: number;
  /** Percent. */
  zoom: number;
  thickness: number;
  backdrop: boolean;
  backdropColor: string;
  shape: PictureShape;
  size: number;
}

export const DEFAULT_SOLID: SolidLook = {
  view: 'left',
  camera: viewCamera('left', 'slab'),
  light: 'left',
  softness: 50,
  shadow: 70,
  reflection: 0,
  glare: 35,
  zoom: 100,
  thickness: 100,
  backdrop: true,
  backdropColor: '#E9EBEE',
  shape: 'landscape',
  size: 2048,
};

/** The camera of a view, unless the person has turned the device: then their own angle stays. */
export function cameraFor(look: SolidLook, before: DeviceKind, after: DeviceKind): Camera {
  const own = viewCamera(look.view, stanceOf(before));
  const c = look.camera;
  const untouched = c.yaw === own.yaw && c.pitch === own.pitch && c.roll === own.roll && c.lens === own.lens;
  return untouched ? viewCamera(look.view, stanceOf(after)) : c;
}

export type ScreenFill = 'cover' | 'stretch';
export type PhotoOutput = 'one' | 'over';

export interface PhotoLook {
  /** Rounded corners as a share of the screen's short side, 0 to 50. */
  corner: number;
  blend: 'normal' | 'multiply';
  opacity: number;
  /** 0 to 100, scaled to the size of the photo. */
  blur: number;
  /** How far the picture takes the black, white and tint of the photo around it. */
  match: number;
  fill: ScreenFill;
}

export const DEFAULT_PHOTO: PhotoLook = { corner: 0, blend: 'normal', opacity: 100, blur: 6, match: 60, fill: 'cover' };

export interface Recipe {
  v: 1;
  mode: 'solid' | 'photo' | 'flat';
  body?: Body;
  solid?: SolidLook;
  photo?: PhotoLook;
  /** The four corners on the photo as shares of its width and height, from the top left clockwise. */
  corners?: Point[];
  /** The photo a separate layer lies over. */
  over?: string;
}

const pick = (v: unknown, lo: number, hi: number, fallback: number): number => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const oneOf = <T extends string>(v: unknown, list: ReadonlyArray<T>, fallback: T): T => (list.indexOf(v as T) === -1 ? fallback : (v as T));
const hex = (v: unknown, fallback: string): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback);

export function cleanBody(raw: Partial<Body> | null | undefined): Body {
  const b = raw || {};
  return {
    device: oneOf(b.device, DEVICES.map((d) => d.kind), 'phone'),
    shell: oneOf<ShellChoice>(b.shell, [...FINISHES.map((f) => f.id), 'custom'], 'dark'),
    custom: hex(b.custom, DEFAULT_CUSTOM_SHELL),
    fit: oneOf<FitMode>(b.fit, ['frame', 'device'], 'frame'),
  };
}

/** Settings from storage or from a layer may be old or cut short. Whatever is missing takes its usual value. */
export function cleanSolid(raw: Partial<SolidLook> | null | undefined): SolidLook {
  const s = raw || {};
  const d = DEFAULT_SOLID;
  const view = oneOf(s.view, VIEWS.map((v) => v.id), d.view);
  const own = viewCamera(view, 'slab');
  const c: Partial<Camera> = s.camera || own;
  return {
    view,
    camera: { yaw: pick(c.yaw, -3600, 3600, own.yaw), pitch: pick(c.pitch, -90, 90, own.pitch), roll: pick(c.roll, -180, 180, own.roll), lens: pick(c.lens, 0, 100, own.lens) },
    light: oneOf<LightSide>(s.light, ['left', 'top', 'right'], d.light),
    softness: pick(s.softness, 0, 100, d.softness),
    shadow: pick(s.shadow, 0, 100, d.shadow),
    reflection: pick(s.reflection, 0, 100, d.reflection),
    glare: pick(s.glare, 0, 100, d.glare),
    zoom: pick(s.zoom, 50, 300, d.zoom),
    thickness: pick(s.thickness, 25, 300, d.thickness),
    backdrop: typeof s.backdrop === 'boolean' ? s.backdrop : d.backdrop,
    backdropColor: hex(s.backdropColor, d.backdropColor),
    shape: oneOf(s.shape, PICTURE_SHAPES.map((p) => p.id), d.shape),
    size: pick(s.size, 512, 4096, d.size),
  };
}

export function cleanPhoto(raw: Partial<PhotoLook> | null | undefined): PhotoLook {
  const p = raw || {};
  const d = DEFAULT_PHOTO;
  return {
    corner: pick(p.corner, 0, 50, d.corner),
    blend: oneOf<PhotoLook['blend']>(p.blend, ['normal', 'multiply'], d.blend),
    opacity: pick(p.opacity, 0, 100, d.opacity),
    blur: pick(p.blur, 0, 100, d.blur),
    match: pick(p.match, 0, 100, d.match),
    fill: oneOf<ScreenFill>(p.fill, ['cover', 'stretch'], d.fill),
  };
}

export function cleanCorners(raw: unknown): Point[] | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const out: Point[] = [];
  for (const p of raw as Array<Partial<Point> | null>) {
    if (!p || typeof p.x !== 'number' || typeof p.y !== 'number' || !isFinite(p.x) || !isFinite(p.y)) return null;
    out.push({ x: Math.min(1.5, Math.max(-0.5, p.x)), y: Math.min(1.5, Math.max(-0.5, p.y)) });
  }
  return out;
}

/** Reads the recipe kept on a layer. Null when it is not one of ours or cannot be made again. */
export function readRecipe(text: string): Recipe | null {
  let raw: Partial<Recipe> | null;
  try {
    raw = JSON.parse(text) as Partial<Recipe> | null;
  } catch (_err) {
    return null;
  }
  if (!raw || raw.v !== 1) return null;
  if (raw.mode === 'solid') return { v: 1, mode: 'solid', body: cleanBody(raw.body), solid: cleanSolid(raw.solid) };
  if (raw.mode === 'flat') return { v: 1, mode: 'flat', body: cleanBody(raw.body) };
  if (raw.mode === 'photo') {
    const corners = cleanCorners(raw.corners);
    if (!corners) return null;
    const out: Recipe = { v: 1, mode: 'photo', photo: cleanPhoto(raw.photo), corners };
    if (typeof raw.over === 'string') out.over = raw.over;
    return out;
  }
  return null;
}

/** Corners per photo, newest first. Old photos fall off the end so storage stays small. */
export type CornerBook = Array<{ key: string; corners: Point[]; look: PhotoLook }>;

export const MAX_PHOTOS_REMEMBERED = 60;

export function remember(book: CornerBook, key: string, corners: Point[], look: PhotoLook): CornerBook {
  return [{ key, corners, look }, ...book.filter((b) => b.key !== key)].slice(0, MAX_PHOTOS_REMEMBERED);
}

export function recall(book: CornerBook, key: string): { corners: Point[]; look: PhotoLook } | null {
  for (const b of book) {
    if (!b || b.key !== key) continue;
    const corners = cleanCorners(b.corners);
    return corners ? { corners, look: cleanPhoto(b.look) } : null;
  }
  return null;
}
