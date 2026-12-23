// The pattern library: every pattern, the settings a person can change, and the SVG each output is made from.
import { f } from './geometry';
import { createRandom } from './random';
import { BASIC } from './patterns/basic';
import { CLASSIC } from './patterns/classic';
import { cover, layers, tileOf, zoomed, type Cover, type Placed } from './patterns/cover';
import type { MeasureKey, Measures, PatternDef, Range } from './patterns/define';
import { mergedSvg, type Cell } from './patterns/marks';
import { ORGANIC } from './patterns/organic';
import { WOVEN } from './patterns/woven';

export type { MeasureKey, PatternDef } from './patterns/define';

export interface PatternOptions {
  kind: string;
  /** Distance between repeats, in px. */
  tile: number;
  /** Size of each mark, in px. */
  mark: number;
  /** Line thickness, in px. */
  stroke: number;
  /** Room between shapes, in px. */
  gap: number;
  /** Everything at once, in percent. */
  zoom: number;
  /** Degrees, clockwise. */
  rotation: number;
  seed: number;
  /** The background, then the inks the pattern uses. */
  colors: string[];
  /** Leave the background see-through. */
  clear: boolean;
}

/** The most shapes, and the most corners and curve handles, one insert will make. Past this a canvas gets slow. */
export const MAX_MARKS = 12000;
const MAX_POINTS = 240000;

const GROUP_ORDER = ['Dots', 'Lines and stripes', 'Checks and plaids', 'Grids', 'Waves', 'Zigzag and herringbone', 'Triangles', 'Hexagons', 'Scales', 'Tiles', 'Japanese', 'Bricks and parquet', 'Crosses and stars', 'Blobs and stone', 'Memphis shapes', 'Contours and circuits', 'Weaves and knots', 'Isometric', 'Halftone', 'Curves from maths'];

const ALL: PatternDef[] = [...BASIC, ...CLASSIC, ...ORGANIC, ...WOVEN];
/** Every pattern, group by group. */
export const PATTERNS: PatternDef[] = GROUP_ORDER.reduce<PatternDef[]>((out, group) => out.concat(ALL.filter((p) => p.group === group)), []);
export const PATTERN_GROUPS: string[] = GROUP_ORDER;

const BY_ID = new Map(PATTERNS.map((p) => [p.id, p]));
export const patternOf = (id: string): PatternDef => BY_ID.get(id) ?? PATTERNS[0];

const SPARE: Record<MeasureKey, number> = { tile: 24, mark: 6, stroke: 2, gap: 0 };

/** How a pattern starts out: its own measures and its own colours. */
export function defaultsFor(id: string): PatternOptions {
  const def = patternOf(id);
  const at = (k: MeasureKey) => def.uses[k]?.[0] ?? SPARE[k];
  return { kind: def.id, tile: at('tile'), mark: at('mark'), stroke: at('stroke'), gap: at('gap'), zoom: 100, rotation: def.turn ?? 0, seed: 1, colors: [...def.colors], clear: false };
}

const clamp = (v: unknown, low: number, high: number, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : fallback);
const within = (v: unknown, range: Range | undefined, fallback: number): number => (range ? clamp(v, range[1], range[2], range[0]) : clamp(v, 0, 1000, fallback));
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/**
 * Settings that are safe to draw, from whatever was saved. Reads the older shape too, which had one colour (fg) and a
 * background that could be null.
 */
export function readOptions(raw: unknown): PatternOptions {
  const o = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const def = patternOf(typeof o.kind === 'string' ? o.kind : '');
  const base = defaultsFor(def.id);
  const saved = Array.isArray(o.colors) ? (o.colors as unknown[]) : 'fg' in o || 'bg' in o ? [o.bg, o.fg] : [];
  return {
    kind: def.id,
    tile: within(o.tile, def.uses.tile, base.tile),
    mark: within(o.mark, def.uses.mark, base.mark),
    stroke: within(o.stroke, def.uses.stroke, base.stroke),
    gap: within(o.gap, def.uses.gap, base.gap),
    zoom: clamp(o.zoom, 10, 400, 100),
    rotation: ((clamp(o.rotation, -3600, 3600, base.rotation) % 360) + 360) % 360,
    seed: Math.round(clamp(o.seed, 1, 999999, 1)),
    colors: base.colors.map((c, i) => (isHex(saved[i]) ? (saved[i] as string).toUpperCase() : c)),
    clear: o.clear === true || ('bg' in o && o.bg === null),
  };
}

/** What the tool remembers between visits. */
export interface PatternSettings {
  options: PatternOptions;
  width: number;
  height: number;
  /** Pixels per unit for an image tile. */
  scale: number;
  /** How the pattern goes on the canvas. */
  place: 'fill' | 'image' | 'frame' | 'component';
}

/** Settings from whatever was saved, older versions included. */
export function readSettings(raw: unknown): PatternSettings {
  const o = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const options = readOptions(o.options);
  // The older shape kept the colour of a background that was switched off beside the options.
  if (options.clear && isHex(o.lastBg)) options.colors[0] = o.lastBg.toUpperCase();
  const place = o.place === 'image' || o.place === 'frame' || o.place === 'component' ? o.place : 'fill';
  return { options, width: clamp(o.width, 8, 8000, 800), height: clamp(o.height, 8, 8000, 600), scale: o.scale === 1 || o.scale === 4 ? o.scale : 2, place };
}

