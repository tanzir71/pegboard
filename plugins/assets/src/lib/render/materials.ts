// What the parts of a device are made of, worked out from one body colour.
import { hexToRgb, type RGB } from '@ofp/shared';
import type { Vec3 } from './math';

/** Material numbers, as the meshes use them. */
export const MAT = {
  body: 0,
  /** Buttons, crowns and trims: the body, a touch darker. */
  trim: 1,
  /** The black glass around a screen. */
  glass: 2,
  /** Shows the frame, lit from behind. */
  screen: 3,
  /** Rubber, ports, hinges and gaps. */
  dark: 4,
  key: 5,
  /** The back plate. */
  back: 6,
  lens: 7,
  /** Shows the frame as ink on paper: it takes the light of the scene. */
  print: 8,
  /** The side of a block of pages, drawn as fine lines. */
  pages: 9,
  strap: 10,
  /** Window bar, its details and the address field. */
  bar: 11,
  detail: 12,
  field: 13,
  paper: 14,
  /** Polished edges. */
  polish: 15,
} as const;

export const MATERIAL_COUNT = 16;

export interface Material {
  /** Linear light, 0 to 1. */
  color: Vec3;
  /** 0 for plastic, glass and paper, 1 for bare metal. */
  metal: number;
  /** 0 is a mirror, 1 is chalk. */
  rough: number;
  /** 0 plain, 1 screen, 2 print, 3 pages, 4 window chrome. */
  kind: number;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
export const linear = (c: RGB): Vec3 => [toLinear(c.r), toLinear(c.g), toLinear(c.b)];
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const luma = (c: Vec3) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;

const BLACK: Vec3 = [0.004, 0.004, 0.005];
const INK: Vec3 = [0.012, 0.012, 0.014];

/** metal says whether the body is metal; glossy plastic and paint otherwise. */
export function materialsFor(hex: string, metal: boolean): Material[] {
  const parsed = hexToRgb(hex) || { r: 0.11, g: 0.12, b: 0.14, a: 1 };
  const body = linear(parsed);
  const light = luma(body) > 0.3;
  const m = metal ? 1 : 0;
  const plain = (color: Vec3, rough: number, metalness = 0, kind = 0): Material => ({ color, metal: metalness, rough, kind });
  const detail = light ? mix(body, INK, 0.28) : mix(body, [0.9, 0.9, 0.92], 0.2);
  const list: Material[] = [];
  list[MAT.body] = plain(body, metal ? 0.34 : 0.42, m);
  list[MAT.trim] = plain(mix(body, INK, 0.12), metal ? 0.26 : 0.36, m);
  list[MAT.glass] = plain(BLACK, 0.04);
  list[MAT.screen] = plain([0.9, 0.9, 0.9], 0.04, 0, 1);
  list[MAT.dark] = plain(INK, 0.62);
  list[MAT.key] = plain(light && !metal ? [0.72, 0.72, 0.72] : [0.018, 0.018, 0.02], 0.58);
  list[MAT.back] = plain(mix(body, INK, light ? 0.04 : 0), 0.3, metal ? 0.55 : 0);
  list[MAT.lens] = plain([0.003, 0.003, 0.006], 0.03);
  list[MAT.print] = plain([0.9, 0.9, 0.9], 0.78, 0, 2);
  list[MAT.pages] = plain([0.82, 0.79, 0.72], 0.9, 0, 3);
  list[MAT.strap] = plain(mix(body, INK, light ? 0.1 : 0.25), 0.66);
  list[MAT.bar] = plain(body, 0.6, 0, 4);
  list[MAT.detail] = plain(detail, 0.6, 0, 4);
  list[MAT.field] = plain(light ? mix(body, INK, 0.09) : mix(body, [0.9, 0.9, 0.92], 0.06), 0.6, 0, 4);
  list[MAT.paper] = plain([0.86, 0.86, 0.85], 0.85);
  list[MAT.polish] = plain(mix(body, [1, 1, 1], metal ? 0.18 : 0.05), 0.12, m);
  return list;
}
