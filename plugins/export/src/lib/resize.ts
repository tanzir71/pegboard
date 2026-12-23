// One design in many sizes: whether it is cropped or given more room, where it lies, and what the files are called.
import type { Edges } from './edges';
import { SIZES, type Preset } from './sizes';

interface Size {
  width: number;
  height: number;
}

export interface Box extends Size {
  x: number;
  y: number;
}

/** 'auto' gives a design more room where its edges have one colour, and crops it where they do not. */
export type ResizeMode = 'auto' | 'crop' | 'fit';

/** The point of the design to keep in view when it is cropped, from 0 to 1 on both axes. */
export interface Focus {
  x: number;
  y: number;
}

export const CENTRE: Focus = { x: 0.5, y: 0.5 };

/** The same shape, give or take a rounded pixel. */
const alike = (a: Size, b: Size): boolean => Math.abs((a.width / a.height) * (b.height / b.width) - 1) < 0.004;

/** Which two edges a design is carried on past when it is fitted into another shape. */
export function openSides(design: Size, target: Size): ['top', 'bottom'] | ['left', 'right'] {
  return design.width / design.height > target.width / target.height ? ['top', 'bottom'] : ['left', 'right'];
}

export function howToResize(mode: ResizeMode, design: Size, target: Size, edges: Edges): 'crop' | 'fit' {
  if (alike(design, target)) return 'crop';
  if (mode !== 'auto') return mode;
  const [a, b] = openSides(design, target);
  return edges[a] !== null && edges[b] !== null ? 'fit' : 'crop';
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** Where the whole design lies in the target. When cropped it is larger than the target on one axis. */
export function lay(how: 'crop' | 'fit', design: Size, target: Size, focus: Focus = CENTRE): Box {
  const across = target.width / design.width;
  const down = target.height / design.height;
  const scale = how === 'crop' ? Math.max(across, down) : Math.min(across, down);
  const width = design.width * scale;
  const height = design.height * scale;
  if (how === 'fit') return { x: (target.width - width) / 2, y: (target.height - height) / 2, width, height };
  // The focus goes to the middle, as far as the design reaches.
  return {
    x: clamp(target.width / 2 - focus.x * width, target.width - width, 0),
    y: clamp(target.height / 2 - focus.y * height, target.height - height, 0),
    width,
    height,
  };
}

/** The focus after the design was dragged by this many px of the target. */
export function dragFocus(design: Size, target: Size, focus: Focus, dx: number, dy: number): Focus {
  const from = lay('crop', design, target, focus);
  const x = clamp(from.x + dx, target.width - from.width, 0);
  const y = clamp(from.y + dy, target.height - from.height, 0);
  return { x: clamp((target.width / 2 - x) / from.width, 0, 1), y: clamp((target.height / 2 - y) / from.height, 0, 1) };
}

/** The room around a fitted design in the colours of its own edges. One px goes under the design, so no gap shows. */
export function bandsOf(design: Size, target: Size, edges: Edges): Array<Box & { hex: string }> {
  const at = lay('fit', design, target);
  const [a, b] = openSides(design, target);
  const first = edges[a];
  const second = edges[b];
  if (first === null || second === null) return [];
  if (a === 'top') {
    return [
      { x: 0, y: 0, width: target.width, height: at.y + 1, hex: first },
      { x: 0, y: at.y + at.height - 1, width: target.width, height: target.height - at.y - at.height + 1, hex: second },
    ];
  }
  return [
    { x: 0, y: 0, width: at.x + 1, height: target.height, hex: first },
    { x: at.x + at.width - 1, y: 0, width: target.width - at.x - at.width + 1, height: target.height, hex: second },
  ];
}

/** A size of one's own, as "1200x400". */
export function ownSize(id: string): Preset | null {
  const found = /^(\d{1,5})x(\d{1,5})$/.exec(id);
  if (!found) return null;
  const width = Number(found[1]);
  const height = Number(found[2]);
  if (width < 1 || height < 1 || width > MOST || height > MOST) return null;
  return { id, kind: 'web', group: 'Own size', label: 'Own size', width, height };
}

/** Longest side of a size of one's own. */
export const MOST = 8000;

/** Presets and own sizes by id, in the order of the list. Ids that are not known any more are passed over. */
export function sizesOf(ids: ReadonlyArray<string>): Preset[] {
  const own = ids.map(ownSize).filter((size): size is Preset => size !== null);
  return SIZES.filter((size) => ids.indexOf(size.id) !== -1).concat(own);
}

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

/** Path of one file without its extension. Every design gets a folder when there are several, and so does every group. */
export function resizedPath(design: string, preset: Preset, many: { designs: boolean; groups: boolean }): string {
  const size = `${preset.width}x${preset.height}`;
  const name = slug(design) || 'design';
  const site = slug(preset.group);
  const label = slug(preset.label);
  const file = [many.designs ? '' : name, many.groups ? '' : site, label === site ? '' : label, size].filter(Boolean).join('-');
  return [many.designs ? name : '', many.groups ? site : '', file].filter(Boolean).join('/');
}

/** Makes paths differ when two designs or sizes share a name. */
export function uniquePaths(paths: ReadonlyArray<string>): string[] {
  const count = new Map<string, number>();
  return paths.map((path) => {
    const n = (count.get(path) || 0) + 1;
    count.set(path, n);
    return n === 1 ? path : `${path}-${n}`;
  });
}
