// Round charts and the treemap: pie, donut, half donut, gauge, polar area and radar.
import { add, fitText, high, legend, pullLegend, low, MAX_COLORS, noteCut, pickOut, seriesColors, sortRows, spread, straight, text, textOn, textWidth, value, valueAxis, type LegendItem, type Sheet } from './base';
import { assignColors, choiceColors, over, paletteSize, ramp } from './color';
import { writeShare } from './format';
import { heading, labelsOf, numbers, places, plural, rowsOf, seriesFor, type Input } from './input';
import { wrapText } from '../textMetrics';
import { columnCells } from './table';
import type { Point, Rect } from '../geometry';
import type { Mark } from './scene';

const TURN = Math.PI * 2;

interface Slice {
  label: string;
  value: number;
  color: string;
}

/** Rows as slices: only what is above zero, and no more of them than the eye can tell apart. */
function slicesOf(s: Sheet, input: Input): Slice[] {
  const { o, ink } = s;
  const all = rowsOf(input);
  const negative = all.filter((r) => r.value < 0).length;
  if (negative > 0) s.notes.push(`${plural(negative, 'value')} below zero cannot be part of a whole and ${negative === 1 ? 'was' : 'were'} left out.`);
  const rows = all.filter((r) => r.value > 0);
  const most = Math.min(MAX_COLORS, Math.max(2, paletteSize(o.palette)));
  let kept = rows;
  let rest = 0;
  let folded = 0;
  if (rows.length > most) {
    const big = rows.slice().sort((a, b) => b.value - a.value || a.row - b.row).slice(0, most - 1);
    kept = rows.filter((r) => big.indexOf(r) !== -1);
    folded = rows.length - kept.length;
    rest = rows.reduce((sum, r) => sum + r.value, 0) - kept.reduce((sum, r) => sum + r.value, 0);
    s.hints.push(`The ${folded} smallest are added up as Other, because more than ${most} colours are hard to tell apart.`);
  }
  // Colours go by the order of the table, so sorting the slices does not repaint them.
  const colors = assignColors(o.palette, kept.length, o.theme);
  const slices = kept.map((r, i) => ({ label: r.label, value: r.value, color: pickOut(s, r.label, colors[i]) }));
  const sorted = sortRows(o.sort, slices.map((q) => q.label), (i) => slices[i].value).map((i) => slices[i]);
  // Steps of one colour say something about order, so those do follow the order on the chart.
  if (o.palette.kind === 'one') sorted.forEach((q, i) => (q.color = pickOut(s, q.label, colors[i])));
  if (rest > 0) sorted.push({ label: 'Other', value: rest, color: ink.rest });
  return sorted;
}

const numberOf = (s: Sheet, q: Slice, total: number): string | undefined => (s.o.numbers === 'none' ? undefined : s.o.numbers === 'share' ? writeShare(q.value / total, s.o.format.decimals) : value(s, q.value));

