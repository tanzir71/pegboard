// Portfolio shots: where screens go on a picture of any size, and which pictures each site gets.
// Positions were measured on popular shots and are kept as fractions of the picture, so every size gets the same layout.

/** What a frame looks like from its shape alone. It decides which layouts suit it. */
export type ScreenKind = 'phone' | 'window' | 'page';

interface Size {
  width: number;
  height: number;
}

export function kindOf(frame: Size): ScreenKind {
  const shape = frame.height / frame.width;
  if (frame.width <= 600 && shape >= 1.5) return 'phone';
  return shape > PAGE_SHAPE ? 'page' : 'window';
}

/** From here on something wide is a page that scrolls. */
const PAGE_SHAPE = 1.2;

/** A phone screen this many times as tall as wide is a scrolling page. Only its first screen is shown. */
const PHONE_SHAPE = 2.1655;
/** The part of a long page that a browser window shows. */
const WINDOW_SHAPE = 0.66;

export type FrameStyle = 'none' | 'light' | 'dark';

/** The frame around a screen, as fractions of its width: the same rim on all sides, and a bar above windows and pages. */
export function chromeOf(kind: ScreenKind, style: FrameStyle): { rim: number; bar: number; radius: number } {
  if (kind === 'phone') return { rim: style === 'none' ? 0 : 0.026, bar: 0, radius: 0.13 };
  return { rim: 0, bar: style === 'none' ? 0 : 0.032, radius: 0.012 };
}

/** Height over width of a screen with its frame. `whole` keeps a long page at its full length. */
export function shapeOf(frame: Size, kind: ScreenKind, style: FrameStyle, whole = false): number {
  const { rim, bar } = chromeOf(kind, style);
  let shape = frame.height / frame.width;
  if (kind === 'phone') shape = Math.min(shape, PHONE_SHAPE);
  else if (!whole && shape > PAGE_SHAPE) shape = WINDOW_SHAPE;
  return shape * (1 - 2 * rim) + 2 * rim + bar;
}

/** One screen on a picture, in px of that picture. The last one is on top. */
export interface Placed {
  /** Place in the list of screens the layout was given. */
  screen: number;
  /** Centre. */
  cx: number;
  cy: number;
  width: number;
  height: number;
  /** Degrees clockwise. */
  turn: number;
}

// ---------------------------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------------------------

export type LayoutId =
  | 'one' | 'close' | 'pair' | 'crop' | 'row' | 'raised' | 'front' | 'steps' | 'four' | 'wall'
  | 'window' | 'air' | 'stack' | 'tilt' | 'corner' | 'overlap' | 'grid' | 'plane'
  | 'single' | 'long' | 'longs' | 'whole'
  | 'both';

export interface Layout {
  id: LayoutId;
  label: string;
  /** The kind of screens it takes. 'mix' takes a window first and a phone second. */
  kind: ScreenKind | 'mix';
  /** Screens it shows, and the fewest different ones it needs to be worth making. */
  screens: number;
  least: number;
}

export const LAYOUTS: ReadonlyArray<Layout> = [
  { id: 'row', label: 'Three in a row', kind: 'phone', screens: 3, least: 3 },
  { id: 'raised', label: 'Middle one raised', kind: 'phone', screens: 3, least: 3 },
  { id: 'front', label: 'One in front', kind: 'phone', screens: 3, least: 3 },
  { id: 'pair', label: 'Two, offset', kind: 'phone', screens: 2, least: 2 },
  { id: 'steps', label: 'Three in steps', kind: 'phone', screens: 3, least: 3 },
  { id: 'crop', label: 'Two, close up', kind: 'phone', screens: 2, least: 2 },
  { id: 'wall', label: 'Tilted wall', kind: 'phone', screens: 12, least: 3 },
  { id: 'four', label: 'Four in a row', kind: 'phone', screens: 4, least: 4 },
  { id: 'one', label: 'One', kind: 'phone', screens: 1, least: 1 },
  { id: 'close', label: 'One, close up', kind: 'phone', screens: 1, least: 1 },
  { id: 'window', label: 'Window', kind: 'window', screens: 1, least: 1 },
  { id: 'both', label: 'Window and phone', kind: 'mix', screens: 2, least: 2 },
  { id: 'stack', label: 'Stacked', kind: 'window', screens: 3, least: 1 },
  { id: 'tilt', label: 'Tilted', kind: 'window', screens: 1, least: 1 },
  { id: 'corner', label: 'Corner, close up', kind: 'window', screens: 1, least: 1 },
  { id: 'overlap', label: 'Two, overlapping', kind: 'window', screens: 2, least: 2 },
  { id: 'air', label: 'Window with room', kind: 'window', screens: 1, least: 1 },
  { id: 'plane', label: 'Tilted wall', kind: 'window', screens: 9, least: 2 },
  { id: 'grid', label: 'Four', kind: 'window', screens: 4, least: 4 },
  { id: 'single', label: 'One page', kind: 'page', screens: 1, least: 1 },
  { id: 'long', label: 'Two pages', kind: 'page', screens: 2, least: 2 },
  { id: 'longs', label: 'Three pages', kind: 'page', screens: 3, least: 3 },
  { id: 'whole', label: 'Whole page', kind: 'page', screens: 1, least: 1 },
];

