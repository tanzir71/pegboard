// Small drawings for tile pickers and chips. They are drawn in currentColor, so a tile tints its drawing when selected.
import type { ComponentChildren } from 'preact';
import { cubeFaces } from '../lib/previews';
import type { Plane } from '../lib/iso';
import type { RouteStyle } from '../lib/routing';

function Glyph(props: { width?: number; height?: number; children?: ComponentChildren }) {
  const w = props.width ?? 28;
  const h = props.height ?? 20;
  return (
    <svg class="draw-glyph" width={w} height={h} viewBox={`0 0 ${w} ${h}`} fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      {props.children}
    </svg>
  );
}

/** Two layers and the line between them, in one of the three route styles. */
export function RouteGlyph(props: { style: RouteStyle }) {
  const d = props.style === 'straight' ? 'M10 6 L18 14' : props.style === 'elbow' ? 'M10 6 H14 V14 H18' : 'M10 6 C16 6 12 14 18 14';
  return (
    <Glyph>
      <rect x="2" y="2.5" width="8" height="7" rx="1.5" fill="currentColor" fill-opacity="0.3" />
      <rect x="18" y="10.5" width="8" height="7" rx="1.5" fill="currentColor" fill-opacity="0.3" />
      <path d={d} stroke="currentColor" stroke-width="1.75" />
    </Glyph>
  );
}

/** A cube with one face filled in: the plane a layer would land on. */
export function CubeGlyph(props: { plane: Plane }) {
  const faces = cubeFaces(9, 30, { x: 14, y: 1 });
  return (
    <Glyph>
      {(['top', 'left', 'right'] as Plane[]).map((key) => (
        <polygon
          key={key}
          points={faces[key].map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')}
          fill="currentColor"
          fill-opacity={key === props.plane ? 1 : 0.12}
          stroke="currentColor"
          stroke-opacity={key === props.plane ? 1 : 0.5}
          stroke-width="1"
        />
      ))}
    </Glyph>
  );
}