export function pie(s: Sheet, input: Input, hole: number, half: boolean): void {
  const { o, fs, ink } = s;
  const slices = slicesOf(s, input);
  if (slices.length === 0) {
    s.notes.push('A pie needs at least one value above zero.');
    return;
  }
  const total = slices.reduce((sum, q) => sum + q.value, 0);
  const inLegend = o.legend !== 'direct' && o.legend !== 'none' && o.numbers !== 'none';
  if (o.legend !== 'direct') legend(s, slices.map<LegendItem>((q) => ({ label: q.label, color: q.color, value: inLegend ? numberOf(s, q, total) : undefined })), o.legend, true);
  const box = s.box;
  const outside = o.legend === 'direct';
  const line = fs * 1.35;
  const begin = half ? Math.PI : -Math.PI / 2;
  const sweep = half ? Math.PI : TURN;
  let at = begin;
  const angles = slices.map((q) => {
    const from = at;
    at += (q.value / total) * sweep;
    return { from, to: at, mid: (from + at) / 2 };
  });

  // Names around the outside need a margin on both sides, and one above for slices at the top.
  const words = slices.map((q) => ({ label: q.label, number: numberOf(s, q, total) }));
  const cap = Math.min(box.w * 0.3, fs * 13);
  const fitted = words.map((w) => ({ label: fitText(w.label, fs, cap), number: w.number }));
  const side = outside ? fitted.reduce((m, w) => Math.max(m, textWidth(w.label, fs), w.number ? textWidth(w.number, fs, 500) : 0), 0) + 22 : 0;
  const above = outside ? line * 0.9 : 0;
  const r = Math.max(4, Math.min((box.w - side * 2) / 2, half ? box.h - above - 2 : (box.h - above * 2) / 2));
  const cx = box.x + box.w / 2;
  const cy = half ? box.y + above + (box.h - above - r) / 2 + r : box.y + box.h / 2;
  const inner = Math.min(0.95, Math.max(0, hole / 100));
  pullLegend(s, box.w / 2 - r);

  const marks: Mark[] = [];
  const inside: Mark[] = [];
  slices.forEach((q, i) => {
    const a = angles[i];
    // The gap is an angle, sized to be about 2 px at the outer edge.
    const pad = slices.length > 1 ? Math.min(1.1 / r, (a.to - a.from) * 0.25) : 0;
    marks.push({ kind: 'arc', name: q.label || 'Slice', cx, cy, r, inner, start: a.from + pad, end: a.to - pad, fill: q.color });
    if (outside || inLegend || o.numbers === 'none') return;
    const number = words[i].number as string;
    const mid = inner > 0 ? r * (1 + inner) * 0.5 : r * 0.68;
    const chord = 2 * mid * Math.sin(Math.min(Math.PI / 2, (a.to - a.from) / 2));
    const deep = r * (1 - inner);
    if (Math.min(chord, deep) < Math.max(fs * 1.5, textWidth(number, fs, 500) + 4)) return;
    inside.push(text(number, cx + mid * Math.cos(a.mid), cy + mid * Math.sin(a.mid), textOn(q.color), fs, 'middle', 'middle', 500));
  });
  add(s, heading(input, 'values') || 'Slices', marks);
  add(s, 'Numbers', inside);

  if (outside) {
    const links: Mark[] = [];
    const names: Mark[] = [];
    [1, -1].forEach((dir) => {
      const mine = slices.map((_, i) => i).filter((i) => (Math.cos(angles[i].mid) >= 0 ? 1 : -1) === dir);
      const tall = fitted.some((w) => w.number) ? line * 2.05 : line;
      const y = spread(mine.map((i) => cy + (r + 10) * Math.sin(angles[i].mid)), tall, box.y + tall / 2, box.y + box.h - (half ? line * 0.5 : tall / 2));
      mine.forEach((i, k) => {
        const m = angles[i].mid;
        const tx = cx + dir * (r + 16);
        // The elbow sits where the line leaves the circle, and never cuts back over a slice.
        const bend = { x: cx + (r + 8) * Math.cos(m), y: cy + (r + 8) * Math.sin(m) };
        const turn = dir * Math.max(dir * (bend.x - cx), Math.sqrt(Math.max(0, (r + 6) * (r + 6) - (y[k] - cy) * (y[k] - cy))));
        links.push({ kind: 'path', name: `${slices[i].label} line`, d: straight([{ x: cx + (r + 2) * Math.cos(m), y: cy + (r + 2) * Math.sin(m) }, bend, { x: Math.abs(turn) < r + 12 ? cx + turn : tx - dir * 4, y: y[k] }, { x: tx, y: y[k] }]), stroke: ink.axis, weight: 1 });
        const w = fitted[i];
        const x = tx + dir * 4;
        names.push(text(w.label, x, y[k] - (w.number ? line * 0.46 : 0), ink.muted, fs, dir > 0 ? 'start' : 'end', 'middle'));
        if (w.number) names.push(text(w.number, x, y[k] + line * 0.46, ink.text, fs, dir > 0 ? 'start' : 'end', 'middle', 500));
      });
    });
    add(s, 'Lines to names', links);
    add(s, 'Names', names);
  }

  if (inner > 0.35 && o.total) {
    const room = r * inner * (half ? 1.5 : 1.55);
    const word = value(s, total);
    const name = fitText(heading(input, 'values') || 'Total', fs, room);
    const size = Math.max(fs, Math.min(r * inner * 0.4, fs * 2.4, (room / Math.max(1, textWidth(word, 100))) * 100));
    const y = half ? cy - size * 0.5 - fs * 1.35 : cy - fs * 0.62;
    const middle = [text(word, cx, y, ink.text, Math.round(size), 'middle', 'middle', 500)];
    if (r * inner > fs * 2.6) middle.push(text(name, cx, y + size * 0.55 + fs * 0.62, ink.muted, fs, 'middle', 'middle'));
    add(s, 'Total', middle);
  }
  s.count = plural(slices.length, 'slice');
}