export const layoutOf = (id: string): Layout | undefined => LAYOUTS.find((l) => l.id === id);

/** Shrinks or grows a group of screens until it fits the picture with margins, given as fractions of its sides, and centres it. */
function contain(items: Placed[], canvas: Size, marginX: number, marginY: number): Placed[] {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const p of items) {
    left = Math.min(left, p.cx - p.width / 2);
    right = Math.max(right, p.cx + p.width / 2);
    top = Math.min(top, p.cy - p.height / 2);
    bottom = Math.max(bottom, p.cy + p.height / 2);
  }
  const k = Math.min((canvas.width * (1 - 2 * marginX)) / (right - left), (canvas.height * (1 - 2 * marginY)) / (bottom - top));
  return items.map((p) => ({
    ...p,
    cx: canvas.width / 2 + (p.cx - (left + right) / 2) * k,
    cy: canvas.height / 2 + (p.cy - (top + bottom) / 2) * k,
    width: p.width * k,
    height: p.height * k,
  }));
}

/** Screens that run off the bottom edge, given by left edge, top edge and width. When one ends early, all of them are shown whole. */
function runOff(items: ReadonlyArray<{ screen: number; left: number; top: number; width: number }>, shapes: ReadonlyArray<number>, canvas: Size): Placed[] {
  const placed = items.map(({ screen, left, top, width }): Placed => {
    const height = width * shapes[screen];
    return { screen, cx: (left + width / 2) * canvas.width, cy: top * canvas.height + (height * canvas.width) / 2, width: width * canvas.width, height: height * canvas.width, turn: 0 };
  });
  return placed.some((p) => p.cy + p.height / 2 < canvas.height * 0.99) ? contain(placed, canvas, 0.06, 0.08) : placed;
}

const divisor = (a: number, b: number): number => (b === 0 ? a : divisor(b, a % b));

/** How many screens further each column of a wall starts, so that all of them turn up in every part of it. */
export function wallStep(count: number): number {
  for (let step = 2; step < count; step++) if (divisor(count, step) === 1) return step;
  return 1;
}

/** Columns of screens turned together until they run off every side. */
function wall(shapes: ReadonlyArray<number>, canvas: Size, column: number, gap: number, turn: number): Placed[] {
  const base = Math.min(canvas.width, (canvas.height * 4) / 3);
  const width = base * column;
  const space = base * gap;
  const reach = Math.hypot(canvas.width, canvas.height) / 2;
  const angle = (turn * Math.PI) / 180;
  const columns = Math.ceil((reach + width / 2) / (width + space));
  const step = wallStep(shapes.length);
  const out: Placed[] = [];
  for (let c = -columns; c <= columns; c++) {
    const x = c * (width + space);
    // Neighbouring columns start half a screen apart, so no line runs straight across.
    const start = Math.abs(c) % 2 === 1 ? 0.5 : 0;
    const tall = Math.max(...shapes) * width + space;
    const rows = Math.ceil(reach / tall) + 1;
    for (let r = -rows; r <= rows; r++) {
      const y = (r + start) * tall;
      const cx = canvas.width / 2 + x * Math.cos(angle) - y * Math.sin(angle);
      const cy = canvas.height / 2 + x * Math.sin(angle) + y * Math.cos(angle);
      const screen = (((c * step + r) % shapes.length) + shapes.length) % shapes.length;
      const height = width * shapes[screen];
      const half = Math.hypot(width, height) / 2;
      if (cx + half < 0 || cx - half > canvas.width || cy + half < 0 || cy - half > canvas.height) continue;
      out.push({ screen, cx, cy, width, height, turn });
    }
  }
  return out;
}

