// The outlines of PowerPoint's shapes as paths. Everything Figma has a shape of its own for (rectangles, rounded
// rectangles, ellipses) stays one, so it can be edited as such.
import { all, child, numberOf, type Xml } from './xml';

/** What a line ends in. 'open' is an arrow drawn with two strokes. */
export type LineEnd = 'none' | 'arrow' | 'open' | 'dot' | 'diamond';

export type Shape =
  /** Corner radii: top left, top right, bottom right, bottom left. */
  | { kind: 'box'; radius: [number, number, number, number] }
  | { kind: 'ellipse' }
  /**
   * Pieces between points, in px of the item. They are straight, or curves when `curves` has the two handles of each
   * piece, x and y of the first and then of the second.
   */
  | { kind: 'line'; points: Array<[number, number]>; curves?: Array<[number, number, number, number]>; start: LineEnd; end: LineEnd }
  /** SVG path data with absolute M, L, C, Q and Z, in px of the item. */
  | { kind: 'path'; d: string };

export type Line = Extract<Shape, { kind: 'line' }>;

export const scaleLine = (line: Line, sx: number, sy: number): Line => ({
  ...line,
  points: line.points.map(([x, y]): [number, number] => [x * sx, y * sy]),
  ...(line.curves ? { curves: line.curves.map(([ax, ay, bx, by]): [number, number, number, number] => [ax * sx, ay * sy, bx * sx, by * sy]) } : {}),
});

export const BOX: Shape = { kind: 'box', radius: [0, 0, 0, 0] };

const round = (n: number): number => Math.round(n * 1000) / 1000;
type Point = [number, number];

const polygon = (points: ReadonlyArray<Point>): Shape => ({ kind: 'path', d: `M ${points.map(([x, y]) => `${round(x)} ${round(y)}`).join(' L ')} Z` });

const joined = (points: Point[], curves?: Line['curves']): Line => ({ kind: 'line', points, ...(curves ? { curves } : {}), start: 'none', end: 'none' });

/** An arc of an ellipse as curves. Angles in radians, clockwise from the right, as in the file. */
export function arcCurves(cx: number, cy: number, rx: number, ry: number, from: number, sweep: number): string {
  const steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
  const each = sweep / steps;
  const k = (4 / 3) * Math.tan(each / 4);
  let out = '';
  for (let i = 0; i < steps; i++) {
    const a = from + i * each;
    const b = a + each;
    const p = [cx + rx * (Math.cos(a) - k * Math.sin(a)), cy + ry * (Math.sin(a) + k * Math.cos(a)), cx + rx * (Math.cos(b) + k * Math.sin(b)), cy + ry * (Math.sin(b) - k * Math.cos(b)), cx + rx * Math.cos(b), cy + ry * Math.sin(b)];
    out += ` C ${p.map(round).join(' ')}`;
  }
  return out;
}

const radians = (sixtyThousandths: number): number => (sixtyThousandths / 60000) * (Math.PI / 180);

