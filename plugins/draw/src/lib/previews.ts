// SVG previews for the panels that are not a copy of the canvas output: a fitted wrapper, the flow routes and the plane cube.
// Chrome in these drawings uses currentColor, so it follows the panel theme. Only user-chosen colours are written as values.
import { f, type Point, type Rect } from './geometry';
import { axes, type Plane } from './iso';
import { endDirections, pairs, route, routePath, type RouteStyle } from './routing';

/** Make an SVG fill the width of its box at a fixed height. The viewBox keeps the drawing in proportion and centred. */
export function fluidSvg(svg: string, height = 180): string {
  const end = svg.indexOf('>');
  if (svg.slice(0, 4) !== '<svg' || end < 0) return svg;
  const head = svg.slice(0, end).replace(/\s(width|height)="[^"]*"/g, '');
  return `<svg width="100%" height="${height}"${head.slice(4)}${svg.slice(end)}`;
}

export type CapKind = 'none' | 'arrow' | 'triangle';

export interface FlowPreviewStyle {
  style: RouteStyle;
  start: CapKind;
  end: CapKind;
  weight: number;
  color: string;
  dashed: boolean;
}

/** An arrowhead at `tip`, opening toward `back` (a unit vector pointing away from the tip along the line). */
function capSvg(kind: CapKind, tip: Point, back: Point, color: string, size: number): string {
  if (kind === 'none') return '';
  const spread = 0.45;
  const wing = (sign: number): Point => {
    const cos = Math.cos(spread * sign);
    const sin = Math.sin(spread * sign);
    return { x: tip.x + (back.x * cos - back.y * sin) * size, y: tip.y + (back.x * sin + back.y * cos) * size };
  };
  const a = wing(1);
  const b = wing(-1);
  if (kind === 'triangle') return `<path d="M ${f(tip.x)} ${f(tip.y)} L ${f(a.x)} ${f(a.y)} L ${f(b.x)} ${f(b.y)} Z" fill="${color}"/>`;
  return `<path d="M ${f(a.x)} ${f(a.y)} L ${f(tip.x)} ${f(tip.y)} L ${f(b.x)} ${f(b.y)}" fill="none" stroke="${color}" stroke-width="1.5"/>`;
}

/** Fit rectangles from the canvas into a box, keeping their proportions and leaving a margin. */
export function fitRects(rects: ReadonlyArray<Rect>, width: number, height: number, margin = 16): Rect[] {
  if (rects.length === 0) return [];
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
  const dx = (width - (x1 - x0) * scale) / 2;
  const dy = (height - (y1 - y0) * scale) / 2;
  return rects.map((r) => ({ x: dx + (r.x - x0) * scale, y: dy + (r.y - y0) * scale, w: r.w * scale, h: r.h * scale }));
}

/** The selected layers as outlines with the connectors that Connect would draw between them. */
export function flowPreview(rects: ReadonlyArray<Rect>, mode: 'chain' | 'hub', style: FlowPreviewStyle, width = 328, height = 160): string {
  const boxes = fitRects(rects, width, height);
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`];
  for (const b of boxes) {
    out.push(`<rect x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(b.h)}" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.45"/>`);
  }
  const weight = Math.min(4, Math.max(1, style.weight));
  for (const [i, j] of pairs(boxes.length, mode)) {
    const r = route(boxes[i], boxes[j], style.style);
    const dash = style.dashed ? ' stroke-dasharray="6 4"' : '';
    out.push(`<path d="${routePath(r)}" fill="none" stroke="${style.color}" stroke-width="${f(weight)}"${dash}/>`);
    const dir = endDirections(r);
    const first = r.points[0];
    const last = r.points[r.points.length - 1];
    out.push(capSvg(style.start, first, dir.start, style.color, 9));
    out.push(capSvg(style.end, last, { x: -dir.end.x, y: -dir.end.y }, style.color, 9));
  }
  out.push('</svg>');
  return out.join('');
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