/** Screens beside each other on one line, 1 wide each, with `lift` raising some of them. */
function row(shapes: ReadonlyArray<number>, gap: number, lift: (i: number) => number = () => 0): Placed[] {
  return shapes.map((shape, i) => ({ screen: i, cx: i * (1 + gap), cy: -lift(i), width: 1, height: shape, turn: 0 }));
}

/**
 * Where the screens go. `shapes` holds height over width of each screen the layout asked for.
 * 'whole' makes its picture as tall as the page needs, see wholeHeight.
 */
export function placeScreens(id: LayoutId, shapes: ReadonlyArray<number>, canvas: Size): Placed[] {
  const at = (i: number) => i % shapes.length;
  const s = (i: number) => shapes[at(i)];
  switch (id) {
    case 'one':
      return contain(row([s(0)], 0), canvas, 0.1, 0.07);
    case 'close':
      return runOff([{ screen: 0, left: 0.27, top: 0.13, width: 0.46 }], shapes, canvas);
    case 'pair':
      return contain(row([s(0), s(1)], 0.143, (i) => (i === 0 ? 0.21 : 0)), canvas, 0.08, 0.06);
    case 'crop':
      return runOff([{ screen: 0, left: 0.06, top: 0.1, width: 0.41 }, { screen: at(1), left: 0.53, top: 0.24, width: 0.41 }], shapes, canvas);
    case 'row':
      return contain(row([s(0), s(1), s(2)], 0.11), canvas, 0.0575, 0.08);
    case 'raised':
      return contain(row([s(0), s(1), s(2)], 0.12, (i) => (i === 1 ? 0.17 : 0)), canvas, 0.07, 0.07);
    case 'front': {
      const side = (screen: number, cx: number): Placed => ({ screen, cx, cy: 0.08, width: 0.86, height: 0.86 * s(screen), turn: 0 });
      return contain([side(at(1), -0.74), side(at(2), 0.74), { screen: 0, cx: 0, cy: 0, width: 1, height: s(0), turn: 0 }], canvas, 0.08, 0.07);
    }
    case 'steps':
      return runOff([0, 1, 2].map((i) => ({ screen: at(i), left: 0.0025 + i * 0.345, top: 0.07 + i * 0.05, width: 0.305 })), shapes, canvas);
    case 'four':
      return contain(row([s(0), s(1), s(2), s(3)], 0.15), canvas, 0.055, 0.1);
    case 'wall':
      return wall(shapes, canvas, 0.26, 0.03, -12);
    case 'window':
      return contain(row([s(0)], 0), canvas, 0.05, 0.065);
    case 'air':
      return contain(row([s(0)], 0), canvas, 0.12, 0.13);
    case 'stack': {
      // Two more behind the first, each a little narrower and higher, so their tops show.
      const back = (screen: number, width: number, up: number): Placed => ({ screen, cx: 0, cy: -up, width, height: s(0) * width, turn: 0 });
      return contain([back(at(2), 0.84, 0.105 + s(0) * 0.08), back(at(1), 0.92, 0.0525 + s(0) * 0.04), { screen: 0, cx: 0, cy: 0, width: 1, height: s(0), turn: 0 }], canvas, 0.09, 0.08);
    }
    case 'tilt':
      return contain(row([s(0)], 0), canvas, -0.01, -0.1).map((p) => ({ ...p, turn: -4 }));
    case 'corner':
      return [{ screen: 0, cx: (0.1 + 0.7) * canvas.width, cy: 0.14 * canvas.height + 0.7 * s(0) * canvas.width, width: 1.4 * canvas.width, height: 1.4 * s(0) * canvas.width, turn: 0 }];
    case 'overlap':
      return contain([{ screen: 0, cx: 0, cy: 0, width: 1, height: s(0), turn: 0 }, { screen: at(1), cx: 0.36, cy: s(0) * 0.42, width: 1, height: s(1), turn: 0 }], canvas, 0.05, 0.07);
    case 'grid': {
      const tall = Math.max(s(0), s(1));
      const items = [0, 1, 2, 3].map((i): Placed => ({ screen: at(i), cx: (i % 2) * 1.045, cy: Math.floor(i / 2) * (tall + 0.045) + s(i) / 2, width: 1, height: s(i), turn: 0 }));
      return contain(items, canvas, 0.05, 0.07);
    }
    case 'plane':
      return wall(shapes, canvas, 0.54, 0.03, -12);
    case 'single':
      return runOff([{ screen: 0, left: 0.215, top: 0.1, width: 0.57 }], shapes, canvas);
    case 'long':
      return runOff([{ screen: 0, left: 0.05, top: 0.1, width: 0.435 }, { screen: at(1), left: 0.515, top: 0.22, width: 0.435 }], shapes, canvas);
    case 'longs':
      return runOff([0, 1, 2].map((i) => ({ screen: at(i), left: 0.035 + i * 0.32, top: i === 1 ? 0.07 : 0.16, width: 0.29 })), shapes, canvas);
    case 'whole': {
      const width = WHOLE.width * canvas.width;
      const height = width * s(0);
      return [{ screen: 0, cx: canvas.width / 2, cy: WHOLE.margin * canvas.width + height / 2, width, height, turn: 0 }];
    }
    case 'both': {
      const phone = 0.25;
      const window: Placed = { screen: 0, cx: 0, cy: 0, width: 1, height: s(0), turn: 0 };
      return contain([window, { screen: at(1), cx: 0.5, cy: s(0) / 2 - (phone * s(1)) / 2 + 0.05, width: phone, height: phone * s(1), turn: 0 }], canvas, 0.06, 0.08);
    }
  }
}

