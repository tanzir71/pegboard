// Charts that show how numbers are spread: scatter, bubble, histogram, box plot and heatmap.
import { add, anyCrosses, bar, barSize, Crowd, fitText, high, legend, low, noteCut, plot, text, textOn, textRect, textWidth, value, valueAxis, type Axis, type LegendItem, type Sheet } from './base';
import { assignColors, choiceColors, diverge, opposite, over, ramp } from './color';
import { writeTick, writeValue, type Unit } from './format';
import { heading, labelsOf, numbers, pick, places, plural, seriesFor, type Input } from './input';
import { columnCells, unitOf } from './table';
import { niceStep, niceTicks } from '../scale';
import type { Anchor, Baseline, Mark } from './scene';

/** A horizontal axis of numbers. The range in the settings belongs to the vertical one. */
function acrossAxis(s: Sheet, lo: number, hi: number, unit: Unit, title: string): Axis {
  let from = lo;
  const to = hi;
  if (from > 0 && from < to * 0.25) from = 0;
  let ticks = niceTicks(from, to, Math.max(2, Math.min(8, Math.round(s.box.w / (s.fs * 7)))));
  // Years are names more than amounts: 2,020 is never what is meant.
  const years = ticks.decimals === 0 && lo >= 1800 && hi <= 2200 && unit.before === '' && unit.after === '';
  if (years && ticks.step < 1) ticks = niceTicks(from, to, Math.max(1, Math.round(to - from)));
  return { ticks, write: years ? (v) => String(v) : (v) => writeTick(v, ticks, { ...s.o.format, style: 'auto', decimals: null }, unit), title };
}

const unitFor = (input: Input, slot: string): Unit => unitOf(input.table, input.roles[slot] || []);

interface Dot {
  row: number;
  x: number;
  y: number;
  size: number;
  group: number;
  name: string;
}

