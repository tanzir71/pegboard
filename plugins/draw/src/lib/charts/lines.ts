// Charts that run along a sequence: line, smooth, step, area, stacked area, sparkline and candlestick.
import { add, anyCrosses, bar, barSize, Crowd, fitText, high, isSequence, legend, low, noteCut, plot, seriesColors, spread, straight, text, textRect, textWidth, value, valueAxis, type LegendItem, type Plot, type Sheet } from './base';
import { choiceColors, opposite } from './color';
import { writeValue } from './format';
import { heading, labelsOf, numbers, places, plural, seriesFor, type Input, type Series } from './input';
import { unitOf } from './table';
import { splinePath, type Cubic, type Point } from '../geometry';
import type { Mark } from './scene';

export type Curve = 'straight' | 'smooth' | 'step';

/** How strongly an area is tinted under its line. */
export const WASH = 0.12;

/** Runs of points without a gap in between. */
function runs(points: ReadonlyArray<Point | null>): Array<Array<{ p: Point; i: number }>> {
  const out: Array<Array<{ p: Point; i: number }>> = [];
  let run: Array<{ p: Point; i: number }> = [];
  points.forEach((p, i) => {
    if (p) run.push({ p, i });
    else if (run.length > 0) {
      out.push(run);
      run = [];
    }
  });
  if (run.length > 0) out.push(run);
  return out;
}

/** A smooth curve that never rises above or falls below the points it joins (Fritsch and Carlson's monotone cubic). */
export function monotone(points: ReadonlyArray<Point>): Cubic[] {
  const n = points.length;
  if (n < 2) return [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) slope.push((points[i + 1].y - points[i].y) / (points[i + 1].x - points[i].x || 1e-9));
  const tangent: number[] = [slope[0]];
  for (let i = 1; i < n - 1; i++) tangent.push(slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2);
  tangent.push(slope[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
      continue;
    }
    const a = tangent[i] / slope[i];
    const b = tangent[i + 1] / slope[i];
    const size = a * a + b * b;
    if (size > 9) {
      const t = 3 / Math.sqrt(size);
      tangent[i] = t * a * slope[i];
      tangent[i + 1] = t * b * slope[i];
    }
  }
  const out: Cubic[] = [];
  for (let i = 0; i < n - 1; i++) {
    const third = (points[i + 1].x - points[i].x) / 3;
    out.push({ c1: { x: points[i].x + third, y: points[i].y + tangent[i] * third }, c2: { x: points[i + 1].x - third, y: points[i + 1].y - tangent[i + 1] * third }, to: points[i + 1] });
  }
  return out;
}

/** Each value holds until the next one, as a price or a rate does. */
function stepped(points: ReadonlyArray<Point>): Point[] {
  const out: Point[] = [];
  points.forEach((p, i) => {
    if (i > 0) out.push({ x: p.x, y: points[i - 1].y });
    out.push(p);
  });
  return out;
}

export function curvePath(points: ReadonlyArray<Point>, curve: Curve): string {
  if (curve === 'smooth' && points.length > 2) return splinePath({ start: points[0], curves: monotone(points) }, false);
  return straight(curve === 'step' ? stepped(points) : points);
}

/** The shape between two curves, the lower one walked backwards. */
function between(upper: ReadonlyArray<Point>, lower: ReadonlyArray<Point>, curve: Curve): string {
  const back = lower.slice().reverse();
  const down = curve === 'smooth' && back.length > 2 ? splinePath({ start: back[0], curves: monotone(back.map((p) => ({ x: -p.x, y: p.y }))).map((c) => ({ c1: { x: -c.c1.x, y: c.c1.y }, c2: { x: -c.c2.x, y: c.c2.y }, to: { x: -c.to.x, y: c.to.y } })) }, false) : straight(curve === 'step' ? stepped(lower).reverse() : back);
  return `${curvePath(upper, curve)} L ${down.slice(2)} Z`;
}

