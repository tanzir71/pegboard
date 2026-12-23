// Renders a chart layout as an SVG string for the preview in the panel. The canvas version is built from the same model.
import { escapeHtml } from '@ofp/shared';
import { AREA_OPACITY, LINE_WEIGHT, type ChartLayout, type TextMark } from './chartLayout';
import { f, polylinePath } from './geometry';
import { arcPath } from './scale';

const ANCHOR = { start: 'start', middle: 'middle', end: 'end' } as const;

/** SVG text sits on its baseline, so shift from the model's top, middle or bottom edge. */
function textSvg(t: TextMark): string {
  const dy = t.baseline === 'top' ? t.size * 0.92 : t.baseline === 'middle' ? t.size * 0.36 : -t.size * 0.24;
  return `<text x="${f(t.x)}" y="${f(t.y + dy)}" font-size="${t.size}" font-weight="${t.weight}" text-anchor="${ANCHOR[t.anchor]}" fill="${t.color}">${escapeHtml(t.text)}</text>`;
}

export interface ChartSvgOptions {
  /** Paint the backdrop colour even when the frame itself is clear, so the preview is readable in any theme. */
  backdrop?: boolean;
}

export function chartSvg(layout: ChartLayout, options: ChartSvgOptions = {}): string {
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" font-family="Inter, system-ui, sans-serif">`);
  const fill = layout.background ?? (options.backdrop ? layout.backdrop : null);
  if (fill) out.push(`<rect width="${layout.width}" height="${layout.height}" fill="${fill}"/>`);

  for (const l of layout.grid) out.push(`<line x1="${f(l.x1)}" y1="${f(l.y1)}" x2="${f(l.x2)}" y2="${f(l.y2)}" stroke="${l.color}" stroke-width="1"/>`);
  for (const s of layout.series) {
    out.push('<g>');
    for (const b of s.bars) out.push(`<rect x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(b.h)}" fill="${s.color}"/>`);
    for (const a of s.areas) out.push(`<path d="${polylinePath(a, true)}" fill="${s.color}" fill-opacity="${AREA_OPACITY}"/>`);
    for (const l of s.lines) out.push(`<path d="${polylinePath(l, false)}" fill="none" stroke="${s.color}" stroke-width="${LINE_WEIGHT}" stroke-linejoin="round" stroke-linecap="round"/>`);
    for (const d of s.dots) out.push(`<circle cx="${f(d.cx)}" cy="${f(d.cy)}" r="${f(d.r)}" fill="${s.color}"/>`);
    for (const a of s.arcs) out.push(`<path d="${arcPath(a.cx, a.cy, a.r, a.r * a.inner, a.start, a.end)}" fill="${a.color}"/>`);
    out.push('</g>');
  }
  for (const l of layout.axis) out.push(`<line x1="${f(l.x1)}" y1="${f(l.y1)}" x2="${f(l.x2)}" y2="${f(l.y2)}" stroke="${l.color}" stroke-width="1"/>`);
  for (const t of layout.ticks) out.push(textSvg(t));
  for (const t of layout.categories) out.push(textSvg(t));
  for (const t of layout.values) out.push(textSvg(t));
  for (const item of layout.legend) {
    out.push(`<rect x="${f(item.x)}" y="${f(item.y)}" width="${item.size}" height="${item.size}" fill="${item.color}"/>`);
    out.push(textSvg(item.label));
  }
  out.push('</svg>');
  return out.join('');
}