export function dots(s: Sheet, input: Input, sized: boolean): void {
  const { o, fs, ink } = s;
  const xs = numbers(input, 'x');
  const ys = numbers(input, 'y');
  const sizes = sized ? numbers(input, 'size') : xs.map(() => 1);
  const groupColumn = pick(input, 'group');
  const groupCells = groupColumn === null ? null : columnCells(input.table, groupColumn).map((c) => c.trim() || 'Other');
  const nameColumn = pick(input, 'label');
  const nameCells = nameColumn === null ? null : columnCells(input.table, nameColumn);
  const groups: string[] = [];
  const list: Dot[] = [];
  let left = 0;
  xs.forEach((x, row) => {
    const y = ys[row];
    const size = sizes[row];
    if (x === null || y === null || size === null || (sized && size <= 0)) {
      left++;
      return;
    }
    let group = 0;
    if (groupCells) {
      group = groups.indexOf(groupCells[row]);
      if (group === -1) group = groups.push(groupCells[row]) - 1;
    }
    list.push({ row, x, y, size, group, name: nameCells ? nameCells[row].trim() : '' });
  });
  if (left > 0) s.notes.push(`${plural(left, 'row')} without ${sized ? 'three numbers' : 'two numbers'} ${left === 1 ? 'was' : 'were'} left out.`);
  if (list.length === 0) return;
  const colors = assignColors(o.palette, Math.max(1, groups.length), o.theme);
  const items: LegendItem[] = groups.map((label, i) => ({ label, color: colors[i], shape: 'dot' }));
  if (sized) items.push({ label: `Bubble size: ${heading(input, 'size') || 'size'}`, color: ink.muted, shape: 'none' });
  if (groups.length > 1 || sized) legend(s, groups.length > 1 ? items : items.slice(-1), o.legend);

  const topSize = list.reduce((m, d) => Math.max(m, d.size), 0);
  const most = sized ? Math.min(o.pointSize, Math.min(s.box.w, s.box.h) * 0.3) / 2 : o.pointSize / 2;
  const radius = (d: Dot) => (sized ? Math.max(2.5, most * Math.sqrt(d.size / topSize)) : most);
  // Circles need room for themselves at the ends of both axes.
  const reach = (get: (d: Dot) => number, px: number): [number, number] => {
    let lo = low(list.map(get));
    let hi = high(list.map(get));
    const span = hi - lo || Math.abs(hi) || 1;
    const per = span / Math.max(1, px);
    lo = Math.min.apply(null, list.map((d) => get(d) - radius(d) * per * 1.15));
    hi = Math.max.apply(null, list.map((d) => get(d) + radius(d) * per * 1.15));
    return [low(list.map(get)) >= 0 ? Math.max(0, lo) : lo, hi];
  };
  const [x0, x1] = reach((d) => d.x, s.box.w * 0.85);
  const [y0, y1] = reach((d) => d.y, s.box.h * 0.75);
  const yUnit = unitFor(input, 'y');
  const xAxis = acrossAxis(s, x0, x1, unitFor(input, 'x'), o.titles ? heading(input, 'x') : '');
  const axis = valueAxis(s, y0, y1, false, s.box.h, o.titles ? heading(input, 'y') : '', yUnit);
  const p = plot(s, { value: axis, x: xAxis, right: sized ? 4 : 0 });
  noteCut(s, axis, list.map((d) => d.y));

  let trend: Array<{ x: number; y: number }> = [];
  if (o.trend && list.length > 2) {
    const n = list.length;
    const mx = list.reduce((m, d) => m + d.x, 0) / n;
    const my = list.reduce((m, d) => m + d.y, 0) / n;
    const sxx = list.reduce((m, d) => m + (d.x - mx) * (d.x - mx), 0);
    const sxy = list.reduce((m, d) => m + (d.x - mx) * (d.y - my), 0);
    if (sxx > 0) {
      const slope = sxy / sxx;
      const at = (x: number) => my + slope * (x - mx);
      // Cut the line where it leaves the plot, so it never runs over the labels.
      let a = low(list.map((d) => d.x));
      let b = high(list.map((d) => d.x));
      if (slope !== 0) {
        const cross = [axis.ticks.min, axis.ticks.max].map((y) => mx + (y - my) / slope).sort((q, r) => q - r);
        a = Math.max(a, cross[0]);
        b = Math.min(b, cross[1]);
      }
      if (b > a) {
        trend = [{ x: p.x(a), y: p.v(at(a)) }, { x: p.x(b), y: p.v(at(b)) }];
        add(s, 'Trend', [{ kind: 'line', name: 'Trend line', x1: trend[0].x, y1: trend[0].y, x2: trend[1].x, y2: trend[1].y, color: ink.muted, weight: 1.5, dash: [5, 4] }]);
      }
    }
  }

  const words: Mark[] = [];
  const crowd = new Crowd({ x: p.area.x, y: p.area.y - fs * 0.5, w: s.o.width - p.area.x - 2, h: p.area.h + fs * 0.5 });
  const placed = list.slice().sort((a, b) => b.size - a.size || a.row - b.row);
  const byGroup: Mark[][] = Array.from({ length: Math.max(1, groups.length) }, () => []);
  for (const d of placed) {
    const r = radius(d);
    byGroup[d.group].push({ kind: 'dot', name: d.name || groups[d.group] || 'Point', cx: p.x(d.x), cy: p.v(p.clip(d.y)), r, fill: colors[d.group], opacity: sized ? 0.82 : undefined, ring: ink.background });
    if (!sized || r < 12) crowd.block({ x: p.x(d.x) - r, y: p.v(p.clip(d.y)) - r, w: r * 2, h: r * 2 });
  }
  if (sized) {
    // One group with the large circles at the back, so that no small one is hidden.
    add(s, heading(input, 'size') || 'Bubbles', placed.map((d) => byGroup[d.group].shift() as Mark));
  } else groups.length > 1 ? groups.forEach((g, i) => add(s, g, byGroup[i])) : add(s, heading(input, 'y') || 'Points', byGroup[0]);

  if (o.values !== 'none' && nameCells) {
    let missed = 0;
    const wanted = o.values === 'key' ? placed.slice().sort((a, b) => b.y - a.y).slice(0, 5) : placed;
    const inside: Mark[] = [];
    for (const d of wanted) {
      if (d.name === '') continue;
      const r = radius(d);
      const cx = p.x(d.x);
      const cy = p.v(p.clip(d.y));
      if (sized && textWidth(d.name, fs) + 6 <= r * 2 * 0.92) {
        // A name inside its own bubble only has to stay clear of the other names.
        const box = textRect(d.name, fs, cx, cy, 'middle', 'middle');
        if (crowd.free(box) && !placed.some((q) => q !== d && q.size < d.size && Math.hypot(p.x(q.x) - cx, p.v(p.clip(q.y)) - cy) < radius(q) + textWidth(d.name, fs) / 2)) {
          crowd.block(box);
          inside.push(text(d.name, cx, cy, textOn(over(colors[d.group], ink.background, 0.82)), fs, 'middle', 'middle'));
          continue;
        }
      }
      const spots: Array<[number, number, Anchor, Baseline]> = [
        [cx + r + 4, cy, 'start', 'middle'],
        [cx, cy - r - 3, 'middle', 'bottom'],
        [cx, cy + r + 3, 'middle', 'top'],
        [cx - r - 4, cy, 'end', 'middle'],
      ];
      const name = fitText(d.name, fs, fs * 11);
      const free = spots.filter(([x, y, a, b]) => {
        const box = textRect(name, fs, x, y, a, b);
        if (anyCrosses([trend], box)) return false;
        // Clear of every other bubble as well as of the labels already set.
        return !placed.some((q) => {
          if (q === d) return false;
          const qx = p.x(q.x);
          const qy = p.v(p.clip(q.y));
          const nx = Math.max(box.x, Math.min(qx, box.x + box.w));
          const ny = Math.max(box.y, Math.min(qy, box.y + box.h));
          return Math.hypot(qx - nx, qy - ny) < radius(q);
        });
      });
      const hit = free.length > 0 ? crowd.take(free.map(([x, y, a, b]) => textRect(name, fs, x, y, a, b))) : -1;
      if (hit < 0) {
        missed++;
        continue;
      }
      const [x, y, a, b] = free[hit];
      words.push(text(name, x, y, ink.text, fs, a, b));
    }
    add(s, 'Names', inside.concat(words));
    if (missed > 0) s.hints.push(`${plural(missed, 'name')} did not fit and ${missed === 1 ? 'was' : 'were'} left out.`);
  }
  s.count = plural(list.length, sized ? 'bubble' : 'point');
}

