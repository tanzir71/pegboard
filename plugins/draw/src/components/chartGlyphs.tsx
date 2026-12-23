// One small drawing per chart type, in two strengths of currentColor so a tile tints its drawing when it is chosen.
import type { ComponentChildren } from 'preact';
import { arcPath } from '../lib/scale';
import type { ChartId } from '../lib/charts/types';

const FAINT = 0.32;
const W = 36;
const H = 24;

const bars = (list: ReadonlyArray<[number, number, number, number, number?]>) => list.map(([x, y, w, h, o], i) => <rect key={i} x={x} y={y} width={w} height={h} rx="1" fill="currentColor" fill-opacity={o ?? 1} />);
const line = (d: string, opacity = 1, width = 1.75) => <path d={d} stroke="currentColor" stroke-opacity={opacity} stroke-width={width} />;
const dots = (list: ReadonlyArray<[number, number, number, number?]>) => list.map(([cx, cy, r, o], i) => <circle key={i} cx={cx} cy={cy} r={r} fill="currentColor" fill-opacity={o ?? 1} />);
const T = Math.PI * 2;
/** A slice between two shares of the whole turn, starting at the top. */
const slice = (from: number, to: number, r: number, inner: number, opacity: number, cy = 12) => <path key={from} d={arcPath(18, cy, r, inner, from * T - T / 4 + 0.05, to * T - T / 4 - 0.05)} fill="currentColor" fill-opacity={opacity} />;

