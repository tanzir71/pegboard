// SVG previews for the panels that are not a copy of the canvas output: a fitted wrapper, the flow routes and the plane cube.
// Chrome in these drawings uses currentColor, so it follows the panel theme. Only user-chosen colours are written as values.
import { f, type Point, type Rect } from './geometry';
import { axes, type Plane } from './iso';
import { completeStyle, toLink, type CapChoice, type DashChoice, type FlowStyle } from './flowStyle';
import { boxesBetween } from './detour';
import { endDirections, layoutLinks, pairs, routePath, type ConnectMode, type Route } from './routing';

/** Make an SVG fill the width of its box at a fixed height. The viewBox keeps the drawing in proportion and centred. */
export function fluidSvg(svg: string, height = 180): string {
  const end = svg.indexOf('>');
  if (svg.slice(0, 4) !== '<svg' || end < 0) return svg;
  const head = svg.slice(0, end).replace(/\s(width|height)="[^"]*"/g, '');
  return `<svg width="100%" height="${height}"${head.slice(4)}${svg.slice(end)}`;
}

export type CapKind = CapChoice;

export interface FlowPreviewStyle extends Omit<FlowStyle, 'dash' | 'label'> {
  dashed: boolean;
  /** Says more than `dashed`, and wins over it. */
  dash?: DashChoice;
}

/** An arrowhead at `tip`, opening toward `back` (a unit vector pointing away from the tip along the line). */
function capSvg(kind: CapKind, tip: Point, back: Point, color: string, size: number): string {
  if (kind === 'none') return '';
  // Along the line and across it, both measured from the tip.
  const at = (along: number, across: number): Point => ({ x: tip.x + (back.x * along - back.y * across) * size, y: tip.y + (back.y * along + back.x * across) * size });
  const to = (p: Point) => `${f(p.x)} ${f(p.y)}`;
  const fill = (points: Point[]) => `<path d="M ${points.map(to).join(' L ')} Z" fill="${color}"/>`;
  const long = Math.cos(0.45);
  const wide = Math.sin(0.45);
  if (kind === 'triangle') return fill([tip, at(long, wide), at(long, -wide)]);
  if (kind === 'reversed') return fill([at(long, 0), at(0, wide), at(0, -wide)]);
  if (kind === 'diamond') return fill([tip, at(0.45, 0.45), at(0.9, 0), at(0.45, -0.45)]);
  if (kind === 'circle') {
    const c = at(0.36, 0);
    return `<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(size * 0.36)}" fill="${color}"/>`;
  }
  return `<path d="M ${to(at(long, wide))} L ${to(tip)} L ${to(at(long, -wide))}" fill="none" stroke="${color}" stroke-width="1.5"/>`;
}

interface Fit {
  scale: number;
  dx: number;
  dy: number;
}

/** The scale and offset that bring these rectangles into a box, in proportion and centred. */
function fitTo(rects: ReadonlyArray<Rect>, width: number, height: number, margin: number): Fit {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  const scale = Math.min((width - margin * 2) / Math.max(1, x1 - x0), (height - margin * 2) / Math.max(1, y1 - y0));
  return { scale, dx: (width - (x1 - x0) * scale) / 2 - x0 * scale, dy: (height - (y1 - y0) * scale) / 2 - y0 * scale };
}

const fitRect = (r: Rect, t: Fit): Rect => ({ x: r.x * t.scale + t.dx, y: r.y * t.scale + t.dy, w: r.w * t.scale, h: r.h * t.scale });
const fitPoint = (p: Point, t: Fit): Point => ({ x: p.x * t.scale + t.dx, y: p.y * t.scale + t.dy });

/** Fit rectangles from the canvas into a box, keeping their proportions and leaving a margin. */
export function fitRects(rects: ReadonlyArray<Rect>, width: number, height: number, margin = 16): Rect[] {
  if (rects.length === 0) return [];
  const t = fitTo(rects, width, height, margin);
  return rects.map((r) => fitRect(r, t));
}

/** A connector in a preview: two of the layers, by place in the list, and how they are joined. */
export interface FlowPreviewLink {
  from: number;
  to: number;
  style: FlowPreviewStyle;
  /** Drawn faintly: it is there on the page, but not what the panel is about. */
  faint?: boolean;
}

export interface FlowPlan {
  boxes: Rect[];
  /** Layers in between, which the connectors go around. */
  others: Rect[];
  routes: Route[];
}

/**
 * Lay the connectors out at the size the canvas has, exactly as the sandbox does, and then scale the result into the
 * box. Spacing and detours are in px, so laying out the small picture instead would give different paths.
 */