/** The value below which a share of the sorted list lies, between two values when it falls there. */
export function quantile(sorted: ReadonlyArray<number>, share: number): number {
  if (sorted.length === 0) return 0;
  const at = (sorted.length - 1) * share;
  const i = Math.floor(at);
  const next = Math.min(sorted.length - 1, i + 1);
  return sorted[i] + (sorted[next] - sorted[i]) * (at - i);
}

export interface Bin {
  from: number;
  to: number;
  count: number;
}

/** Equal bins on round numbers. `wanted` 0 picks how many from how the values spread (Freedman and Diaconis). */
export function binsOf(values: ReadonlyArray<number>, wanted: number): Bin[] {
  if (values.length === 0) return [];
  const sorted = values.slice().sort((a, b) => a - b);
  const lo = sorted[0];
  const hi = sorted[sorted.length - 1];
  if (lo === hi) return [{ from: lo - 0.5, to: lo + 0.5, count: values.length }];
  let count = wanted;
  if (!(count > 0)) {
    const width = (2 * (quantile(sorted, 0.75) - quantile(sorted, 0.25))) / Math.cbrt(sorted.length);
    count = width > 0 ? Math.ceil((hi - lo) / width) : Math.ceil(Math.log2(sorted.length) + 1);
    count = Math.max(4, Math.min(30, count));
  }
  const step = wanted > 0 ? closest(hi - lo, wanted) : niceStep(hi - lo, count);
  const start = Math.floor(lo / step + 1e-9) * step;
  const total = Math.max(1, Math.ceil((hi - start) / step + 1e-9));
  const bins: Bin[] = [];
  const clean = (v: number) => Number(v.toPrecision(12));
  for (let i = 0; i < total; i++) bins.push({ from: clean(start + i * step), to: clean(start + (i + 1) * step), count: 0 });
  // A value on an edge belongs to the bin above it, except at the very end.
  for (const v of sorted) bins[Math.min(total - 1, Math.max(0, Math.floor((v - start) / step + 1e-9)))].count++;
  return bins;
}