const DRAWINGS: Record<ChartId, ComponentChildren> = {
  column: bars([[4, 12, 6, 10], [12, 6, 6, 16], [20, 9, 6, 13], [28, 2, 6, 20]]),
  bar: bars([[2, 2, 30, 4.5], [2, 9.5, 21, 4.5], [2, 17, 12, 4.5]]),
  grouped: bars([[2, 12, 4.5, 10], [7, 7, 4.5, 15, FAINT], [14.5, 9, 4.5, 13], [19.5, 3, 4.5, 19, FAINT], [27, 6, 4, 16], [31.5, 11, 4, 11, FAINT]]),
  stacked: bars([[4, 14, 7, 8], [4, 8, 7, 5, FAINT], [14.5, 12, 7, 10], [14.5, 4, 7, 7, FAINT], [25, 10, 7, 12], [25, 2, 7, 7, FAINT]]),
  percent: bars([[2, 2, 18, 5], [21, 2, 13, 5, FAINT], [2, 9.5, 12, 5], [15, 9.5, 19, 5, FAINT], [2, 17, 23, 5], [26, 17, 8, 5, FAINT]]),
  combined: (
    <>
      {bars([[4, 13, 6, 9, FAINT], [12, 9, 6, 13, FAINT], [20, 11, 6, 11, FAINT], [28, 5, 6, 17, FAINT]])}
      {line('M4 9 L14 5 L23 8 L33 2')}
    </>
  ),
  lollipop: (
    <>
      {line('M3 4 H28 M3 12 H20 M3 20 H12', FAINT)}
      {dots([[29, 4, 3], [21, 12, 3], [13, 20, 3]])}
    </>
  ),
  dumbbell: (
    <>
      {line('M12 4 H28 M7 12 H20 M15 20 H31', FAINT)}
      {dots([[11, 4, 2.75, FAINT * 2], [29, 4, 2.75], [6, 12, 2.75, FAINT * 2], [21, 12, 2.75], [14, 20, 2.75, FAINT * 2], [32, 20, 2.75]])}
    </>
  ),
  radar: (
    <>
      <path d="M18 1 L29 9 L25 22 L11 22 L7 9 Z" stroke="currentColor" stroke-opacity={FAINT} />
      <path d="M18 5 L26 10 L21 18 L13 20 L11 10 Z" fill="currentColor" fill-opacity={FAINT} stroke="currentColor" stroke-width="1.5" />
    </>
  ),
  progress: bars([[2, 3, 32, 4, FAINT], [2, 3, 25, 4], [2, 10, 32, 4, FAINT], [2, 10, 16, 4], [2, 17, 32, 4, FAINT], [2, 17, 21, 4]]),
  bullet: (
    <>
      {bars([[2, 3, 32, 7, FAINT], [2, 5, 20, 3], [2, 14, 32, 7, FAINT], [2, 16, 27, 3]])}
      {line('M26 2.5 V10.5 M22 13.5 V21.5', 1, 2)}
    </>
  ),
  line: line('M3 18 L12 9 L20 14 L33 4'),
  smooth: line('M3 18 C9 18 9 6 15 6 C21 6 20 16 26 16 C30 16 30 5 33 4'),
  step: line('M3 19 H11 V12 H19 V16 H26 V5 H33'),
  area: (
    <>
      <path d="M3 22 V15 L12 8 L20 12 L33 3 V22 Z" fill="currentColor" fill-opacity={FAINT} />
      {line('M3 15 L12 8 L20 12 L33 3')}
    </>
  ),
  stackedArea: (
    <>
      <path d="M3 22 V17 L13 14 L23 15 L33 10 V22 Z" fill="currentColor" />
      <path d="M3 15.5 V11 L13 6 L23 8 L33 2 V8.5 L23 13.5 L13 12.5 Z" fill="currentColor" fill-opacity={FAINT} />
    </>
  ),
  sparkline: (
    <>
      {line('M2 14 L8 10 L13 15 L19 7 L24 11 L30 5')}
      {dots([[31, 4.5, 2.5]])}
    </>
  ),
  candlestick: (
    <>
      {line('M7 4 V20 M18 2 V17 M29 7 V22', 1, 1.25)}
      {bars([[4.5, 8, 5, 8], [15.5, 5, 5, 8]])}
      <rect x="26.5" y="10" width="5" height="8" rx="1" fill="currentColor" />
    </>
  ),
  pie: [slice(0, 0.42, 11, 0, 1), slice(0.42, 0.74, 11, 0, 0.55), slice(0.74, 1, 11, 0, FAINT)],
  donut: [slice(0, 0.42, 11, 6, 1), slice(0.42, 0.74, 11, 6, 0.55), slice(0.74, 1, 11, 6, FAINT)],
  halfDonut: [slice(-0.25, -0.02, 15, 8.5, 1, 19), slice(-0.02, 0.14, 15, 8.5, 0.55, 19), slice(0.14, 0.25, 15, 8.5, FAINT, 19)],
  gauge: [slice(-0.34, 0.14, 12, 8.5, 1, 14), slice(0.14, 0.34, 12, 8.5, FAINT, 14)],
  polar: [slice(0, 0.2, 11, 0, 1), slice(0.2, 0.4, 7, 0, 0.55), slice(0.4, 0.6, 9.5, 0, FAINT), slice(0.6, 0.8, 5.5, 0, 1), slice(0.8, 1, 8, 0, 0.55)],
  treemap: bars([[3, 2, 17, 20], [21.5, 2, 11.5, 11, 0.55], [21.5, 14.5, 6, 7.5, FAINT], [29, 14.5, 4, 7.5, FAINT]]),
  scatter: dots([[6, 18, 2], [11, 12, 2], [16, 15, 2], [20, 8, 2], [26, 10, 2], [31, 4, 2], [27, 17, 2]]),
  bubble: dots([[9, 15, 5.5], [20, 8, 4, 0.55], [28, 14, 6.5, FAINT], [30, 4, 2]]),
  histogram: bars([[3, 17, 5, 5], [8.8, 10, 5, 12], [14.6, 3, 5, 19], [20.4, 7, 5, 15], [26.2, 14, 5, 8], [32, 19, 2.5, 3]]),
  box: (
    <>
      {line('M10 2 V22 M26 5 V20 M7.5 2 H12.5 M7.5 22 H12.5 M23.5 5 H28.5 M23.5 20 H28.5', 1, 1.25)}
      <path d="M5 7 H15 V17 H5 Z M21 9 H31 V16 H21 Z" fill="var(--bg)" stroke="currentColor" stroke-width="1.5" />
      {line('M5 13 H15 M21 12 H31')}
    </>
  ),
  heatmap: bars([[4, 2, 6.5, 6, FAINT], [11.5, 2, 6.5, 6], [19, 2, 6.5, 6, 0.6], [26.5, 2, 6.5, 6, 0.15], [4, 9, 6.5, 6, 0.6], [11.5, 9, 6.5, 6, FAINT], [19, 9, 6.5, 6], [26.5, 9, 6.5, 6, 0.6], [4, 16, 6.5, 6, 0.15], [11.5, 16, 6.5, 6, 0.6], [19, 16, 6.5, 6, FAINT], [26.5, 16, 6.5, 6]]),
  funnel: bars([[2, 2, 32, 5.5], [7, 9.25, 22, 5.5, 0.7], [13, 16.5, 10, 5.5, 0.45]]),
  waterfall: bars([[3, 10, 5.5, 12, FAINT], [10, 5, 5.5, 5], [17, 2, 5.5, 3], [24, 2, 5.5, 8, 0.55], [30.5, 10, 4, 12, FAINT]]),
  sankey: (
    <>
      <path d="M5 2 C18 2 18 2 31 2 V9 C18 9 18 12 5 12 Z M5 13 C18 13 18 14 31 14 V22 C18 22 18 22 5 22 Z" fill="currentColor" fill-opacity={FAINT} />
      {bars([[2, 2, 3, 20], [31, 2, 3, 7], [31, 14, 3, 8]])}
    </>
  ),
};

export function ChartGlyph(props: { type: ChartId }) {
  return (
    <svg class="draw-glyph" width={W} height={H} viewBox={`0 0 ${W} ${H}`} fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      {DRAWINGS[props.type]}
    </svg>
  );
}