/** One dial per row, up to six. */
export function gauge(s: Sheet, input: Input): void {
  const { o, fs, ink, box } = s;
  const all = rowsOf(input);
  const goals = numbers(input, 'goal');
  const rows = all.slice(0, 6);
  if (all.length > rows.length) s.notes.push(`Only the first ${rows.length} of ${all.length} rows have a dial.`);
  const n = rows.length;
  const colors = assignColors(o.palette, n, o.theme);
  let across = 1;
  let best = 0;
  const words = fs * 2;
  // The number of dials in a row that lets them be largest.
  for (let c = 1; c <= n; c++) {
    const down = Math.ceil(n / c);
    const size = Math.min(box.w / c - fs, (box.h / down - words - fs * 0.6) / 0.82);
    if (size > best) {
      best = size;
      across = c;
    }
  }
  const down = Math.ceil(n / across);
  const r = Math.max(6, best / 2);
  const from = Math.PI * 0.83;
  const sweep = TURN - Math.PI * 0.66;
  const inner = Math.min(0.95, Math.max(0.2, o.inner / 100));
  const cellW = box.w / across;
  const cellH = box.h / down;
  let over_ = 0;
  rows.forEach((q, i) => {
    const goal = goals[q.row];
    const lo = o.min !== null ? o.min : 0;
    const hi = o.max !== null ? o.max : goal !== null ? goal : s.unit.after === '%' || (q.value <= 100 && q.value >= 0) ? 100 : valueAxis(s, 0, q.value, true, 200).ticks.max;
    const share = Math.min(1, Math.max(0, (q.value - lo) / (hi - lo || 1)));
    if (q.value > hi) over_++;
    const last = i >= n - (n % across || across) && n % across !== 0;
    const inRow = last ? n % across : across;
    const cx = box.x + (box.w - inRow * cellW) / 2 + cellW * ((i % across) + 0.5);
    const tall = r * 1.52 + words;
    const cy = box.y + cellH * Math.floor(i / across) + (cellH - tall) / 2 + r;
    const marks: Mark[] = [];
    const end = from + sweep * share;
    marks.push({ kind: 'arc', name: 'Track', cx, cy, r, inner, start: from, end: from + sweep, fill: ramp(colors[i], 0.12, o.theme) });
    if (share > 0) marks.push({ kind: 'arc', name: 'Value', cx, cy, r, inner, start: from, end, fill: colors[i] });
    const word = value(s, q.value);
    const size = Math.round(Math.max(fs, Math.min(r * 0.42, fs * 3.4, ((r * inner * 1.6) / Math.max(1, textWidth(word, 100))) * 100)));
    marks.push(text(word, cx, cy - (o.axis ? fs * 0.1 : 0), ink.text, size, 'middle', 'middle', 500));
    if (o.axis && r > fs * 3) {
      const mid = r * (1 + inner) * 0.5;
      const y = cy + mid * Math.sin(from) + fs * 0.75;
      marks.push(text(value(s, lo), cx + mid * Math.cos(from), y, ink.muted, fs, 'middle', 'top'));
      marks.push(text(value(s, hi), cx - mid * Math.cos(from), y, ink.muted, fs, 'middle', 'top'));
    }
    marks.push(text(fitText(q.label, fs, cellW - fs), cx, cy + r * 0.52 + words * 0.55 + (o.axis && r > fs * 3 ? fs * 0.95 : 0), ink.muted, fs, 'middle', 'top'));
    add(s, q.label || 'Gauge', marks);
  });
  if (over_ > 0) s.notes.push(`${plural(over_, 'value')} ${over_ === 1 ? 'is' : 'are'} past the end of the dial, so ${over_ === 1 ? 'it shows' : 'they show'} as full.`);
  s.count = plural(n, 'gauge');
}