/** The round step that gives the number of bins nearest to the one asked for. */
function closest(span: number, wanted: number): number {
  const power = Math.pow(10, Math.floor(Math.log10(span / wanted)));
  let best = power;
  let off = Infinity;
  for (const n of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 15, 20]) {
    const d = Math.abs(span / (n * power) - wanted);
    if (d < off) {
      off = d;
      best = n * power;
    }
  }
  return best;
}

export function histogram(s: Sheet, input: Input): void {
  const { o, fs, ink } = s;
  const values = numbers(input, 'values').filter((v) => v !== null) as number[];
  const bins = binsOf(values, o.bins);
  if (bins.length === 0) return;
  const unit = unitFor(input, 'values');
  const step = bins[0].to - bins[0].from;
  const decimals = Math.max(0, Math.min(6, String(Number(step.toPrecision(6))).split('.')[1] ? String(Number(step.toPrecision(6))).split('.')[1].length : 0));
  const edges = bins.map((b) => b.from).concat([bins[bins.length - 1].to]);
  const ticks = { min: edges[0], max: edges[edges.length - 1], step, decimals, values: edges };
  const across: Axis = { ticks, write: (v) => writeTick(v, ticks, { ...o.format, decimals: null }, unit), title: o.titles ? heading(input, 'values') : '' };
  const counts = bins.map((b) => b.count);
  const plain = { ...s, o: { ...o, min: null, max: null, step: null, format: { ...o.format, style: 'full' as const, decimals: 0 } } };
  const top = high(counts);
  // Counts are whole, so an axis of 0, 0.5, 1 makes no sense.
  const axis = valueAxis(plain, 0, top, true, Math.min(s.box.h, top * fs * 4.4), o.titles ? 'Count' : '', { before: '', after: '' });
  const p = plot(s, { value: axis, x: { ...across, ticks }, head: o.values === 'none' ? undefined : { value: top, px: fs * 1.15 + 5 } });
  // Lines down the plot would only repeat the edges of the bars.
  const grid = s.groups.filter((g) => g.name === 'Gridlines')[0];
  if (grid) grid.marks = grid.marks.filter((m) => m.kind !== 'line' || m.x1 !== m.x2);
  const color = choiceColors(o.palette, o.theme)[0];
  const marks: Mark[] = [];
  const labels: Mark[] = [];
  const base = p.v(0);
  bins.forEach((b) => {
    const a = p.x(b.from);
    const c = p.x(b.to);
    if (b.count === 0) return;
    const size = Math.max(1, c - a - (c - a > 6 ? 2 : c - a > 3 ? 1 : 0));
    marks.push(bar(s, false, (a + c) / 2, size, base, p.v(b.count), color, `${across.write(b.from)} to ${across.write(b.to)}`));
    if (o.values === 'none' || (o.values === 'key' && b.count !== top)) return;
    if (textWidth(String(b.count), fs) <= c - a) labels.push(text(String(b.count), (a + c) / 2, p.v(b.count) - 4, ink.text, fs, 'middle', 'bottom'));
  });
  add(s, 'Bins', marks);
  add(s, 'Numbers', labels);
  s.count = `${plural(values.length, 'value')} in ${plural(bins.length, 'bin')}`;
}

export interface BoxStats {
  low: number;
  q1: number;
  median: number;
  q3: number;
  high: number;
  outliers: number[];
}

/** Quartiles, whiskers that end at the last value within 1.5 times the box, and everything beyond as outliers (Tukey). */
export function boxStats(values: ReadonlyArray<number>): BoxStats | null {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const reach = 1.5 * (q3 - q1);
  const inside = sorted.filter((v) => v >= q1 - reach && v <= q3 + reach);
  return { low: Math.min(q1, inside[0]), q1, median: quantile(sorted, 0.5), q3, high: Math.max(q3, inside[inside.length - 1]), outliers: sorted.filter((v) => v < q1 - reach || v > q3 + reach) };
}