/** The line of one series, with a dot where it stands alone and, when asked, on every point. */
export function lineMarks(s: Sheet, points: ReadonlyArray<Point | null>, color: string, curve: Curve, names: ReadonlyArray<string>, dots: boolean): Mark[] {
  const { o, ink } = s;
  const marks: Mark[] = [];
  const list = runs(points);
  for (const run of list) if (run.length > 1) marks.push({ kind: 'path', name: 'Line', d: curvePath(run.map((q) => q.p), curve), stroke: color, weight: o.stroke });
  for (const run of list) {
    if (!dots && run.length > 1) continue;
    for (const q of run) marks.push({ kind: 'dot', name: names[q.i] || 'Point', cx: q.p.x, cy: q.p.y, r: o.pointSize / 2, fill: color, ring: ink.background });
  }
  return marks;
}

const legendOf = (series: ReadonlyArray<Series>, colors: ReadonlyArray<string>, shape: LegendItem['shape']): LegendItem[] => series.map((q, i) => ({ label: q.name, color: colors[i], shape }));

const lastIndex = (values: ReadonlyArray<number | null>): number => values.reduce<number>((m, v, i) => (v === null ? m : i), -1);

/** Names at the end of the lines, when they are asked for and there is room to keep them apart. */
function endNames(s: Sheet, series: ReadonlyArray<Series>, shape: LegendItem['shape'], colors: ReadonlyArray<string>, withValue: boolean): { width: number; names: string[] } | null {
  const { o, fs, box } = s;
  if (o.legend !== 'direct') {
    if (series.length > 1) legend(s, legendOf(series, colors, shape), o.legend);
    return null;
  }
  if (series.length < 2 && !withValue) return null;
  const numbers_ = series.map((q) => (withValue ? value(s, q.values[lastIndex(q.values)] || 0) : ''));
  const wide = numbers_.reduce((m, t) => Math.max(m, textWidth(t, fs, 500)), 0);
  const cap = Math.min(box.w * 0.3, fs * 14) - (withValue && series.length > 1 ? wide + 6 : 0);
  if (series.length > 1 && (series.length * fs * 1.25 > box.h * 0.8 || cap < fs * 3)) {
    legend(s, legendOf(series, colors, shape), 'top');
    s.hints.push('The names do not fit beside the lines, so they are above the chart.');
    return null;
  }
  const names = series.map((q) => (series.length > 1 ? fitText(q.name, fs, cap) : ''));
  const width = names.reduce((m, n, i) => Math.max(m, textWidth(n, fs) + (withValue ? (n === '' ? 0 : 6) + textWidth(numbers_[i], fs, 500) : 0)), 0);
  return { width: width + 10 + o.pointSize / 2, names };
}