/** One repeat of a pattern, before it is turned. */
export function cellOf(options: PatternOptions): Cell {
  const def = patternOf(options.kind);
  const m: Measures = { tile: options.tile, mark: options.mark, stroke: options.stroke, gap: options.gap, rand: createRandom(options.seed) };
  return zoomed({ ...def.cell(m), loose: def.loose }, options.zoom / 100);
}

const needsGround = new Map<string, boolean>();

/** Whether the background can be left out. Some patterns also paint with it, over other shapes. */
export function canBeClear(options: PatternOptions): boolean {
  let needs = needsGround.get(options.kind);
  if (needs === undefined) {
    needs = cellOf(defaultsFor(options.kind)).marks.some((m) => m.fill === 0 || m.stroke === 0);
    needsGround.set(options.kind, needs);
  }
  return !needs;
}

const inksOf = (placed: ReadonlyArray<Placed>, options: PatternOptions): string => layers(placed).map((run) => mergedSvg(run, options.colors)).join('');

const groundOf = (options: PatternOptions): string | null => (options.clear && canBeClear(options) ? null : options.colors[0]);

function body(placed: ReadonlyArray<Placed>, options: PatternOptions, width: number, height: number): string {
  const ground = groundOf(options);
  return (ground === null ? '' : `<rect width="${f(width)}" height="${f(height)}" fill="${ground}"/>`) + inksOf(placed, options);
}

const open = (width: number, height: number): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${f(width)}" height="${f(height)}" viewBox="0 0 ${f(width)} ${f(height)}">`;

export interface TileSvg {
  svg: string;
  w: number;
  h: number;
  /** The angle the tile has. Only some angles repeat in an upright box. */
  angle: number;
  marks: number;
  /** The drawing without its background, and that background, for a frame that carries it as its own fill. */
  inks: string;
  ground: string | null;
  names: string[];
}

/** Layers called after the colour they are painted in, so a colour is easy to find again. */
const namesOf = (placed: ReadonlyArray<Placed>): string[] =>
  layers(placed).map(([m]) => {
    const role = m.fill === null ? m.stroke : m.fill;
    return role ? `Colour ${role}` : 'Background colour';
  });

/** One seamless tile. */
export function tileSvg(options: PatternOptions): TileSvg {
  const t = tileOf(cellOf(options), options.rotation);
  return { svg: `${open(t.w, t.h)}${body(t.placed, options, t.w, t.h)}</svg>`, w: t.w, h: t.h, angle: t.angle, marks: t.placed.length, inks: `${open(t.w, t.h)}${inksOf(t.placed, options)}</svg>`, ground: groundOf(options), names: namesOf(t.placed) };
}

export interface FillSvg {
  svg: string;
  inks: string;
  ground: string | null;
  names: string[];
  /** Layers in the picture. Copies of one mark share a layer. */
  layers: number;
  /** Shapes drawn. */
  count: number;
  /** Shapes the area needs. More than `count` when it was cut short. */
  total: number;
  capped: boolean;
}

const drawArea = (options: PatternOptions, width: number, height: number, cap: number): Cover => cover(cellOf(options), width, height, options.rotation, width / 2, height / 2, cap, MAX_POINTS);

/** An area filled with the pattern, turned about its middle. */
export function fillSvg(options: PatternOptions, width: number, height: number, cap = MAX_MARKS): FillSvg {
  const area = drawArea(options, width, height, cap);
  const names = namesOf(area.marks);
  return {
    svg: `${open(width, height)}${body(area.marks, options, width, height)}</svg>`,
    inks: `${open(width, height)}${inksOf(area.marks, options)}</svg>`,
    ground: groundOf(options),
    names,
    layers: names.length,
    count: area.marks.length,
    total: area.total,
    capped: area.capped,
  };
}

/** A small picture of a pattern in its own colours, scaled so that a few repeats show. */
export function thumbSvg(id: string, width: number, height: number, colors?: string[]): string {
  const base = defaultsFor(id);
  const cell = cellOf(base);
  // Small repeats stay near their real size and large ones shrink, but not so far that their shapes are lost.
  const zoom = Math.min(0.8, Math.max(0.34, 4.6 / Math.sqrt(Math.max(cell.w, cell.h)))) * 100;
  return fillSvg({ ...base, zoom, colors: colors ?? base.colors }, width, height, 4000).svg;
}

export const svgUri = (svg: string): string => `data:image/svg+xml,${svg.replace(/["%#<>{}|\\^`\n]/g, (c) => (c === '"' ? "'" : `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`))}`;

/** The pattern as a CSS background. */
export function cssBackground(options: PatternOptions): string {
  const tile = tileSvg({ ...options, clear: canBeClear(options) });
  const color = options.clear && canBeClear(options) ? '' : `background-color: ${options.colors[0]};\n`;
  return `${color}background-image: url("${svgUri(tile.svg)}");\nbackground-size: ${f(tile.w)}px ${f(tile.h)}px;`;
}

export const DEFAULT_PATTERN: PatternOptions = defaultsFor('dots');