export function boxes(s: Sheet, input: Input): void {
  const { o, ink } = s;
  const horizontal = o.horizontal;
  const series = seriesFor(input);
  const groupColumn = pick(input, 'group');
  let sets: Array<{ name: string; values: number[]; at: number }> = [];
  const clean = (list: Array<number | null>) => list.filter((v) => v !== null) as number[];
  if (groupColumn !== null && series.length === 1) {
    const cells = columnCells(input.table, groupColumn).map((c) => c.trim() || 'Other');
    const names: string[] = [];
    cells.forEach((c) => names.indexOf(c) === -1 && names.push(c));
    sets = names.slice(0, 24).map((name) => ({ name, values: clean(series[0].values.filter((_, i) => cells[i] === name)), at: 0 }));
  } else {
    const at = places(input, series);
    sets = series.map((q, i) => ({ name: q.name, values: clean(q.values), at: at[i] }));
  }
  sets = sets.filter((q) => q.values.length > 0);
  const stats = sets.map((q) => boxStats(q.values) as BoxStats);
  const thin = sets.filter((q) => q.values.length < 5).length;
  if (thin > 0) s.notes.push(`${plural(thin, 'box', 'boxes')} ${thin === 1 ? 'rests' : 'rest'} on fewer than five values, which says little about a spread.`);
  const ends = stats.reduce<number[]>((l, q) => l.concat([q.low, q.high], q.outliers), []);
  const title = o.titles && series.length === 1 ? heading(input, 'values') : '';
  const axis = valueAxis(s, low(ends), high(ends), false, horizontal ? s.box.w * 0.55 : s.box.h, title);
  const p = plot(s, { horizontal, value: axis, labels: sets.map((q) => q.name), hideZeroLine: true });
  if (horizontal && axis.ticks.min > 0) {
    // The boxes do not grow from an axis, so there is none to stand on.
    const line = s.top.filter((g) => g.name === 'Axis')[0];
    if (line) line.marks = [];
  }
  noteCut(s, axis, ends);
  const color = choiceColors(o.palette, o.theme)[0];
  const size = barSize(o, p.step, 56);
  const v = (q: number) => p.v(p.clip(q));
  const line = (name: string, a: number, b: number, m0: number, m1: number, weight: number, c = color): Mark => (horizontal ? { kind: 'line', name, x1: a, y1: m0, x2: b, y2: m1, color: c, weight } : { kind: 'line', name, x1: m0, y1: a, x2: m1, y2: b, color: c, weight });
  sets.forEach((q, i) => {
    const t = stats[i];
    const mid = p.c(i);
    const cap = size * 0.22;
    const marks: Mark[] = [line('Lower whisker', v(t.low), v(t.q1), mid, mid, 1.5), line('Upper whisker', v(t.q3), v(t.high), mid, mid, 1.5), line('Lowest', v(t.low), v(t.low), mid - cap, mid + cap, 1.5), line('Highest', v(t.high), v(t.high), mid - cap, mid + cap, 1.5)];
    marks.push(bar(s, horizontal, mid, size, v(t.q1), v(t.q3), ramp(color, 0.32, o.theme), 'Middle half', 'both'));
    marks.push(line('Median', v(t.median), v(t.median), mid - size / 2, mid + size / 2, 2, o.theme === 'light' ? ramp(color, 1, 'light') : ramp(color, 1, 'dark')));
    for (const out of t.outliers) marks.push({ kind: 'dot', name: 'Outlier', cx: horizontal ? v(out) : mid, cy: horizontal ? mid : v(out), r: 3, fill: color, ring: ink.background });
    add(s, q.name, marks);
  });
  s.count = `${plural(sets.length, 'box', 'boxes')}, ${plural(sets.reduce((m, q) => m + q.values.length, 0), 'value')}`;
}