export function lines(s: Sheet, input: Input, curve: Curve, filled: boolean): void {
  const { o, fs, ink } = s;
  const names = labelsOf(input);
  const series = seriesFor(input);
  const colors = seriesColors(s, places(input, series));
  const withValue = o.values === 'key';
  const ends = endNames(s, series, 'line', colors, withValue);
  const all = series.reduce<Array<number | null>>((l, q) => l.concat(q.values), []);
  const axis = valueAxis(s, low(all), high(all), filled, s.box.h, o.titles && series.length === 1 ? heading(input, 'values') : '');
  const p = plot(s, { value: axis, labels: names, sequence: isSequence(names), edges: true, hideZeroLine: axis.ticks.min > 0 && !filled && o.grid, right: ends ? ends.width : undefined, head: o.values === 'all' ? { value: high(all), px: fs * 1.6 + o.pointSize / 2 } : { value: high(all), px: o.stroke } });
  noteCut(s, axis, all);
  const at = (v: number | null, i: number): Point | null => (v === null ? null : { x: p.c(i), y: p.v(p.clip(v)) });
  const base = p.v(p.clip(0));
  if (filled) {
    // The largest series goes to the back, so a smaller one is not hidden under it.
    series.forEach((q, j) => {
      const marks: Mark[] = runs(q.values.map(at))
        .filter((run) => run.length > 1)
        .map((run) => ({ kind: 'path', name: 'Area', d: between(run.map((e) => e.p), run.map((e) => ({ x: e.p.x, y: base })), curve), fill: colors[j], opacity: series.length > 1 ? WASH : WASH * 1.3 }));
      if (marks.length > 0) add(s, `${q.name} area`, marks);
    });
  }
  const crowd = new Crowd({ x: 0, y: 0, w: o.width, h: p.area.y + p.area.h });
  const packed = names.length > 1 && p.area.w / (names.length - 1) < o.pointSize * 1.3;
  if (o.points && packed) s.hints.push('The points are too close together to draw a dot on each one.');
  series.forEach((q, j) => add(s, q.name, lineMarks(s, q.values.map(at), colors[j], curve, names, o.points && !packed)));

  const words: Mark[] = [];
  if (ends) {
    const last = series.map((q) => lastIndex(q.values));
    const wanted = series.map((q, j) => (last[j] < 0 ? p.area.y : (at(q.values[last[j]], last[j]) as Point).y));
    const y = spread(wanted, fs * 1.3, p.area.y, p.area.y + p.area.h);
    const tips: Mark[] = [];
    series.forEach((q, j) => {
      if (last[j] < 0) return;
      const tip = at(q.values[last[j]], last[j]) as Point;
      if (!o.points) tips.push({ kind: 'dot', name: `${q.name} end`, cx: tip.x, cy: tip.y, r: Math.max(3, o.stroke * 1.5), fill: colors[j], ring: ink.background });
      const x = p.area.x + p.area.w + 6 + o.pointSize / 2;
      // A name that had to move away from its line is joined to it again.
      if (Math.abs(y[j] - tip.y) > fs * 0.75) tips.unshift({ kind: 'line', name: `${q.name} link`, x1: tip.x + 4, y1: tip.y, x2: x - 2, y2: y[j], color: ink.axis, weight: 1 });
      if (ends.names[j] !== '') words.push(text(ends.names[j], x, y[j], ink.text, fs, 'start', 'middle'));
      if (withValue) words.push(text(value(s, q.values[last[j]] as number), x + (ends.names[j] === '' ? 0 : textWidth(ends.names[j], fs) + 6), y[j], ink.text, fs, 'start', 'middle', 500));
    });
    add(s, 'Line ends', tips);
    add(s, 'Names', words);
  }
  if (o.values === 'all' || (withValue && !ends)) {
    const labels: Mark[] = [];
    const paths = series.map((q) => (curve === 'step' ? stepped(q.values.map(at).filter((v) => v !== null) as Point[]) : q.values.map(at)));
    let missed = 0;
    // Dots first, so that a label never covers one.
    series.forEach((q) => q.values.forEach((v, i) => {
      const pt = at(v, i);
      if (pt) crowd.block({ x: pt.x - 3, y: pt.y - 3, w: 6, h: 6 });
    }));
    series.forEach((q) => {
      const end = lastIndex(q.values);
      q.values.forEach((v, i) => {
        const pt = at(v, i);
        if (!pt || (withValue && i !== end)) return;
        const word = value(s, v as number);
        const off = (o.points ? o.pointSize / 2 : o.stroke) + 4;
        // Above a peak, below a dip, so the label stays off the line itself.
        const dip = i > 0 && i < q.values.length - 1 && (q.values[i - 1] || 0) > (v as number) && (q.values[i + 1] || 0) > (v as number);
        const half = textWidth(word, fs) / 2;
        // At either end the number leans inward, away from the axis and the edge of the sheet.
        const anchor = o.axis && i === 0 && names.length > 1 ? 'start' : pt.x + half > o.width - 2 ? 'end' : 'middle';
        const x = anchor === 'start' ? pt.x - Math.min(half, 4) : anchor === 'end' ? pt.x + 4 : pt.x;
        const above = textRect(word, fs, x, pt.y - off, anchor, 'bottom');
        const below = textRect(word, fs, x, pt.y + off, anchor, 'top');
        const places_ = (dip ? [below, above] : [above, below]).filter((r) => !anyCrosses(paths, r));
        const hit = places_.length === 0 ? -1 : crowd.take(places_);
        if (hit < 0) {
          missed++;
          return;
        }
        const up = places_[hit] === above;
        labels.push(text(word, x, pt.y + (up ? -off : off), ink.text, fs, anchor, up ? 'bottom' : 'top'));
      });
    });
    add(s, 'Numbers', labels);
    if (missed > 0) s.hints.push(`${plural(missed, 'number')} did not fit and ${missed === 1 ? 'was' : 'were'} left out.`);
  }
  const points = all.filter((v) => v !== null).length;
  s.count = series.length > 1 ? `${plural(series.length, 'line')}, ${plural(points, 'point')}` : plural(points, 'point');
}

