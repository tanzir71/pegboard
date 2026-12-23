// A scene as an SVG string, for the preview and for saving. The sandbox builds the same marks as layers.
import { escapeHtml } from '@ofp/shared';
import { f } from '../geometry';
import { arcPath } from '../scale';
import type { Mark, RectMark, Scene, TextMark } from './scene';

const ANCHOR = { start: 'start', middle: 'middle', end: 'end' };
/** How far the letters sit below the point they are placed by, as a share of the size. */
const DROP = { top: 0.97, middle: 0.364, bottom: -0.24 };

export function rectPath(m: RectMark): string {
  const [a, b, c, d] = m.r || [0, 0, 0, 0];
  const x2 = m.x + m.w;
  const y2 = m.y + m.h;
  const arc = (r: number, x: number, y: number) => (r > 0 ? ` A ${f(r)} ${f(r)} 0 0 1 ${f(x)} ${f(y)}` : '');
  return `M ${f(m.x + a)} ${f(m.y)} H ${f(x2 - b)}${arc(b, x2, m.y + b)} V ${f(y2 - c)}${arc(c, x2 - c, y2)} H ${f(m.x + d)}${arc(d, m.x, y2 - d)} V ${f(m.y + a)}${arc(a, m.x + a, m.y)} Z`;
}

const alpha = (name: string, v: number | undefined) => (v === undefined || v >= 1 ? '' : ` ${name}="${f(v)}"`);
const dashed = (d: number[] | undefined) => (d ? ` stroke-dasharray="${d.join(' ')}"` : '');

function letters(m: TextMark): string {
  const weight = m.weight === 500 ? ' font-weight="500"' : '';
  return `<text x="${f(m.x)}" y="${f(m.y + m.size * DROP[m.baseline])}" font-size="${f(m.size)}"${weight} fill="${m.color}" text-anchor="${ANCHOR[m.anchor]}">${escapeHtml(m.text)}</text>`;
}

function mark(m: Mark): string {
  if (m.kind === 'text') return letters(m);
  if (m.kind === 'line') return `<line x1="${f(m.x1)}" y1="${f(m.y1)}" x2="${f(m.x2)}" y2="${f(m.y2)}" stroke="${m.color}" stroke-width="${f(m.weight)}"${dashed(m.dash)}${m.cap ? ' stroke-linecap="round"' : ''}/>`;
  if (m.kind === 'dot') return `${m.ring ? `<circle cx="${f(m.cx)}" cy="${f(m.cy)}" r="${f(m.r + RING / 2)}" fill="${m.ring}"/>` : ''}<circle cx="${f(m.cx)}" cy="${f(m.cy)}" r="${f(m.r)}" fill="${m.fill}"${alpha('fill-opacity', m.opacity)}/>`;
  if (m.kind === 'arc') return `<path d="${arcPath(m.cx, m.cy, m.r, m.r * m.inner, m.start, m.end)}" fill="${m.fill}"${alpha('fill-opacity', m.opacity)}/>`;
  if (m.kind === 'rect') {
    const plain = !m.r || m.r.every((r) => r === 0);
    return plain ? `<rect x="${f(m.x)}" y="${f(m.y)}" width="${f(m.w)}" height="${f(m.h)}" fill="${m.fill}"${alpha('fill-opacity', m.opacity)}/>` : `<path d="${rectPath(m)}" fill="${m.fill}"${alpha('fill-opacity', m.opacity)}/>`;
  }
  const stroke = m.stroke ? ` stroke="${m.stroke}" stroke-width="${f(m.weight || 1)}" stroke-linejoin="round" stroke-linecap="round"${dashed(m.dash)}` : '';
  return `<path d="${m.d}" fill="${m.fill || 'none'}"${alpha('fill-opacity', m.opacity)}${stroke}/>`;
}

/** Width of the ring of ground colour around a dot. */
export const RING = 3;

export function sceneSvg(scene: Scene): string {
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${f(scene.width)}" height="${f(scene.height)}" viewBox="0 0 ${f(scene.width)} ${f(scene.height)}" font-family="Inter, system-ui, sans-serif">`];
  if (scene.background) out.push(`<rect width="${f(scene.width)}" height="${f(scene.height)}" fill="${scene.background}"/>`);
  for (const g of scene.groups) out.push(`<g data-name="${escapeHtml(g.name)}">${g.marks.map(mark).join('')}</g>`);
  out.push('</svg>');
  return out.join('');
}