export function heatmap(s: Sheet, input: Input): void {
  const { o, fs, ink } = s;
  const names = labelsOf(input);
  const series = seriesFor(input);
  const all = series.reduce<Array<number | null>>((l, q) => l.concat(q.values), []);
  const lo = low(all);
  const hi = high(all);
  const palette = choiceColors(o.palette, o.theme);
  const split = lo < 0 && hi > 0;
  const far = Math.max(Math.abs(lo), Math.abs(hi));
  const other = opposite(palette);
  // A value that can be below zero gets a middle; anything else runs from little to a lot of one hue.
  const shade = (v: number) => (split ? diverge(other, palette[0], v / far, o.theme) : ramp(palette[0], hi === lo ? 0.6 : (v - lo) / (hi - lo), o.theme));
  if (o.legend !== 'none') {
    const row = Math.round(fs * 1.65);
    const y = o.legend === 'bottom' ? s.box.y + s.box.h - row / 2 : s.box.y + row / 2;
    const cells = 9;
    const w = Math.max(5, Math.round(fs * 1.1));
    const from = split ? -far : lo;
    const to = split ? far : hi;
    const first = value(s, from);
    const x0 = s.box.x + textWidth(first, fs) + 6;
    const marks: Mark[] = [text(first, s.box.x, y, ink.muted, fs, 'start', 'middle')];
    for (let i = 0; i < cells; i++) marks.push({ kind: 'rect', name: 'Step', x: x0 + i * w, y: y - fs * 0.45, w, h: fs * 0.9, fill: shade(from + ((to - from) * i) / (cells - 1)) });
    marks.push(text(value(s, to), x0 + cells * w + 6, y, ink.muted, fs, 'start', 'middle'));
    s.top.push({ name: 'Legend', marks });
    s.box = { x: s.box.x, y: o.legend === 'bottom' ? s.box.y : s.box.y + row + fs * 0.7, w: s.box.w, h: Math.max(1, s.box.h - row - fs * 0.7) };
  }
  const box = s.box;
  const cap = Math.min(box.w * 0.3, fs * 13);
  const rowNames = names.map((n) => fitText(n, fs, cap));
  const left = rowNames.reduce((m, n) => Math.max(m, textWidth(n, fs)), 0) + fs * 0.8;
  const head = fs * 2;
  const gap = 2;
  const w = (box.w - left + gap) / Math.max(1, series.length);
  const h = (box.h - head + gap) / Math.max(1, names.length);
  const cells: Mark[] = [];
  const words: Mark[] = [];
  const labels: Mark[] = [];
  let skipped = 0;
  const heads = series.map((q) => q.name);
  const widest = heads.reduce((m, t) => Math.max(m, textWidth(t, fs)), 0);
  const every = widest + 4 <= w ? 1 : Math.ceil((Math.min(widest, fs * 5) + 6) / w);
  heads.forEach((t, j) => {
    if (j % every === 0) labels.push(text(fitText(t, fs, Math.max(w * every - 4, fs * 1.5)), box.x + left + j * w + (w - gap) / 2, box.y + head - fs * 0.6, ink.muted, fs, 'middle', 'bottom'));
  });
  const thin = Math.max(1, Math.ceil((fs * 1.15) / h));
  rowNames.forEach((t, i) => {
    if (i % thin === 0) labels.push(text(t, box.x + left - fs * 0.8, box.y + head + i * h + (h - gap) / 2, ink.muted, fs, 'end', 'middle'));
  });
  names.forEach((name, i) => {
    series.forEach((q, j) => {
      const v = q.values[i];
      if (v === null) return;
      const x = box.x + left + j * w;
      const y = box.y + head + i * h;
      const fill = shade(v);
      const r = Math.min(o.radius, (w - gap) / 2, (h - gap) / 2);
      cells.push({ kind: 'rect', name: `${name}, ${q.name}`, x, y, w: Math.max(0.5, w - gap), h: Math.max(0.5, h - gap), fill, r: [r, r, r, r] });
      if (o.values === 'none') return;
      if (o.values === 'key' && v !== lo && v !== hi) return;
      const word = writeValue(v, o.format, s.unit);
      if (textWidth(word, fs) + 4 <= w - gap && fs * 1.2 <= h - gap) words.push(text(word, x + (w - gap) / 2, y + (h - gap) / 2, textOn(fill), fs, 'middle', 'middle'));
      else skipped++;
    });
  });
  add(s, 'Cells', cells);
  add(s, 'Labels', labels);
  add(s, 'Numbers', words);
  if (skipped > 0) s.hints.push('The cells are too small for some of the numbers.');
  const empty = all.filter((v) => v === null).length;
  if (empty > 0) s.hints.push(`${plural(empty, 'empty cell')} ${empty === 1 ? 'stays' : 'stay'} blank.`);
  s.count = plural(cells.length, 'cell');
}