export function stackedArea(s: Sheet, input: Input): void {
  const { o, fs, ink } = s;
  const names = labelsOf(input);
  const series = seriesFor(input);
  const colors = seriesColors(s, places(input, series));
  const all = series.reduce<Array<number | null>>((l, q) => l.concat(q.values), []);
  if (all.some((v) => v !== null && v < 0)) s.notes.push('Values below zero cannot be stacked as areas and count as zero.');
  if (all.some((v) => v === null)) s.notes.push('Empty cells count as zero in a stack.');
  const ends = endNames(s, series, 'square', colors, false);
  const totals = names.map((_, i) => series.reduce((sum, q) => sum + Math.max(0, q.values[i] || 0), 0));
  const axis = valueAxis(s, 0, high(totals), true, s.box.h, o.titles && series.length === 1 ? heading(input, 'values') : '');
  const p: Plot = plot(s, { value: axis, labels: names, sequence: isSequence(names), edges: true, right: ends ? ends.width : undefined });
  noteCut(s, axis, totals);
  const run = names.map(() => 0);
  const middle: number[] = [];
  const thick: number[] = [];
  const n = names.length;
  series.forEach((q, j) => {
    const lower = names.map((_, i) => ({ x: p.c(i), y: p.v(p.clip(run[i])) }));
    q.values.forEach((v, i) => {
      run[i] += Math.max(0, v || 0);
    });
    const upper = names.map((_, i) => ({ x: p.c(i), y: p.v(p.clip(run[i])) }));
    // A thin gap between layers, narrower where a layer itself is thin.
    if (j > 0) lower.forEach((pt, i) => (pt.y -= Math.min(1.5, Math.max(0, pt.y - upper[i].y) * 0.5)));
    middle.push(n > 0 ? (lower[n - 1].y + upper[n - 1].y) / 2 : 0);
    thick.push(n > 0 ? lower[n - 1].y - upper[n - 1].y : 0);
    if (n > 1) add(s, q.name, [{ kind: 'path', name: 'Area', d: between(upper, lower, 'straight'), fill: colors[j] }]);
  });
  if (ends) {
    const y = spread(middle, fs * 1.3, p.area.y, p.area.y + p.area.h - fs * 0.3);
    const words: Mark[] = [];
    const links: Mark[] = [];
    series.forEach((_, j) => {
      const x = p.area.x + p.area.w;
      if (Math.abs(y[j] - middle[j]) > Math.max(fs * 0.6, thick[j] / 2)) links.push({ kind: 'line', name: 'Link', x1: x + 1, y1: middle[j], x2: x + 6 + o.pointSize / 2 - 1, y2: y[j], color: ink.axis, weight: 1 });
      if (ends.names[j] !== '') words.push(text(ends.names[j], x + 6 + o.pointSize / 2, y[j], ink.text, fs, 'start', 'middle'));
    });
    add(s, 'Links', links);
    add(s, 'Names', words);
  }
  s.count = plural(series.length, 'layer');
}