/** Rings behind a round chart with their numbers up the middle. */
function rings(s: Sheet, c: Point, r: number, ticks: { min: number; max: number; values: number[] }, radius: (v: number) => number, write: (v: number) => string, corners: Point[] | null): { grid: Mark[]; words: Mark[] } {
  const { o, ink, fs } = s;
  const grid: Mark[] = [];
  const words: Mark[] = [];
  if (r <= 0) return { grid, words };
  let lastY = Infinity;
  for (const t of ticks.values) {
    const at = radius(t);
    if (at < 1) continue;
    if (o.grid) {
      if (corners) grid.push({ kind: 'path', name: 'Ring', d: straight(corners.map((k) => ({ x: c.x + k.x * at, y: c.y + k.y * at })), true), stroke: ink.grid, weight: 1 });
      else grid.push({ kind: 'path', name: 'Ring', d: circle(c, at), stroke: ink.grid, weight: 1 });
    }
    if (o.axis && lastY - (c.y - at) > 0 && (lastY === Infinity || lastY - (c.y - at) >= fs * 1.1)) {
      lastY = c.y - at;
      words.push(text(write(t), c.x - 5, c.y - at, ink.muted, Math.max(8, fs - 1), 'end', 'middle'));
    }
  }
  return { grid, words };
}

function circle(c: Point, r: number): string {
  const k = 0.5522847498 * r;
  const n = (v: number) => String(Math.round(v * 100) / 100);
  const p = (x: number, y: number) => `${n(c.x + x)} ${n(c.y + y)}`;
  return `M ${p(r, 0)} C ${p(r, k)} ${p(k, r)} ${p(0, r)} C ${p(-k, r)} ${p(-r, k)} ${p(-r, 0)} C ${p(-r, -k)} ${p(-k, -r)} ${p(0, -r)} C ${p(k, -r)} ${p(r, -k)} ${p(r, 0)} Z`;
}

/** Equal angles, with the area of each slice standing for its value. */
export function polar(s: Sheet, input: Input): void {
  const { o, fs, ink } = s;
  const slices = slicesOf(s, input);
  if (slices.length === 0) {
    s.notes.push('A polar area chart needs at least one value above zero.');
    return;
  }
  const total = slices.reduce((sum, q) => sum + q.value, 0);
  const inLegend = o.legend !== 'direct' && o.legend !== 'none' && o.numbers !== 'none';
  legend(s, slices.map<LegendItem>((q) => ({ label: q.label, color: q.color, value: inLegend ? numberOf(s, q, total) : undefined })), o.legend, true);
  const direct = o.legend === 'direct';
  const names = slices.map((q) => fitText(q.label, fs, s.box.w * 0.26));
  const side = direct ? names.reduce((m, t) => Math.max(m, textWidth(t, fs)), 0) + 8 : 0;
  const above = direct ? fs * (o.numbers === 'none' ? 1.5 : 2.8) : 2;
  const r = Math.max(4, Math.min((s.box.w - side * 2) / 2, (s.box.h - above * 2) / 2));
  const c = { x: s.box.x + s.box.w / 2, y: s.box.y + s.box.h / 2 };
  pullLegend(s, s.box.w / 2 - r);
  const top = slices.reduce((m, q) => Math.max(m, q.value), 0);
  const axis = valueAxis({ ...s, o: { ...o, min: null, max: null, step: null } }, 0, top, true, fs * 4.4 * 3);
  const max = axis.ticks.max;
  const radius = (v: number) => r * Math.sqrt(Math.max(0, v) / max);
  const { grid, words } = rings(s, c, r, axis.ticks, radius, axis.write, null);
  add(s, 'Rings', grid);
  const step = TURN / slices.length;
  const marks: Mark[] = [];
  const labels: Mark[] = [];
  slices.forEach((q, i) => {
    const from = -Math.PI / 2 + i * step;
    const at = radius(q.value);
    const pad = slices.length > 1 ? Math.min(1.1 / Math.max(1, at), step * 0.1) : 0;
    marks.push({ kind: 'arc', name: q.label || 'Slice', cx: c.x, cy: c.y, r: at, inner: 0, start: from + pad, end: from + step - pad, fill: q.color, opacity: 0.88 });
    if (!direct) return;
    const m = from + step / 2;
    const x = c.x + (r + 8) * Math.cos(m);
    const y = c.y + (r + 8) * Math.sin(m);
    const anchor = Math.abs(Math.cos(m)) < 0.2 ? 'middle' : Math.cos(m) > 0 ? 'start' : 'end';
    const shift = Math.sin(m) < -0.7 ? -1 : Math.sin(m) > 0.7 ? 1 : 0;
    const number = numberOf(s, q, total);
    const lines = number ? 2 : 1;
    const y0 = y + shift * fs * 0.6 - ((lines - 1) * fs * 1.25) / 2 + (lines > 1 ? shift * fs * 0.3 : 0);
    labels.push(text(names[i], x, y0, ink.muted, fs, anchor, 'middle'));
    if (number) labels.push(text(number, x, y0 + fs * 1.25, ink.text, fs, anchor, 'middle', 500));
  });
  add(s, heading(input, 'values') || 'Slices', marks);
  // Numbers on a slice sit on a soft patch of the ground, so they read over any colour.
  const patches: Mark[] = words.map((w) => {
    const t = w as { text: string; x: number; y: number; size: number };
    const wide = textWidth(t.text, t.size) + 6;
    return { kind: 'rect', name: 'Patch', x: t.x - wide + 3, y: t.y - t.size * 0.65, w: wide, h: t.size * 1.3, fill: ink.background, opacity: 0.8, r: [3, 3, 3, 3] };
  });
  add(s, 'Ring labels', patches.concat(words));
  add(s, 'Names', labels);
  s.count = plural(slices.length, 'slice');
}

