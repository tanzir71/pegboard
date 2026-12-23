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

export type ChartKind = 'column' | 'bar' | 'line' | 'area' | 'scatter' | 'donut';

export function ChartGlyph(props: { kind: ChartKind }) {
  const k = props.kind;
  return (
    <Glyph>
      {k === 'column' && (
        <g fill="currentColor">
          <rect x="3" y="10" width="6" height="8" rx="1" />
          <rect x="11" y="3" width="6" height="15" rx="1" />
          <rect x="19" y="7" width="6" height="11" rx="1" />
        </g>
      )}
      {k === 'bar' && (
        <g fill="currentColor">
          <rect x="3" y="2" width="14" height="4" rx="1" />
          <rect x="3" y="8" width="22" height="4" rx="1" />
          <rect x="3" y="14" width="9" height="4" rx="1" />
        </g>
      )}
      {k === 'line' && <path d="M3 15 L10 8 L16 12 L25 4" stroke="currentColor" stroke-width="2" />}
      {k === 'area' && (
        <>
          <path d="M3 18 L3 13 L10 7 L16 11 L25 4 L25 18 Z" fill="currentColor" fill-opacity="0.3" />
          <path d="M3 13 L10 7 L16 11 L25 4" stroke="currentColor" stroke-width="2" />
        </>
      )}
      {k === 'scatter' && (
        <g fill="currentColor">
          <circle cx="6" cy="14" r="2" />
          <circle cx="11" cy="8" r="2" />
          <circle cx="16" cy="12" r="2" />
          <circle cx="20" cy="5" r="2" />
          <circle cx="23" cy="15" r="2" />
        </g>
      )}
      {k === 'donut' && (
        <>
          <circle cx="14" cy="10" r="6.5" stroke="currentColor" stroke-opacity="0.3" stroke-width="4" />
          <path d="M14 3.5 A6.5 6.5 0 0 1 19.6 13.3" stroke="currentColor" stroke-width="4" stroke-linecap="butt" />
        </>
      )}
    </Glyph>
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

/** The first three colours of a palette as overlapping dots. */
export function PaletteDots(props: { colors: ReadonlyArray<string> }) {
  return (
    <span class="draw-dots">
      {props.colors.slice(0, 3).map((c, i) => (
        <i key={i} style={{ background: c }} />
      ))}
    </span>
  );
}