export function sparkline(s: Sheet, input: Input): void {
  const { o, fs, ink, box } = s;
  const series = seriesFor(input).filter((q) => q.values.some((v) => v !== null));
  const colors = seriesColors(s, places(input, series));
  const single = series.length === 1;
  const gap = Math.round(fs * 1.2);
  const names = series.map((q) => (single && !(input.table.head[q.column] || '').trim() ? '' : fitText(q.name, fs, box.w * 0.3)));
  const left = names.reduce((m, n) => Math.max(m, textWidth(n, fs)), 0);
  const words = series.map((q) => writeValue(q.values[lastIndex(q.values)] as number, o.format, unitOf(input.table, [q.column])));
  const change = series.map((q) => {
    const first = q.values.filter((v) => v !== null)[0] as number;
    const last = q.values[lastIndex(q.values)] as number;
    if (!first) return '';
    const by = ((last - first) / Math.abs(first)) * 100;
    return `${by > 0 ? '+' : by < 0 ? '\u2212' : ''}${Math.abs(by).toFixed(Math.abs(by) < 10 ? 1 : 0)}%`;
  });
  const numbersWide = o.values === 'none' ? 0 : words.reduce((m, w) => Math.max(m, textWidth(w, fs, 500)), 0);
  const changeWide = o.values === 'all' ? change.reduce((m, w) => Math.max(m, textWidth(w, fs)), 0) + gap * 0.7 : 0;
  const x0 = box.x + (left > 0 ? left + gap : 2);
  const x1 = box.x + box.w - (numbersWide > 0 ? numbersWide + changeWide + gap : 4);
  const row = box.h / Math.max(1, series.length);
  const labels: Mark[] = [];
  series.forEach((q, j) => {
    const top = box.y + row * j + Math.min(row * 0.18, 14) + 2;
    const bottom = box.y + row * (j + 1) - Math.min(row * 0.18, 14) - 2;
    const lo = low(q.values);
    const hi = high(q.values);
    const n = q.values.length;
    const pt = (v: number | null, i: number): Point | null => (v === null ? null : { x: n > 1 ? x0 + ((x1 - x0) * i) / (n - 1) : (x0 + x1) / 2, y: hi === lo ? (top + bottom) / 2 : bottom - ((v - lo) / (hi - lo)) * (bottom - top) });
    const marks: Mark[] = lineMarks(s, q.values.map(pt), colors[j], 'straight', input.table.rows.map((_, i) => String(i + 1)), false);
    const end = lastIndex(q.values);
    const tip = pt(q.values[end], end) as Point;
    if (o.points) marks.push({ kind: 'dot', name: 'Last', cx: tip.x, cy: tip.y, r: Math.max(3, o.stroke * 1.6), fill: colors[j], ring: ink.background });
    add(s, q.name, marks);
    const mid = (top + bottom) / 2;
    if (names[j] !== '') labels.push(text(names[j], box.x, mid, ink.text, fs, 'start', 'middle'));
    if (o.values !== 'none') labels.push(text(words[j], box.x + box.w - changeWide, mid, ink.text, fs, 'end', 'middle', 500));
    if (o.values === 'all') labels.push(text(change[j], box.x + box.w, mid, ink.muted, fs, 'end', 'middle'));
  });
  add(s, 'Labels', labels);
  s.count = plural(series.length, 'line');
}

export function candlestick(s: Sheet, input: Input): void {
  const { o } = s;
  const labels = labelsOf(input);
  const open = numbers(input, 'open');
  const top = numbers(input, 'high');
  const bottom = numbers(input, 'low');
  const close = numbers(input, 'close');
  const rows = labels.map((_, i) => i).filter((i) => open[i] !== null && top[i] !== null && bottom[i] !== null && close[i] !== null);
  if (rows.length < labels.length) s.notes.push(`${plural(labels.length - rows.length, 'row')} without all four prices ${labels.length - rows.length === 1 ? 'was' : 'were'} left out.`);
  const palette = choiceColors(o.palette, o.theme);
  const up = palette[0];
  const down = o.palette.kind === 'one' ? opposite(palette) : palette[1] || opposite(palette);
  legend(s, [{ label: 'Up', color: up }, { label: 'Down', color: down }], o.legend);
  const lows = rows.map((i) => Math.min(bottom[i] as number, open[i] as number, close[i] as number));
  const highs = rows.map((i) => Math.max(top[i] as number, open[i] as number, close[i] as number));
  const axis = valueAxis(s, low(lows), high(highs), false, s.box.h);
  const names = rows.map((i) => labels[i]);
  const p = plot(s, { value: axis, labels: names, sequence: true, hideZeroLine: true });
  noteCut(s, axis, lows.concat(highs));
  const size = barSize(o, p.step, 18);
  const wicks: Mark[] = [];
  const bodies: Mark[] = [];
  rows.forEach((i, k) => {
    const rise = (close[i] as number) >= (open[i] as number);
    const color = rise ? up : down;
    const x = p.c(k);
    wicks.push({ kind: 'line', name: `${labels[i]} range`, x1: x, y1: p.v(p.clip(highs[k])), x2: x, y2: p.v(p.clip(lows[k])), color, weight: Math.min(1.5, size / 3) });
    const a = p.v(p.clip(open[i] as number));
    const b = p.v(p.clip(close[i] as number));
    bodies.push({ ...bar(s, false, x, size, a, Math.abs(a - b) < 1 ? a - 1 : b, color, labels[i], 'both') });
  });
  add(s, 'Ranges', wicks);
  add(s, 'Open to close', bodies);
  s.count = plural(rows.length, 'candle');
}