export function radar(s: Sheet, input: Input): void {
  const { o, fs, ink } = s;
  const names = labelsOf(input);
  const series = seriesFor(input);
  const colors = seriesColors(s, places(input, series));
  const n = names.length;
  if (n < 3) {
    s.notes.push('A radar chart needs at least three rows, one for each corner.');
    return;
  }
  if (n > 24) s.hints.push('More than 24 corners are hard to read. A line chart shows them better.');
  if (series.length > 1) legend(s, series.map((q, i) => ({ label: q.name, color: colors[i] })), o.legend);
  const all = series.reduce<Array<number | null>>((l, q) => l.concat(q.values), []);
  const box = s.box;
  const corner = names.map((_, i) => ({ x: Math.cos(-Math.PI / 2 + (TURN * i) / n), y: Math.sin(-Math.PI / 2 + (TURN * i) / n) }));
  const lines = names.map((t) => wrapText(t, fs, Math.min(box.w * 0.24, fs * 9), 2));
  // The largest radius at which every name still fits on the sheet.
  let r = Math.min(box.w, box.h) / 2;
  let top = 0;
  let bottom = 0;
  corner.forEach((k, i) => {
    const wide = lines[i].reduce((m, t) => Math.max(m, textWidth(t, fs)), 0);
    const tall = lines[i].length * fs * 1.25;
    if (Math.abs(k.x) > 0.2) r = Math.min(r, (box.w / 2 - wide - 10) / Math.abs(k.x));
    if (k.y < -0.2) top = Math.max(top, tall * (Math.abs(k.x) < 0.2 ? 1 : 0.5) + 8);
    if (k.y > 0.2) bottom = Math.max(bottom, tall * (Math.abs(k.x) < 0.2 ? 1 : 0.5) + 8);
  });
  const highest = corner.reduce((m, k) => Math.max(m, -k.y), 0);
  const lowest = corner.reduce((m, k) => Math.max(m, k.y), 0);
  r = Math.max(8, Math.min(r, (box.h - top - bottom) / (highest + lowest)));
  const c = { x: box.x + box.w / 2, y: box.y + top + (box.h - top - bottom - r * (highest + lowest)) / 2 + r * highest };
  const axis = valueAxis(s, low(all), high(all), true, Math.min(5, r / (fs * 1.6)) * fs * 4.4);
  noteCut(s, axis, all);
  const { min, max } = axis.ticks;
  const radius = (v: number) => (r * (Math.min(max, Math.max(min, v)) - min)) / (max - min || 1);
  const { grid, words } = rings(s, c, r, axis.ticks, radius, axis.write, corner);
  if (o.grid) corner.forEach((k, i) => grid.push({ kind: 'line', name: `${names[i]} spoke`, x1: c.x, y1: c.y, x2: c.x + k.x * r, y2: c.y + k.y * r, color: ink.grid, weight: 1 }));
  add(s, 'Rings', grid);
  let gaps = 0;
  series.forEach((q, j) => {
    const points = q.values.map((v, i) => {
      if (v === null) gaps++;
      const at = radius(v === null ? min : v);
      return { x: c.x + corner[i].x * at, y: c.y + corner[i].y * at };
    });
    const marks: Mark[] = [{ kind: 'path', name: 'Shape', d: straight(points, true), fill: colors[j], opacity: series.length > 3 ? 0.06 : 0.14 }, { kind: 'path', name: 'Outline', d: straight(points, true), stroke: colors[j], weight: o.stroke }];
    if (o.points) points.forEach((p, i) => marks.push({ kind: 'dot', name: names[i] || 'Point', cx: p.x, cy: p.y, r: Math.max(2, o.pointSize * 0.42), fill: colors[j], ring: ink.background }));
    add(s, q.name, marks);
  });
  if (gaps > 0) s.notes.push(`${plural(gaps, 'empty cell')} ${gaps === 1 ? 'counts' : 'count'} as the lowest value.`);
  const labels: Mark[] = [];
  corner.forEach((k, i) => {
    const anchor = Math.abs(k.x) < 0.2 ? 'middle' : k.x > 0 ? 'start' : 'end';
    const tall = lines[i].length * fs * 1.25;
    const x = c.x + k.x * (r + 10);
    const y = c.y + k.y * (r + 8) + (Math.abs(k.x) < 0.2 ? (k.y < 0 ? -tall / 2 : tall / 2) : 0);
    lines[i].forEach((t, m) => labels.push(text(t, x, y + (m - (lines[i].length - 1) / 2) * fs * 1.25, ink.text, fs, anchor, 'middle')));
  });
  // Numbers beside each point only make sense for one shape.
  if (o.values !== 'none' && series.length === 1) {
    series[0].values.forEach((v, i) => {
      if (v === null) return;
      const at = radius(v) - fs * 1.2;
      if (at > fs) labels.push(text(value(s, v), c.x + corner[i].x * at, c.y + corner[i].y * at, ink.text, fs, 'middle', 'middle', 500));
    });
  }
  // The numbers run along the first spoke, so one that a point or an outline would cover is left out.
  const taken = series.filter((q) => q.values[0] !== null).map((q) => c.y - radius(q.values[0] as number));
  add(s, 'Ring labels', words.filter((w) => !taken.some((y) => Math.abs(y - (w as { y: number }).y) < fs * 0.75)));
  add(s, 'Names', labels);
  s.count = `${plural(series.length, 'shape')}, ${plural(n, 'corner')}`;
}

