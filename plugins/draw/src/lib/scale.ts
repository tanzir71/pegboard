// Chart scales written out in full: a linear scale with nice ticks, a band scale for categories and arc paths for donuts.
import { f } from './geometry';

export interface Ticks {
  min: number;
  max: number;
  step: number;
  /** How many decimals a tick label needs. */
  decimals: number;
  values: number[];
}

/** A step of 1, 2 or 5 times a power of ten that splits the span into about `target` parts. */
export function niceStep(span: number, target = 5): number {
  if (!(span > 0) || !isFinite(span)) return 1;
  const raw = span / Math.max(1, target);
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const fraction = raw / power;
  // Pick the nearest of 1, 2, 5, 10 on a log scale.
  const nice = fraction >= 7.07 ? 10 : fraction >= 3.16 ? 5 : fraction >= 1.41 ? 2 : 1;
  return nice * power;
}

/** Round to a number of decimals without the float noise of repeated addition (0.1 + 0.2). */
function roundTo(value: number, decimals: number): number {
  const p = Math.pow(10, decimals);
  const r = Math.round(value * p) / p;
  return Object.is(r, -0) ? 0 : r;
}

/** Ticks on round numbers that cover min to max. The domain grows outward to the nearest tick. */
export function niceTicks(min: number, max: number, target = 5): Ticks {
  let lo = isFinite(min) ? min : 0;
  let hi = isFinite(max) ? max : 1;
  if (lo > hi) [lo, hi] = [hi, lo];
  if (lo === hi) {
    // A flat series still needs a span to draw on.
    if (lo === 0) hi = 1;
    else if (lo > 0) lo = 0;
    else hi = 0;
  }
  const step = niceStep(hi - lo, target);
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const start = Math.floor(lo / step + 1e-9);
  const end = Math.ceil(hi / step - 1e-9);
  const values: number[] = [];
  for (let i = start; i <= end; i++) values.push(roundTo(i * step, decimals));
  return { min: values[0], max: values[values.length - 1], step, decimals, values };
}

/** Maps a value from the domain d0..d1 onto the range r0..r1. A flat domain maps to the middle of the range. */
export function linearScale(d0: number, d1: number, r0: number, r1: number): (value: number) => number {
  const span = d1 - d0;
  if (span === 0) return () => (r0 + r1) / 2;
  return (value: number) => r0 + ((value - d0) / span) * (r1 - r0);
}

export interface Band {
  /** Distance from the start of one band to the start of the next. */
  step: number;
  /** Width of one band. */
  width: number;
  /** Start of band i. */
  position: (index: number) => number;
  /** Middle of band i. */
  centre: (index: number) => number;
}

/**
 * Splits r0..r1 into `count` equal bands. `inner` is the gap between bands and `outer` the gap at each end,
 * both as a share of the step.
 */
export function bandScale(count: number, r0: number, r1: number, inner = 0.2, outer = 0.1): Band {
  const n = Math.max(0, count);
  const denominator = n - inner + 2 * outer;
  const step = n === 0 || denominator <= 0 ? 0 : (r1 - r0) / denominator;
  const width = step * (1 - inner);
  const position = (index: number) => r0 + outer * step + index * step;
  return { step, width, position, centre: (index: number) => position(index) + width / 2 };
}

/** Cubic Bézier pieces for a circular arc. Angles are radians, clockwise from 3 o'clock with y pointing down. */
function arcCurves(cx: number, cy: number, r: number, from: number, to: number): string[] {
  const sweep = to - from;
  const pieces = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
  const delta = sweep / pieces;
  const k = (4 / 3) * Math.tan(delta / 4);
  const out: string[] = [];
  for (let i = 0; i < pieces; i++) {
    const a0 = from + i * delta;
    const a1 = a0 + delta;
    const x0 = cx + r * Math.cos(a0);
    const y0 = cy + r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy + r * Math.sin(a1);
    out.push(
      `C ${f(x0 - k * r * Math.sin(a0))} ${f(y0 + k * r * Math.cos(a0))} ${f(x1 + k * r * Math.sin(a1))} ${f(y1 - k * r * Math.cos(a1))} ${f(x1)} ${f(y1)}`,
    );
  }
  return out;
}

/**
 * A pie or donut slice as path data. `innerR` of 0 gives a wedge to the centre.
 * Angles are radians, clockwise from 3 o'clock, the same convention Figma uses for ellipse arcs.
 */
export function arcPath(cx: number, cy: number, r: number, innerR: number, start: number, end: number): string {
  const at = (radius: number, angle: number) => `${f(cx + radius * Math.cos(angle))} ${f(cy + radius * Math.sin(angle))}`;
  const full = Math.abs(end - start) >= Math.PI * 2 - 1e-6;
  const outer = arcCurves(cx, cy, r, start, end).join(' ');
  if (full) {
    const ring = `M ${at(r, start)} ${outer} Z`;
    return innerR > 0 ? `${ring} M ${at(innerR, end)} ${arcCurves(cx, cy, innerR, end, start).join(' ')} Z` : ring;
  }
  if (innerR <= 0) return `M ${f(cx)} ${f(cy)} L ${at(r, start)} ${outer} Z`;
  return `M ${at(r, start)} ${outer} L ${at(innerR, end)} ${arcCurves(cx, cy, innerR, end, start).join(' ')} Z`;
}

/** "12,345.60": fixed decimals with commas between thousands. */
export function formatNumber(value: number, decimals = 0): string {
  const fixed = Math.abs(value).toFixed(Math.max(0, Math.min(6, decimals)));
  const dot = fixed.indexOf('.');
  const whole = dot === -1 ? fixed : fixed.slice(0, dot);
  const rest = dot === -1 ? '' : fixed.slice(dot);
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const negative = value < 0 && Number(fixed) !== 0;
  return (negative ? '-' : '') + grouped + rest;
}

/** A value label: whole numbers stay whole, fractions keep up to two decimals. */
export function formatValue(value: number): string {
  if (Math.round(value) === value) return formatNumber(value, 0);
  const decimals = Math.abs(value) >= 100 ? 1 : 2;
  const text = formatNumber(value, decimals);
  return text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

/** An axis label. Large axes are shortened to k and M so the labels stay narrow. */
export function formatTick(value: number, ticks: Ticks): string {
  const top = Math.max(Math.abs(ticks.min), Math.abs(ticks.max));
  if (top >= 1e6) return trimZeros(formatNumber(value / 1e6, ticks.step >= 1e6 ? 0 : ticks.step >= 1e5 ? 1 : 2)) + (value === 0 ? '' : 'M');
  if (top >= 1e4) return trimZeros(formatNumber(value / 1e3, ticks.step >= 1e3 ? 0 : ticks.step >= 100 ? 1 : 2)) + (value === 0 ? '' : 'k');
  return formatNumber(value, ticks.decimals);
}

function trimZeros(text: string): string {
  return text.indexOf('.') === -1 ? text : text.replace(/0+$/, '').replace(/\.$/, '');
}