/** A whole page: this wide, with this much room above and below, as fractions of the picture's width. */
const WHOLE = { width: 0.8, margin: 0.08 };

export const wholeHeight = (width: number, shape: number): number => Math.round(width * (WHOLE.width * shape + 2 * WHOLE.margin));

// ---------------------------------------------------------------------------------------------
// Sites
// ---------------------------------------------------------------------------------------------

export type SiteId = 'dribbble' | 'behance' | 'producthunt' | 'wide' | 'portrait';

export interface Site {
  id: SiteId;
  label: string;
  /** Where its pictures are seen. */
  hint: string;
  width: number;
  height: number;
  /** A picture of its own size that stands for the whole set. */
  cover?: Size;
  /** Pictures may be as tall as the page, cut in pieces of at most this many pixels. */
  tall?: number;
  /** Largest file in bytes. 0 when the site publishes none. */
  bytes: number;
}

export const SITES: ReadonlyArray<Site> = [
  { id: 'dribbble', label: 'Dribbble', hint: '3200 \u00d7 2400, up to 10 MB', width: 3200, height: 2400, bytes: 10000000 },
  { id: 'behance', label: 'Behance', hint: 'A 1616 \u00d7 1264 cover and pictures 2800 wide, up to 10 MB', width: 2800, height: 2100, cover: { width: 1616, height: 1264 }, tall: 32000000, bytes: 10000000 },
  { id: 'producthunt', label: 'Product Hunt', hint: '2540 \u00d7 1520 for the gallery', width: 2540, height: 1520, bytes: 0 },
  { id: 'wide', label: '16:9', hint: '2400 \u00d7 1350 for X, slides and video covers, up to 5 MB', width: 2400, height: 1350, bytes: 5000000 },
  { id: 'portrait', label: '4:5', hint: '2160 \u00d7 2700 for LinkedIn and Instagram, up to 8 MB', width: 2160, height: 2700, bytes: 8000000 },
];

export const siteOf = (id: string): Site => SITES.find((s) => s.id === id) || SITES[0];

// ---------------------------------------------------------------------------------------------
// Which pictures to make
// ---------------------------------------------------------------------------------------------

export interface ScreenInfo extends Size {
  id: string;
  name: string;
}