/** A drawn shape: its own path, scaled from the path's own units. null when it uses formulas. */
function custom(geometry: Xml, width: number, height: number): Shape | null {
  let out = '';
  for (const path of all(child(geometry, 'pathLst'), 'path')) {
    const sx = numberOf(path, 'w') > 0 ? width / numberOf(path, 'w') : 1 / 9525;
    const sy = numberOf(path, 'h') > 0 ? height / numberOf(path, 'h') : 1 / 9525;
    const names: Record<string, number> = { l: 0, t: 0, r: width / sx, b: height / sy, w: width / sx, h: height / sy, hc: width / sx / 2, vc: height / sy / 2, wd2: width / sx / 2, hd2: height / sy / 2 };
    const value = (text: string | undefined): number => (text !== undefined && text in names ? names[text] : Number(text));
    let at: Point = [0, 0];
    for (const step of path.children) {
      const points = all(step, 'pt').map((pt): Point => [value(pt.attrs.x) * sx, value(pt.attrs.y) * sy]);
      if (points.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return null;
      const flat = points.map(([x, y]) => `${round(x)} ${round(y)}`).join(' ');
      if (step.name === 'moveTo') out += ` M ${flat}`;
      else if (step.name === 'lnTo') out += ` L ${flat}`;
      else if (step.name === 'cubicBezTo') out += ` C ${flat}`;
      else if (step.name === 'quadBezTo') out += ` Q ${flat}`;
      else if (step.name === 'close') out += ' Z';
      else if (step.name === 'arcTo') {
        const rx = value(step.attrs.wR) * sx;
        const ry = value(step.attrs.hR) * sy;
        const from = radians(Number(step.attrs.stAng));
        const sweep = radians(Number(step.attrs.swAng));
        if (![rx, ry, from, sweep].every(Number.isFinite)) return null;
        const cx = at[0] - rx * Math.cos(from);
        const cy = at[1] - ry * Math.sin(from);
        out += arcCurves(cx, cy, rx, ry, from, sweep);
        points.push([cx + rx * Math.cos(from + sweep), cy + ry * Math.sin(from + sweep)]);
      }
      if (points.length > 0) at = points[points.length - 1];
    }
  }
  return out ? { kind: 'path', d: out.trim() } : null;
}

type Maker = (w: number, h: number, adjust: (name: string, fallback: number) => number) => Shape;

const box = (tl: number, tr = tl, br = tl, bl = tl): Shape => ({ kind: 'box', radius: [tl, tr, br, bl] });
const least = Math.min;

/** A block arrow to the right. `turn` maps its points for the other directions. */
function arrow(w: number, h: number, thick: number, tip: number, map: (x: number, y: number) => Point): Shape {
  const half = (h * thick) / 2;
  const mid = h / 2;
  const at = Math.max(0, w - tip * least(w, h));
  const points: Point[] = [[0, mid - half], [at, mid - half], [at, 0], [w, mid], [at, h], [at, mid + half], [0, mid + half]];
  return polygon(points.map(([x, y]) => map(x, y)));
}

/** The tips touch all four sides, also with five or six of them. */
function star(w: number, h: number, tips: number, inner: number): Shape {
  const points: Point[] = [];
  for (let i = 0; i < tips * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / tips;
    const r = i % 2 === 0 ? 0.5 : inner;
    points.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const reach = (side: 0 | 1): [number, number] => [Math.min(...points.map((p) => p[side])), Math.max(...points.map((p) => p[side]))];
  const [[left, right], [top, bottom]] = [reach(0), reach(1)];
  return polygon(points.map(([x, y]): Point => [((x - left) / (right - left)) * w, ((y - top) / (bottom - top)) * h]));
}

const corner = (w: number, h: number, share: number): number => least(w, h) * least(0.5, share);

/** A speech balloon. The tail leaves from the side its tip is furthest out on. */
function balloon(w: number, h: number, dx: number, dy: number, radius: number): Shape {
  const tip = `L ${round(w / 2 + w * dx)} ${round(h / 2 + h * dy)}`;
  const upright = Math.abs(dy) >= Math.abs(dx);
  const [near, far] = (upright ? dx : dy) > 0 ? [7 / 12, 10 / 12] : [2 / 12, 5 / 12];
  const side = upright ? (dy > 0 ? 2 : 0) : dx > 0 ? 1 : 3;
  const r = radius;
  const tails = [`L ${round(w * near)} 0 ${tip} L ${round(w * far)} 0`, `L ${round(w)} ${round(h * near)} ${tip} L ${round(w)} ${round(h * far)}`, `L ${round(w * far)} ${round(h)} ${tip} L ${round(w * near)} ${round(h)}`, `L 0 ${round(h * far)} ${tip} L 0 ${round(h * near)}`];
  const ends = [`L ${round(w - r)} 0`, `L ${round(w)} ${round(h - r)}`, `L ${round(r)} ${round(h)}`, `L 0 ${round(r)}`];
  const middles: Point[] = [[w - r, r], [w - r, h - r], [r, h - r], [r, r]];
  let d = `M ${round(r)} 0`;
  for (let i = 0; i < 4; i++) {
    if (i === side) d += ` ${tails[i]}`;
    d += ` ${ends[i]}`;
    if (r > 0) d += arcCurves(middles[i][0], middles[i][1], r, r, (i - 1) * (Math.PI / 2), Math.PI / 2);
  }
  return { kind: 'path', d: `${d} Z` };
}

const MAKERS: Record<string, Maker | undefined> = {
  rect: () => BOX,
  roundRect: (w, h, a) => box(corner(w, h, a('adj', 16667))),
  round1Rect: (w, h, a) => box(0, corner(w, h, a('adj', 16667)), 0, 0),
  round2SameRect: (w, h, a) => box(corner(w, h, a('adj1', 16667)), corner(w, h, a('adj1', 16667)), corner(w, h, a('adj2', 0)), corner(w, h, a('adj2', 0))),
  round2DiagRect: (w, h, a) => box(corner(w, h, a('adj1', 16667)), corner(w, h, a('adj2', 0)), corner(w, h, a('adj1', 16667)), corner(w, h, a('adj2', 0))),
  ellipse: () => ({ kind: 'ellipse' }),
  triangle: (w, h, a) => polygon([[w * a('adj', 50000), 0], [w, h], [0, h]]),
  rtTriangle: (w, h) => polygon([[0, 0], [w, h], [0, h]]),
  diamond: (w, h) => polygon([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]),
  parallelogram: (w, h, a) => {
    const d = least(w, h) * a('adj', 25000);
    return polygon([[d, 0], [w, 0], [w - d, h], [0, h]]);
  },
  trapezoid: (w, h, a) => {
    const d = least(w, h) * a('adj', 25000);
    return polygon([[d, 0], [w - d, 0], [w, h], [0, h]]);
  },
  pentagon: (w, h) => polygon([[w / 2, 0], [w, h * 0.382], [w * 0.809, h], [w * 0.191, h], [0, h * 0.382]]),
  hexagon: (w, h, a) => {
    const d = least(w, h) * a('adj', 25000);
    return polygon([[d, 0], [w - d, 0], [w, h / 2], [w - d, h], [d, h], [0, h / 2]]);
  },
  octagon: (w, h, a) => {
    const d = least(w, h) * a('adj', 29289);
    return polygon([[d, 0], [w - d, 0], [w, d], [w, h - d], [w - d, h], [d, h], [0, h - d], [0, d]]);
  },
  homePlate: (w, h, a) => {
    const d = w - least(w, h) * a('adj', 50000);
    return polygon([[0, 0], [d, 0], [w, h / 2], [d, h], [0, h]]);
  },
  chevron: (w, h, a) => {
    const d = least(w, h) * a('adj', 50000);
    return polygon([[0, 0], [w - d, 0], [w, h / 2], [w - d, h], [0, h], [d, h / 2]]);
  },
  plus: (w, h, a) => {
    const d = least(w, h) * a('adj', 25000);
    return polygon([[d, 0], [w - d, 0], [w - d, d], [w, d], [w, h - d], [w - d, h - d], [w - d, h], [d, h], [d, h - d], [0, h - d], [0, d], [d, d]]);
  },
  rightArrow: (w, h, a) => arrow(w, h, a('adj1', 50000), a('adj2', 50000), (x, y) => [x, y]),
  leftArrow: (w, h, a) => arrow(w, h, a('adj1', 50000), a('adj2', 50000), (x, y) => [w - x, y]),
  downArrow: (w, h, a) => arrow(h, w, a('adj1', 50000), a('adj2', 50000), (x, y) => [y, x]),
  upArrow: (w, h, a) => arrow(h, w, a('adj1', 50000), a('adj2', 50000), (x, y) => [y, h - x]),
  star4: (w, h, a) => star(w, h, 4, a('adj', 12500)),
  star5: (w, h) => star(w, h, 5, 0.191),
  star6: (w, h) => star(w, h, 6, 0.289),
  star8: (w, h, a) => star(w, h, 8, a('adj', 37500)),
  donut: (w, h, a) => {
    const d = least(w, h) * a('adj', 25000);
    const ring = (rx: number, ry: number, sweep: number) => `M ${round(w / 2 + rx)} ${round(h / 2)}${arcCurves(w / 2, h / 2, rx, ry, 0, sweep)} Z`;
    return { kind: 'path', d: `${ring(w / 2, h / 2, Math.PI * 2)} ${ring(Math.max(0.01, w / 2 - d), Math.max(0.01, h / 2 - d), -Math.PI * 2)}` };
  },
  wedgeRectCallout: (w, h, a) => balloon(w, h, a('adj1', -20833), a('adj2', 62500), 0),
  wedgeRoundRectCallout: (w, h, a) => balloon(w, h, a('adj1', -20833), a('adj2', 62500), corner(w, h, a('adj3', 16667))),
  bentConnector2: (w, h) => joined([[0, 0], [w, 0], [w, h]]),
  bentConnector3: (w, h, a) => {
    const x = w * a('adj1', 50000);
    return joined([[0, 0], [x, 0], [x, h], [w, h]]);
  },
  bentConnector4: (w, h, a) => {
    const x = w * a('adj1', 50000);
    const y = h * a('adj2', 50000);
    return joined([[0, 0], [x, 0], [x, y], [w, y], [w, h]]);
  },
  bentConnector5: (w, h, a) => {
    const x = w * a('adj1', 50000);
    const y = h * a('adj2', 50000);
    const back = w * a('adj3', 50000);
    return joined([[0, 0], [x, 0], [x, y], [back, y], [back, h], [w, h]]);
  },
  curvedConnector2: (w, h) => joined([[0, 0], [w, h]], [[w / 2, 0, w, h / 2]]),
  curvedConnector3: (w, h, a) => {
    const x = w * a('adj1', 50000);
    return joined([[0, 0], [x, h / 2], [w, h]], [[x / 2, 0, x, h / 4], [x, (h * 3) / 4, (x + w) / 2, h]]);
  },
  curvedConnector4: (w, h, a) => {
    const x = w * a('adj1', 50000);
    const y = h * a('adj2', 50000);
    const far = (w + x) / 2;
    return joined([[0, 0], [x, y / 2], [far, y], [w, h]], [[x / 2, 0, x, y / 4], [x, (y * 3) / 4, (x + far) / 2, y], [(far + w) / 2, y, w, (h + y) / 2]]);
  },
  curvedConnector5: (w, h, a) => {
    const x = w * a('adj1', 50000);
    const y = h * a('adj2', 50000);
    const back = w * a('adj3', 50000);
    const mid = (x + back) / 2;
    const low = (h + y) / 2;
    return joined(
      [[0, 0], [x, y / 2], [mid, y], [back, low], [w, h]],
      [[x / 2, 0, x, y / 4], [x, (y * 3) / 4, (x + mid) / 2, y], [(back + mid) / 2, y, back, (low + y) / 2], [back, (low + h) / 2, (back + w) / 2, h]],
    );
  },
};
MAKERS.line = (w, h) => ({ kind: 'line', points: [[0, 0], [w, h]], start: 'none', end: 'none' });
MAKERS.lineInv = (w, h) => ({ kind: 'line', points: [[0, h], [w, 0]], start: 'none', end: 'none' });
MAKERS.straightConnector1 = MAKERS.line;
MAKERS.flowChartProcess = MAKERS.rect;
MAKERS.flowChartAlternateProcess = MAKERS.roundRect;
MAKERS.flowChartTerminator = (w, h) => box(least(w, h) / 2);
MAKERS.flowChartDecision = MAKERS.diamond;
MAKERS.flowChartConnector = MAKERS.ellipse;
MAKERS.flowChartInputOutput = (w, h) => polygon([[w / 5, 0], [w, 0], [(w * 4) / 5, h], [0, h]]);
MAKERS.flowChartPreparation = (w, h) => polygon([[w / 5, 0], [(w * 4) / 5, 0], [w, h / 2], [(w * 4) / 5, h], [w / 5, h], [0, h / 2]]);
MAKERS.mathPlus = (w, h) => polygon([[w * 0.38, h * 0.13], [w * 0.62, h * 0.13], [w * 0.62, h * 0.38], [w * 0.87, h * 0.38], [w * 0.87, h * 0.62], [w * 0.62, h * 0.62], [w * 0.62, h * 0.87], [w * 0.38, h * 0.87], [w * 0.38, h * 0.62], [w * 0.13, h * 0.62], [w * 0.13, h * 0.38], [w * 0.38, h * 0.38]]);

/** Left, top, right, bottom. */
export type Inset = [number, number, number, number];
type Rooms = (w: number, h: number, adjust: (name: string, fallback: number) => number) => Inset;

const same = (n: number): Inset => [n, n, n, n];
/** How far in from the box the text of a shape starts, for the shapes where it does. */
const ROOMS: Record<string, Rooms | undefined> = {
  ellipse: (w, h) => [w * 0.1464, h * 0.1464, w * 0.1464, h * 0.1464],
  triangle: (w, h, a) => [(w * a('adj', 50000)) / 2, h / 2, w / 2 - (w * a('adj', 50000)) / 2, 0],
  rtTriangle: (w, h) => [w / 12, (h * 7) / 12, (w * 5) / 12, h / 12],
  diamond: (w, h) => [w / 4, h / 4, w / 4, h / 4],
  roundRect: (w, h, a) => same(corner(w, h, a('adj', 16667)) * 0.29289),
  wedgeRoundRectCallout: (w, h, a) => same(corner(w, h, a('adj3', 16667)) * 0.29289),
  star5: (w, h) => [w * 0.309, h * 0.382, w * 0.309, h * 0.236],
  homePlate: (w, h, a) => [0, 0, (least(w, h) * a('adj', 50000)) / 2, 0],
  rightArrow: (w, h, a) => [0, (h * (1 - a('adj1', 50000))) / 2, least(w, h) * a('adj1', 50000) * a('adj2', 50000), (h * (1 - a('adj1', 50000))) / 2],
  leftArrow: (w, h, a) => [least(w, h) * a('adj1', 50000) * a('adj2', 50000), (h * (1 - a('adj1', 50000))) / 2, 0, (h * (1 - a('adj1', 50000))) / 2],
  downArrow: (w, h, a) => [(w * (1 - a('adj1', 50000))) / 2, 0, (w * (1 - a('adj1', 50000))) / 2, least(w, h) * a('adj1', 50000) * a('adj2', 50000)],
  upArrow: (w, h, a) => [(w * (1 - a('adj1', 50000))) / 2, least(w, h) * a('adj1', 50000) * a('adj2', 50000), (w * (1 - a('adj1', 50000))) / 2, 0],
};
ROOMS.flowChartDecision = ROOMS.diamond;
ROOMS.flowChartConnector = ROOMS.ellipse;

/** The outline of a shape. `known` is false for one that is drawn as a rectangle because its outline is not known here. */
export function shapeOf(properties: Xml | undefined, width: number, height: number): { shape: Shape; known: boolean; room: Inset } {
  const drawn = child(properties, 'custGeom');
  if (drawn) {
    const shape = custom(drawn, width, height);
    return { shape: shape || BOX, known: shape !== null, room: same(0) };
  }
  const preset = child(properties, 'prstGeom');
  if (!preset) return { shape: BOX, known: true, room: same(0) };
  const maker = MAKERS[preset.attrs.prst];
  if (!maker) return { shape: BOX, known: false, room: same(0) };
  const guides = all(child(preset, 'avLst'), 'gd');
  const adjust = (name: string, fallback: number): number => {
    const formula = guides.find((g) => g.attrs.name === name)?.attrs.fmla || '';
    const value = /^val (-?\d+)$/.exec(formula);
    return (value ? Number(value[1]) : fallback) / 100000;
  };
  const rooms = ROOMS[preset.attrs.prst];
  return { shape: maker(width, height, adjust), known: true, room: rooms ? rooms(width, height, adjust) : same(0) };
}

/** Any outline as path data, for drawing it. */
export function outlineOf(shape: Shape, width: number, height: number): string {
  if (shape.kind === 'path') return shape.d;
  if (shape.kind === 'line') {
    const { points, curves } = shape;
    const [first, ...rest] = points.map(([x, y]) => `${round(x)} ${round(y)}`);
    return `M ${first}${rest.map((to, i) => (curves ? ` C ${curves[i].map(round).join(' ')} ${to}` : ` L ${to}`)).join('')}`;
  }
  if (shape.kind === 'ellipse') return `M ${round(width)} ${round(height / 2)}${arcCurves(width / 2, height / 2, width / 2, height / 2, 0, Math.PI * 2)} Z`;
  const [tl, tr, br, bl] = shape.radius;
  const turn = (cx: number, cy: number, r: number, quarter: number) => (r > 0 ? arcCurves(cx, cy, r, r, quarter * (Math.PI / 2), Math.PI / 2) : '');
  return `M ${round(tl)} 0 L ${round(width - tr)} 0${turn(width - tr, tr, tr, 3)} L ${round(width)} ${round(height - br)}${turn(width - br, height - br, br, 0)} L ${round(bl)} ${round(height)}${turn(bl, height - bl, bl, 1)} L 0 ${round(tl)}${turn(tl, tl, tl, 2)} Z`;
}