export function flowPlan(rects: ReadonlyArray<Rect>, links: ReadonlyArray<FlowPreviewLink>, others: ReadonlyArray<Rect>, width: number, height: number, margin = 16): FlowPlan {
  if (rects.length === 0) return { boxes: [], others: [], routes: [] };
  const routes = layoutLinks(
    links.map((l) => {
      const a = rects[l.from];
      const b = rects[l.to];
      const style = completeStyle(l.style);
      const near = style.avoid ? boxesBetween(a, b, rects.filter((_, i) => i !== l.from && i !== l.to).concat(others)) : [];
      return toLink(String(l.from), String(l.to), a, b, style, near);
    }),
  );
  // What has to fit: the layers of the connectors the panel is about, and the way those run.
  const frame: Rect[] = [];
  const about = links.some((l) => !l.faint) ? links.map((l) => !l.faint) : links.map(() => true);
  rects.forEach((r, i) => {
    if (links.length === 0 || links.some((l, k) => about[k] && (l.from === i || l.to === i))) frame.push(r);
  });
  routes.forEach((r, k) => {
    if (about[k]) for (const p of r.points) frame.push({ x: p.x, y: p.y, w: 0, h: 0 });
  });
  const t = fitTo(frame, width, height, margin);
  return {
    boxes: rects.map((r) => fitRect(r, t)),
    others: others.map((r) => fitRect(r, t)),
    routes: routes.map((r) => ({
      ...r,
      points: r.points.map((p) => fitPoint(p, t)),
      c1: r.c1 && fitPoint(r.c1, t),
      c2: r.c2 && fitPoint(r.c2, t),
      mid: fitPoint(r.mid, t),
      radius: r.radius * t.scale,
    })),
  };
}

/** A plan as an SVG: outlines for the layers, the connectors on top. */
export function flowPlanSvg(plan: FlowPlan, links: ReadonlyArray<FlowPreviewLink>, width: number, height: number): string {
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`];
  const box = (b: Rect, fill: string, line: string) =>
    `<rect x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(b.h)}" fill="currentColor" fill-opacity="${fill}" stroke="currentColor" stroke-opacity="${line}"/>`;
  for (const b of plan.others) out.push(box(b, '0.03', '0.2'));
  for (const b of plan.boxes) out.push(box(b, '0.06', '0.45'));
  plan.routes.forEach((r, i) => {
    const { style, faint } = links[i];
    const color = style.color;
    const weight = Math.min(4, Math.max(1, style.weight));
    const dash = style.dash === 'dotted' ? ' stroke-dasharray="2 4"' : style.dash === 'dashed' || (style.dash === undefined && style.dashed) ? ' stroke-dasharray="6 4"' : '';
    if (faint) out.push('<g opacity="0.3">');
    out.push(`<path d="${routePath(r)}" fill="none" stroke="${color}" stroke-width="${f(weight)}"${dash}/>`);
    const dir = endDirections(r);
    out.push(capSvg(style.start, r.points[0], dir.start, color, 9));
    out.push(capSvg(style.end, r.points[r.points.length - 1], { x: -dir.end.x, y: -dir.end.y }, color, 9));
    if (faint) out.push('</g>');
  });
  out.push('</svg>');
  return out.join('');
}

/** The links Connect would draw between a number of layers. */
export function flowLinks(count: number, mode: ConnectMode, style: FlowPreviewStyle): FlowPreviewLink[] {
  return pairs(count, mode).map(([from, to]) => ({ from, to, style }));
}

/** The selected layers as outlines with the connectors that Connect would draw between them. */
export function flowPreview(rects: ReadonlyArray<Rect>, mode: ConnectMode, style: FlowPreviewStyle, width = 328, height = 160, others: ReadonlyArray<Rect> = []): string {
  const links = flowLinks(rects.length, mode, style);
  return flowPlanSvg(flowPlan(rects, links, others, width, height), links, width, height);
}

/** The three visible faces of a cube, as corner lists. Top first, then left, then right. */
export function cubeFaces(side: number, angle: number, top: Point): Record<Plane, Point[]> {
  const a = axes(angle);
  const t = top;
  const r = { x: t.x + a.x.x * side, y: t.y + a.x.y * side };
  const l = { x: t.x + a.y.x * side, y: t.y + a.y.y * side };
  const front = { x: r.x + a.y.x * side, y: r.y + a.y.y * side };
  const down = (p: Point): Point => ({ x: p.x, y: p.y + side });
  return { top: [t, r, front, l], left: [l, front, down(front), down(l)], right: [front, r, down(r), down(front)] };
}

/** A cube with the chosen plane picked out in the accent colour of the panel. */
export function cubePreview(plane: Plane, angle: number, width = 328, height = 150): string {
  const side = 56;
  const a = axes(angle);
  const tall = (a.x.y + a.y.y) * side + side;
  const faces = cubeFaces(side, angle, { x: width / 2, y: (height - tall) / 2 });
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`];
  for (const key of ['top', 'left', 'right'] as Plane[]) {
    const pts = faces[key].map((p) => `${f(p.x)},${f(p.y)}`).join(' ');
    const fill = key === plane ? 'style="fill:var(--accent-signal)"' : 'fill="currentColor" fill-opacity="0.06"';
    out.push(`<polygon points="${pts}" ${fill} stroke="currentColor" stroke-opacity="0.45" stroke-linejoin="round"/>`);
  }
  out.push('</svg>');
  return out.join('');
}