/** The layouts that these screens can fill and these sites can show, those for the most common kind first. */
function fitting(screens: ReadonlyArray<Size>, sites?: ReadonlyArray<SiteId>): Layout[] {
  const count = { phone: 0, window: 0, page: 0 };
  for (const screen of screens) count[kindOf(screen)]++;
  // A long page also works as a window that shows its first part.
  const windows = count.window + count.page;
  const enough = (layout: Layout) => {
    // Only a site that takes tall pictures can show a whole page.
    if (layout.id === 'whole' && sites && !sites.some((id) => siteOf(id).tall)) return false;
    if (layout.kind === 'mix') return windows > 0 && count.phone > 0;
    if (layout.kind === 'window') return windows >= layout.least;
    return count[layout.kind] >= layout.least;
  };
  const weight = (layout: Layout) => (layout.kind === 'mix' ? Math.max(windows, count.phone) + 0.5 : layout.kind === 'window' ? count.window + count.page * 0.5 : count[layout.kind]);
  const usable = LAYOUTS.filter(enough);
  return usable.map((layout, i) => ({ layout, i })).sort((a, b) => weight(b.layout) - weight(a.layout) || a.i - b.i).map(({ layout }) => layout);
}

/** What is ticked before anyone ticks something: a few layouts that differ, and no more than the screens can fill. */
export function suggested(screens: ReadonlyArray<Size>, sites?: ReadonlyArray<SiteId>): LayoutId[] {
  const fit = fitting(screens, sites);
  const wanted: LayoutId[] = ['row', 'front', 'crop', 'window', 'both', 'long', 'single', 'corner', 'pair', 'one', 'close'];
  const picked = wanted.filter((id) => fit.some((l) => l.id === id));
  return picked.slice(0, Math.max(1, Math.min(4, screens.length)));
}

/** The layouts to offer: the suggested ones, then every other that these screens can fill. */
export function layoutsFor(screens: ReadonlyArray<Size>, sites?: ReadonlyArray<SiteId>): Layout[] {
  const first = suggested(screens, sites);
  const fit = fitting(screens, sites);
  return first.map((id) => fit.find((l) => l.id === id) as Layout).concat(fit.filter((l) => first.indexOf(l.id) === -1));
}

export interface Shot<S extends ScreenInfo = ScreenInfo> {
  site: Site;
  layout: Layout;
  /** The screens the layout shows, in its order. */
  screens: S[];
  width: number;
  height: number;
  items: Placed[];
  /** Path without extension, and without the number a piece of a long page gets. */
  path: string;
  cover: boolean;
}

/** The kind a screen is drawn as in a layout: a long page in a window layout is a window. */
export const drawnAs = (layout: Layout, screen: Size): ScreenKind => (layout.kind === 'page' ? 'page' : kindOf(screen) === 'phone' ? 'phone' : 'window');

/** The screens for one layout, starting `from` screens into those of its kind. */
export function pickScreens<S extends ScreenInfo>(layout: Layout, screens: ReadonlyArray<S>, from: number): S[] {
  const phones = screens.filter((s) => kindOf(s) === 'phone');
  const pages = screens.filter((s) => kindOf(s) === 'page');
  const windows = screens.filter((s) => kindOf(s) === 'window').concat(pages);
  const take = (list: ReadonlyArray<S>, count: number): S[] => {
    if (list.length === 0) return [];
    return Array.from({ length: Math.min(count, Math.max(list.length, layout.least)) }, (_, i) => list[(from + i) % list.length]);
  };
  if (layout.kind === 'mix') return windows.length > 0 && phones.length > 0 ? [windows[from % windows.length], phones[from % phones.length]] : [];
  return take(layout.kind === 'phone' ? phones : layout.kind === 'page' ? pages : windows, layout.screens);
}

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'shot';

export interface ShotPlanOptions {
  sites: ReadonlyArray<SiteId>;
  /** Layouts to make, in the order the pictures are numbered. */
  layouts: ReadonlyArray<LayoutId>;
  /** Where each layout starts in the screens, when a person asked for others. */
  from: Partial<Record<LayoutId, number>>;
  frame: FrameStyle;
}