// ---- Treemap ----

/** Split a rectangle into tiles whose areas follow the sizes, keeping them as square as possible (Bruls and others, 2000). */
export function squarify(sizes: ReadonlyArray<number>, box: Rect): Rect[] {
  const total = sizes.reduce((a, b) => a + b, 0);
  const out: Rect[] = sizes.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));
  if (!(total > 0)) return out;
  const scale = (box.w * box.h) / total;
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b] - sizes[a] || a - b);
  let left = { ...box };
  let row: number[] = [];
  const area = (i: number) => sizes[i] * scale;
  const worst = (list: number[], side: number): number => {
    const sum = list.reduce((m, i) => m + area(i), 0);
    if (sum <= 0) return Infinity;
    let bad = 0;
    for (const i of list) {
      const a = Math.max(1e-9, area(i));
      bad = Math.max(bad, (side * side * a) / (sum * sum), (sum * sum) / (side * side * a));
    }
    return bad;
  };
  const place = (list: number[]) => {
    const sum = list.reduce((m, i) => m + area(i), 0);
    const wide = left.w >= left.h;
    const side = wide ? left.h : left.w;
    const deep = side > 0 ? sum / side : 0;
    let at = wide ? left.y : left.x;
    for (const i of list) {
      const long = deep > 0 ? area(i) / deep : 0;
      out[i] = wide ? { x: left.x, y: at, w: deep, h: long } : { x: at, y: left.y, w: long, h: deep };
      at += long;
    }
    left = wide ? { x: left.x + deep, y: left.y, w: left.w - deep, h: left.h } : { x: left.x, y: left.y + deep, w: left.w, h: left.h - deep };
  };
  for (const i of order) {
    const side = Math.min(left.w, left.h);
    if (row.length === 0 || worst(row.concat([i]), side) <= worst(row, side)) {
      row.push(i);
      continue;
    }
    place(row);
    row = [i];
  }
  if (row.length > 0) place(row);
  return out;
}