/** One picture: a layout filled with screens at the size of a site. null when the screens cannot fill it. */
export function planShot<S extends ScreenInfo>(site: Site, id: LayoutId, screens: ReadonlyArray<S>, options: Pick<ShotPlanOptions, 'from' | 'frame'>, cover = false): Shot<S> | null {
  const layout = layoutOf(id);
  if (!layout) return null;
  const used = pickScreens(layout, screens, options.from[id] || 0);
  if (used.length === 0) return null;
  const whole = id === 'whole';
  const shapes = used.map((s) => shapeOf(s, drawnAs(layout, s), options.frame, layout.kind === 'page'));
  const size = cover && site.cover ? site.cover : site;
  const height = whole ? wholeHeight(size.width, shapes[0]) : size.height;
  return { site, layout, screens: used, width: size.width, height, items: placeScreens(id, shapes, { width: size.width, height }), path: '', cover };
}

/** Every picture of a set, with its file name. Sites get a folder each when there is more than one. */
export function planShots<S extends ScreenInfo>(screens: ReadonlyArray<S>, options: ShotPlanOptions): Shot<S>[] {
  const out: Shot<S>[] = [];
  const usable = layoutsFor(screens).map((l) => l.id);
  for (const id of options.sites) {
    const site = siteOf(id);
    // Only a site that takes tall pictures can show a whole page.
    const layouts = options.layouts.filter((l) => usable.indexOf(l) !== -1 && (l !== 'whole' || site.tall));
    const folder = options.sites.length > 1 ? `${site.id === 'wide' ? '16x9' : site.id === 'portrait' ? '4x5' : site.id}/` : '';
    const coverOf = layouts.find((l) => l !== 'whole');
    const cover = site.cover && coverOf ? planShot(site, coverOf, screens, options, true) : null;
    if (cover) out.push({ ...cover, path: `${folder}00-cover` });
    const shots = layouts.map((layout) => planShot(site, layout, screens, options)).filter((shot): shot is Shot<S> => shot !== null);
    shots.forEach((shot, i) => out.push({ ...shot, path: `${folder}${String(i + 1).padStart(2, '0')}-${slug(shot.screens[0].name)}` }));
  }
  return out;
}

/** How wide a screen is drawn at most over a set of pictures, so each is exported once and stays sharp. */
export function widestUse(shots: ReadonlyArray<Shot>, id: string, frame: FrameStyle): number {
  let width = 0;
  for (const shot of shots) {
    for (const item of shot.items) {
      const screen = shot.screens[item.screen];
      if (screen.id === id) width = Math.max(width, item.width * (1 - 2 * chromeOf(drawnAs(shot.layout, screen), frame).rim));
    }
  }
  return width;
}

// ---------------------------------------------------------------------------------------------
// Long pages
// ---------------------------------------------------------------------------------------------

/**
 * Where to cut a picture that is taller than `most`. `busy` says how much happens in each row of the picture, at any
 * resolution. Each cut moves up to a quarter of a piece to reach the calmest row, so no cut runs through text or a photo.
 */
export function cutRows(height: number, most: number, busy: ReadonlyArray<number>): number[] {
  const cuts: number[] = [];
  let from = 0;
  while (height - from > most) {
    const pieces = Math.ceil((height - from) / most);
    const goal = from + (height - from) / pieces;
    const low = Math.max(from + most * 0.4, goal - most * 0.25);
    const high = Math.min(from + most, goal + most * 0.25);
    let best = Math.round(Math.min(goal, high));
    let score = Infinity;
    for (let i = 0; i < busy.length; i++) {
      const y = Math.round(((i + 0.5) / busy.length) * height);
      if (y < low || y > high) continue;
      // Of equally calm rows, the one nearest to an even cut wins.
      const s = busy[i] + (Math.abs(y - goal) / most) * 0.5;
      if (s < score) {
        score = s;
        best = y;
      }
    }
    // The rest must still fit in the pieces that are left.
    best = Math.max(best, Math.ceil(height - (pieces - 1) * most));
    cuts.push(best);
    from = best;
  }
  return cuts;
}

/** How much changes along each row: 0 for one flat colour. RGBA pixels in, one number a row out. */
export function rowActivity(pixels: Uint8ClampedArray, width: number, height: number): number[] {
  const out: number[] = [];
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 1; x < width; x++) {
      const i = (y * width + x) * 4;
      sum += Math.abs(pixels[i] - pixels[i - 4]) + Math.abs(pixels[i + 1] - pixels[i - 3]) + Math.abs(pixels[i + 2] - pixels[i - 2]);
    }
    out.push(sum / Math.max(1, width - 1));
  }
  return out;
}