export function treemap(s: Sheet, input: Input): void {
  const { o, fs } = s;
  const column = (input.roles.group || [])[0];
  const groups = column === undefined ? null : columnCells(input.table, column).map((c) => c.trim() || 'Other');
  const all = rowsOf(input);
  const rows = all.filter((r) => r.value > 0);
  if (rows.length < all.length) s.notes.push(`${plural(all.length - rows.length, 'row')} at or below zero ${all.length - rows.length === 1 ? 'has' : 'have'} no area and ${all.length - rows.length === 1 ? 'was' : 'were'} left out.`);
  if (rows.length === 0) return;
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const names: string[] = [];
  if (groups) rows.forEach((r) => names.indexOf(groups[r.row]) === -1 && names.push(groups[r.row]));
  const colors = groups ? assignColors(o.palette, names.length, o.theme) : assignColors(o.palette, rows.length, o.theme);
  const base = choiceColors(o.palette, o.theme)[0];
  const many = !groups && rows.length > paletteSize(o.palette);
  if (groups && names.length > 1) legend(s, names.map((label, i) => ({ label, color: colors[i] })), o.legend);
  const box = s.box;
  const gap = 2;
  interface Tile {
    row: (typeof rows)[number];
    rect: Rect;
    color: string;
  }
  const tiles: Tile[] = [];
  if (groups) {
    const sums = names.map((g) => rows.filter((r) => groups[r.row] === g).reduce((sum, r) => sum + r.value, 0));
    squarify(sums, { x: box.x, y: box.y, w: box.w + 4, h: box.h + 4 }).forEach((outer, g) => {
      const mine = rows.filter((r) => groups[r.row] === names[g]);
      // Groups stand further apart than the tiles inside them.
      squarify(mine.map((r) => r.value), { x: outer.x, y: outer.y, w: Math.max(0, outer.w - 4 + gap), h: Math.max(0, outer.h - 4 + gap) }).forEach((rect, i) => tiles.push({ row: mine[i], rect, color: colors[g] }));
    });
  } else {
    const top = rows.reduce((m, r) => Math.max(m, r.value), 0);
    squarify(rows.map((r) => r.value), { x: box.x, y: box.y, w: box.w + gap, h: box.h + gap }).forEach((rect, i) => tiles.push({ row: rows[i], rect, color: many ? ramp(base, 0.25 + 0.75 * Math.sqrt(rows[i].value / top), o.theme) : colors[i] }));
  }
  const labels: Mark[] = [];
  let bare = 0;
  const byGroup: Record<string, Mark[]> = {};
  for (const t of tiles) {
    const w = Math.max(0.5, t.rect.w - gap);
    const h = Math.max(0.5, t.rect.h - gap);
    const radius = Math.min(o.radius, w / 2, h / 2);
    const key = groups ? groups[t.row.row] : heading(input, 'values') || 'Tiles';
    (byGroup[key] = byGroup[key] || []).push({ kind: 'rect', name: t.row.label || 'Tile', x: t.rect.x, y: t.rect.y, w, h, fill: t.color, r: [radius, radius, radius, radius] });
    const pad = Math.min(8, Math.max(4, w * 0.08));
    const on = textOn(t.color);
    const number = o.numbers === 'none' ? '' : o.numbers === 'share' ? writeShare(t.row.value / total, o.format.decimals) : value(s, t.row.value);
    const lines = wrapText(t.row.label, fs, w - pad * 2, h > fs * 4.6 + pad * 2 ? 2 : 1);
    // A name that would lose more than a third of its letters says nothing, so the tile stays plain.
    const kept = lines.join(' ').replace(/\u2026/g, '').length;
    const cut = kept < t.row.label.length * 0.66;
    if (h < fs * 1.2 + pad || w < fs * 2.2 || cut) {
      bare++;
      continue;
    }
    const one = h < fs * 2.5 + pad * 1.4;
    lines.forEach((l, i) => labels.push(text(l, t.rect.x + pad, t.rect.y + (one && !number ? h / 2 : pad) + i * fs * 1.25, on, fs, 'start', one && !number ? 'middle' : 'top', 500)));
    if (number && !one && textWidth(number, fs) <= w - pad * 2) labels.push(text(number, t.rect.x + pad, t.rect.y + pad + lines.length * fs * 1.25 + 1, over(on, t.color, 0.88), fs, 'start', 'top'));
  }
  Object.keys(byGroup).forEach((key) => add(s, key, byGroup[key]));
  add(s, 'Names', labels);
  if (bare > 0) s.hints.push(`${plural(bare, 'tile')} ${bare === 1 ? 'is' : 'are'} too small for a name.`);
  s.count = plural(tiles.length, 'tile');
}
