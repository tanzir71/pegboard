// Charts built from bars on an axis: column, bar, grouped, stacked, 100% stacked, combined, lollipop, dumbbell, bullet
// and waterfall.
import { add, anyCrosses, bar, barSize, Crowd, high, isSequence, legend, low, noteCut, noteZero, pickOut, plot, SEAM, seriesColors, sortRows, text, textOn, textRect, textWidth, value, valueAxis, type LegendItem, type Plot, type Sheet } from './base';
import { opposite, choiceColors, ramp } from './color';
import { writeShare, writeTick, writeValue } from './format';
import { heading, labelsOf, numbers, places, plural, rowsOf, seriesFor, type Input, type Series } from './input';
import { unitOf } from './table';
import { lineMarks } from './lines';
import type { Mark } from './scene';

/** The number at the end of a bar, or nothing when it would not fit between its neighbours. */
function endLabel(s: Sheet, p: Plot, horizontal: boolean, words: string, mid: number, at: number, up: boolean, room: number): Mark | null {
  const { fs, ink } = s;
  if (horizontal) return room < fs * 0.95 ? null : text(words, at + (up ? 6 : -6), mid, ink.text, fs, up ? 'start' : 'end', 'middle');
  if (textWidth(words, fs) > room) return null;
  return text(words, mid, at + (up ? -4 : 4), ink.text, fs, 'middle', up ? 'bottom' : 'top');
}

/** Px a number needs beyond the end of its bar. */
const headPx = (s: Sheet, horizontal: boolean, words: ReadonlyArray<string>): number => (horizontal ? words.reduce((m, w) => Math.max(m, textWidth(w, s.fs)), 0) + 8 : s.fs * 1.15 + 5);

const skippedHint = (count: number): string => `${plural(count, 'number')} did not fit and ${count === 1 ? 'was' : 'were'} left out.`;

/** Indexes of the highest and the lowest value. */
function extremes(values: ReadonlyArray<number>): number[] {
  if (values.length === 0) return [];
  const hi = values.indexOf(Math.max.apply(null, values as number[]));
  const lo = values.indexOf(Math.min.apply(null, values as number[]));
  return hi === lo ? [hi] : [hi, lo];
}

export function columns(s: Sheet, input: Input): void {
  const { o } = s;
  const all = rowsOf(input);
  const rows = sortRows(o.sort, all.map((r) => r.label), (i) => all[i].value).map((i) => all[i]);
  const values = rows.map((r) => r.value);
  const horizontal = o.horizontal;
  const words = values.map((v) => value(s, v));
  const axis = valueAxis(s, low(values), high(values), true, horizontal ? s.box.w * 0.55 : s.box.h, o.titles ? heading(input, 'values') : '');
  const show = o.values !== 'none';
  const p = plot(s, { horizontal, value: axis, labels: rows.map((r) => r.label), sequence: isSequence(rows.map((r) => r.label)), head: show ? { value: high(values), low: low(values), px: headPx(s, horizontal, words) } : undefined });
  noteCut(s, axis, values);
  noteZero(s, axis);
  const color = choiceColors(o.palette, o.theme)[0];
  const size = barSize(o, p.step, horizontal ? 36 : 64);
  const base = p.v(p.clip(0));
  const marks: Mark[] = [];
  const labels: Mark[] = [];
  const key = extremes(values);
  let skipped = 0;
  rows.forEach((r, i) => {
    const to = p.v(p.clip(r.value));
    marks.push(bar(s, horizontal, p.c(i), size, base, to, pickOut(s, r.label, color), r.label || 'Bar'));
    if (!show || (o.values === 'key' && key.indexOf(i) === -1)) return;
    const mark = endLabel(s, p, horizontal, words[i], p.c(i), to, r.value >= 0, horizontal ? p.step : p.step - 3);
    if (mark) labels.push(mark);
    else skipped++;
  });
  add(s, heading(input, 'values') || 'Bars', marks);
  add(s, 'Numbers', labels);
  if (skipped > 0) s.hints.push(skippedHint(skipped));
  s.count = plural(marks.length, horizontal ? 'bar' : 'column');
}

const legendOf = (series: ReadonlyArray<Series>, colors: ReadonlyArray<string>, shape: LegendItem['shape'] = 'square'): LegendItem[] => series.map((q, i) => ({ label: q.name, color: colors[i], shape }));

/** A sort that treats a row as the sum of its series. */
function rowOrder(s: Sheet, labels: string[], series: ReadonlyArray<Series>): number[] {
  return sortRows(s.o.sort, labels, (i) => series.reduce((sum, q) => sum + (q.values[i] || 0), 0));
}

export function grouped(s: Sheet, input: Input): void {
  const { o } = s;
  const horizontal = o.horizontal;
  const names = labelsOf(input);
  const series = seriesFor(input);
  const colors = seriesColors(s, places(input, series));
  const order = rowOrder(s, names, series);
  if (series.length > 1) legend(s, legendOf(series, colors), o.legend);
  const all = series.reduce<Array<number | null>>((list, q) => list.concat(q.values), []);
  const show = o.values !== 'none';
  const words = all.filter((v) => v !== null).map((v) => value(s, v as number));
  const axis = valueAxis(s, low(all), high(all), true, horizontal ? s.box.w * 0.55 : s.box.h, o.titles && series.length === 1 ? heading(input, 'values') : '');
  const labels = order.map((i) => names[i]);
  const p = plot(s, { horizontal, value: axis, labels, sequence: isSequence(labels), head: show ? { value: high(all), low: low(all), px: headPx(s, horizontal, words) } : undefined });
  noteCut(s, axis, all);
  noteZero(s, axis);
  const k = series.length;
  const room = p.step * (1 - Math.min(90, o.gap) / 100);
  const thick = Math.max(1, Math.min(horizontal ? 24 : 40, (room - SEAM * (k - 1)) / k));
  const base = p.v(p.clip(0));
  const text_: Mark[] = [];
  let skipped = 0;
  let count = 0;
  series.forEach((q, j) => {
    const marks: Mark[] = [];
    const numbersOnly = order.map((i) => q.values[i]).filter((v) => v !== null) as number[];
    const key = extremes(numbersOnly).map((e) => numbersOnly[e]);
    order.forEach((row, i) => {
      const v = q.values[row];
      if (v === null) return;
      const mid = p.c(i) + (j - (k - 1) / 2) * (thick + SEAM);
      const to = p.v(p.clip(v));
      marks.push(bar(s, horizontal, mid, thick, base, to, colors[j], names[row] || 'Bar'));
      if (!show || (o.values === 'key' && key.indexOf(v) === -1)) return;
      const mark = endLabel(s, p, horizontal, value(s, v), mid, to, v >= 0, thick + SEAM + (k === 1 ? p.step - thick - 4 : 0));
      if (mark) text_.push(mark);
      else skipped++;
    });
    count += marks.length;
    add(s, q.name, marks);
  });
  add(s, 'Numbers', text_);
  if (skipped > 0) s.hints.push(skippedHint(skipped));
  s.count = plural(count, horizontal ? 'bar' : 'column');
}

/** Bars split into their parts. `whole` stretches every bar to 100%. */
export function stacked(s: Sheet, input: Input, whole: boolean): void {
  const { o, fs } = s;
  const horizontal = o.horizontal;
  const names = labelsOf(input);
  const series = seriesFor(input);
  const colors = seriesColors(s, places(input, series));
  const up = names.map((_, i) => series.reduce((sum, q) => sum + Math.max(0, q.values[i] || 0), 0));
  const down = names.map((_, i) => series.reduce((sum, q) => sum + Math.min(0, q.values[i] || 0), 0));
  let order = whole ? sortRows(o.sort, names, (i) => (up[i] > 0 ? Math.max(0, series[0].values[i] || 0) / up[i] : 0)) : rowOrder(s, names, series);
  if (whole) {
    if (down.some((d) => d < 0)) s.notes.push('Values below zero have no share of a whole and were left out.');
    order = order.filter((i) => up[i] > 0);
  }
  if (series.length > 1) legend(s, legendOf(series, colors), o.legend);
  const totals = names.map((_, i) => up[i] + down[i]);
  const showTotal = !whole && o.values !== 'none';
  const words = totals.map((t) => value(s, t));
  const axis = whole
    ? { ticks: { min: 0, max: 1, step: 0.25, decimals: 2, values: [0, 0.25, 0.5, 0.75, 1] }, write: (v: number) => writeShare(v, 0) }
    : valueAxis(s, low(down), high(up), true, horizontal ? s.box.w * 0.55 : s.box.h, o.titles && series.length === 1 ? heading(input, 'values') : '');
  const labels = order.map((i) => names[i]);
  const p = plot(s, { horizontal, value: axis, labels, sequence: isSequence(labels), head: showTotal ? { value: high(up), px: headPx(s, horizontal, words) } : undefined });
  if (!whole) {
    noteCut(s, axis, up.concat(down.filter((d) => d < 0)));
    noteZero(s, axis);
  }
  const size = barSize(o, p.step, horizontal ? 40 : 64);
  const text_: Mark[] = [];
  let count = 0;
  let skipped = 0;
  const at = order.map(() => ({ up: 0, down: 0 }));
  // The last part in each direction carries the rounded end.
  const last = order.map((row) => {
    let hi = -1;
    let lo = -1;
    series.forEach((q, j) => {
      const v = q.values[row] || 0;
      if (v > 0) hi = j;
      if (v < 0) lo = j;
    });
    return { hi, lo };
  });
  series.forEach((q, j) => {
    const marks: Mark[] = [];
    order.forEach((row, i) => {
      const v = q.values[row];
      if (v === null || v === 0 || (whole && v < 0)) return;
      const share = whole ? v / up[row] : v;
      const from = share > 0 ? at[i].up : at[i].down;
      const to = from + share;
      if (share > 0) at[i].up = to;
      else at[i].down = to;
      let a = p.v(p.clip(from));
      const b = p.v(p.clip(to));
      if (Math.abs(b - a) < 0.01) return;
      // Parts are kept apart by a thin gap taken from the start of each one but the first.
      if (from !== 0) a += Math.sign(b - a) * Math.min(SEAM, Math.abs(b - a) * 0.5);
      const end = share > 0 ? last[i].hi === j : last[i].lo === j;
      marks.push(bar(s, horizontal, p.c(i), size, a, b, colors[j], names[row] || 'Part', end ? 'end' : 'none'));
      if (o.values !== 'all') return;
      const label = whole ? writeShare(share, 0) : value(s, v);
      const long = Math.abs(b - a);
      const fits = horizontal ? long >= textWidth(label, fs) + 6 && size >= fs * 1.2 : long >= fs * 1.35 && size >= textWidth(label, fs) + 4;
      if (fits) text_.push(horizontal ? text(label, (a + b) / 2, p.c(i), textOn(colors[j]), fs, 'middle', 'middle') : text(label, p.c(i), (a + b) / 2, textOn(colors[j]), fs, 'middle', 'middle'));
      else skipped++;
    });
    count += marks.length;
    add(s, q.name, marks);
  });
  if (showTotal && (series.length > 1 || o.values === 'key')) {
    order.forEach((row, i) => {
      if (up[row] === 0 && down[row] === 0) return;
      const mark = endLabel(s, p, horizontal, words[row], p.c(i), p.v(p.clip(up[row])), true, horizontal ? p.step : p.step - 3);
      if (mark) text_.push({ ...mark, weight: 500 } as Mark);
      else skipped++;
    });
  }
  add(s, 'Numbers', text_);
  if (skipped > 0) s.hints.push(skippedHint(skipped));
  s.count = plural(count, 'part');
}

export function combined(s: Sheet, input: Input): void {
  const { o } = s;
  const names = labelsOf(input);
  const bars = seriesFor(input, 'bars');
  const lines = seriesFor(input, 'lines');
  const colors = seriesColors(s, places(input, bars.concat(lines)));
  const barColors = colors.slice(0, bars.length);
  const lineColors = colors.slice(bars.length);
  const items = legendOf(bars, barColors).concat(legendOf(lines, lineColors, 'line'));
  const barValues = bars.reduce<Array<number | null>>((l, q) => l.concat(q.values), []);
  const lineValues = lines.reduce<Array<number | null>>((l, q) => l.concat(q.values), []);
  // With one series on each side, the two axis titles name them and a legend would say it twice.
  const named = o.second && o.axis && bars.length === 1 && lines.length === 1;
  if (!named) legend(s, items, o.legend);
  const both = o.second ? barValues : barValues.concat(lineValues);
  const barUnit = unitOf(input.table, input.roles.bars || []);
  const lineUnit = unitOf(input.table, input.roles.lines || []);
  if (!o.second && (barUnit.before !== lineUnit.before || barUnit.after !== lineUnit.after)) s.notes.push('The columns and the line are in different units, so one axis cannot show both well.');
  const room = s.box.h;
  const axis = valueAxis(s, low(both), high(both), true, room, o.second ? (named ? bars[0].name : 'Columns') : '', barUnit);
  let second = undefined;
  if (o.second) {
    const own = { ...s, o: { ...o, min: null, max: null, step: null } };
    second = valueAxis(own, Math.min(0, low(lineValues)), high(lineValues), true, room, named ? lines[0].name : lines.length > 1 ? 'Lines' : lines[0].name, lineUnit);
    // Both sides share the gridlines, so they need the same number of steps.
    const steps = axis.ticks.values.length - 1;
    const t = second.ticks;
    if (t.min === 0 && axis.ticks.min === 0 && steps > 0) {
      let step = t.step;
      const nice = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
      const top = high(lineValues);
      const power = Math.pow(10, Math.floor(Math.log10(top / steps)));
      for (const n of nice) {
        step = n * power;
        if (step * steps >= top - 1e-9) break;
      }
      const decimals = Math.max(0, Math.min(6, step >= 1 && Math.round(step) === step ? 0 : 1 - Math.floor(Math.log10(step))));
      const values = axis.ticks.values.map((_, i) => Number((i * step).toFixed(decimals)));
      const trimmed = values.every((v) => Number(v.toFixed(Math.max(0, decimals - 1))) === v) ? Math.max(0, decimals - 1) : decimals;
      const ticks = { min: 0, max: values[values.length - 1], step, decimals: trimmed, values };
      second = { ...second, ticks, write: (v: number) => writeTick(v, ticks, o.format, lineUnit) };
    }
    if (named) {
      axis.mark = items[0];
      second.mark = items[1];
    }
  }
  const words = barValues.filter((v) => v !== null).map((v) => writeValue(v as number, o.format, barUnit));
  const p = plot(s, { value: axis, second, labels: names, sequence: isSequence(names), head: o.values === 'all' ? { value: high(barValues), low: low(barValues), px: headPx(s, false, words) } : undefined });
  noteCut(s, axis, both);
  noteZero(s, axis);
  const paths = lines.map((q) => q.values.map((v, i) => (v === null ? null : { x: p.c(i), y: (o.second ? p.v2 : p.v)(o.second ? v : p.clip(v)) })));
  const k = bars.length;
  const span = p.step * (1 - Math.min(90, o.gap) / 100);
  const thick = Math.max(1, Math.min(k === 1 ? 64 : 40, (span - SEAM * (k - 1)) / k));
  const base = p.v(p.clip(0));
  const numbers_: Mark[] = [];
  let count = 0;
  let skipped = 0;
  bars.forEach((q, j) => {
    const marks: Mark[] = [];
    q.values.forEach((v, i) => {
      if (v === null) return;
      const mid = p.c(i) + (j - (k - 1) / 2) * (thick + SEAM);
      const to = p.v(p.clip(v));
      marks.push(bar(s, false, mid, thick, base, to, barColors[j], names[i] || 'Column'));
      if (o.values !== 'all') return;
      const label = writeValue(v, o.format, barUnit);
      // Inside the top of the column, where the line above cannot run through it.
      const clear = !anyCrosses(paths, textRect(label, s.fs, mid, to + 6, 'middle', 'top'));
      if (clear && Math.abs(base - to) > s.fs * 2 && thick >= textWidth(label, s.fs) + 4) numbers_.push(text(label, mid, to + 6, textOn(barColors[j]), s.fs, 'middle', 'top'));
      else skipped++;
    });
    count += marks.length;
    add(s, q.name, marks);
  });
  lines.forEach((q, j) => {
    add(s, q.name, lineMarks(s, paths[j], lineColors[j], 'straight', names, o.points));
  });
  if (o.values === 'key') {
    lines.forEach((q) => {
      const i = q.values.reduce<number>((m, v, k2) => (v === null ? m : k2), -1);
      if (i < 0) return;
      const v = q.values[i] as number;
      numbers_.push(text(writeValue(v, o.format, lineUnit), p.c(i), (o.second ? p.v2 : p.v)(v) - o.pointSize / 2 - 4, s.ink.text, s.fs, 'middle', 'bottom', 500));
    });
  }
  add(s, 'Numbers', numbers_);
  if (skipped > 0) s.hints.push(skippedHint(skipped));
  s.count = `${plural(count, 'column')}, ${plural(lines.length, 'line')}`;
}

export function lollipop(s: Sheet, input: Input): void {
  const { o } = s;
  const all = rowsOf(input);
  const rows = sortRows(o.sort, all.map((r) => r.label), (i) => all[i].value).map((i) => all[i]);
  const values = rows.map((r) => r.value);
  const words = values.map((v) => value(s, v));
  const horizontal = o.horizontal;
  const r = o.pointSize / 2;
  const axis = valueAxis(s, low(values), high(values), true, horizontal ? s.box.w * 0.55 : s.box.h, o.titles ? heading(input, 'values') : '');
  const p = plot(s, { horizontal, value: axis, labels: rows.map((q) => q.label), sequence: isSequence(rows.map((q) => q.label)), head: { value: high(values), low: low(values), px: (o.values === 'none' ? 0 : headPx(s, horizontal, words)) + r + 1 } });
  noteCut(s, axis, values);
  noteZero(s, axis);
  const color = choiceColors(o.palette, o.theme)[0];
  const base = p.v(p.clip(0));
  const marks: Mark[] = [];
  const labels: Mark[] = [];
  const key = extremes(values);
  let skipped = 0;
  rows.forEach((q, i) => {
    const at = p.v(p.clip(q.value));
    const c = pickOut(s, q.label, color);
    const mid = p.c(i);
    marks.push({ kind: 'line', name: `${q.label} stem`, x1: horizontal ? base : mid, y1: horizontal ? mid : base, x2: horizontal ? at : mid, y2: horizontal ? mid : at, color: c, weight: o.stroke });
    marks.push({ kind: 'dot', name: q.label || 'Point', cx: horizontal ? at : mid, cy: horizontal ? mid : at, r, fill: c });
    if (o.values === 'none' || (o.values === 'key' && key.indexOf(i) === -1)) return;
    const mark = endLabel(s, p, horizontal, words[i], mid, at + (horizontal ? 1 : -1) * (q.value >= 0 ? r : -r), q.value >= 0, horizontal ? p.step : p.step - 3);
    if (mark) labels.push(mark);
    else skipped++;
  });
  add(s, heading(input, 'values') || 'Points', marks);
  add(s, 'Numbers', labels);
  if (skipped > 0) s.hints.push(skippedHint(skipped));
  s.count = plural(rows.length, 'point');
}

export function dumbbell(s: Sheet, input: Input): void {
  const { o, fs, ink } = s;
  const horizontal = o.horizontal;
  const names = labelsOf(input);
  const series = seriesFor(input);
  const colors = seriesColors(s, places(input, series));
  const rows = names.map((_, i) => i).filter((i) => series.some((q) => q.values[i] !== null));
  const gapOf = (i: number) => {
    const v = series.map((q) => q.values[i]);
    return high(v) - low(v);
  };
  const order = sortRows(o.sort, rows.map((i) => names[i]), (i) => gapOf(rows[i])).map((i) => rows[i]);
  legend(s, legendOf(series, colors, 'dot'), o.legend);
  const all = series.reduce<Array<number | null>>((l, q) => l.concat(q.values), []);
  const words = all.filter((v) => v !== null).map((v) => value(s, v as number));
  const r = o.pointSize / 2;
  const axis = valueAxis(s, low(all), high(all), false, horizontal ? s.box.w * 0.55 : s.box.h);
  const labels = order.map((i) => names[i]);
  const px = (o.values === 'none' ? 0 : headPx(s, horizontal, words)) + r + 1;
  const p = plot(s, { horizontal, value: axis, labels, sequence: isSequence(labels), hideZeroLine: axis.ticks.min > 0, head: { value: high(all), px } });
  noteCut(s, axis, all);
  const bars: Mark[] = [];
  const text_: Mark[] = [];
  const crowd = new Crowd({ x: 0, y: 0, w: o.width, h: o.height });
  order.forEach((row, i) => {
    const values = series.map((q) => q.values[row]);
    const a = p.v(p.clip(low(values)));
    const b = p.v(p.clip(high(values)));
    const mid = p.c(i);
    bars.push({ kind: 'line', name: `${names[row]} range`, x1: horizontal ? a : mid, y1: horizontal ? mid : a, x2: horizontal ? b : mid, y2: horizontal ? mid : b, color: s.o.theme === 'light' ? '#D4D4D4' : '#565656', weight: Math.max(2, o.stroke + 1) });
    if (o.values === 'none') return;
    const lowAt = values.indexOf(low(values));
    const highAt = values.indexOf(high(values));
    [highAt, lowAt].forEach((j, k) => {
      if (j < 0 || (k === 1 && lowAt === highAt)) return;
      const v = values[j] as number;
      const at = p.v(p.clip(v));
      const far = k === 0;
      const word = value(s, v);
      const mark = horizontal ? text(word, at + (far ? r + 5 : -r - 5), mid, ink.text, fs, far ? 'start' : 'end', 'middle') : text(word, mid, at + (far ? -r - 4 : r + 4), ink.text, fs, 'middle', far ? 'bottom' : 'top');
      if (crowd.take([textRect(word, fs, mark.x, mark.y, mark.anchor, mark.baseline)]) === 0 && (horizontal || textWidth(word, fs) <= p.step - 3) && (!horizontal || p.step >= fs)) text_.push(mark);
    });
  });
  add(s, 'Ranges', bars);
  series.forEach((q, j) => {
    const marks: Mark[] = [];
    order.forEach((row, i) => {
      const v = q.values[row];
      if (v === null) return;
      const at = p.v(p.clip(v));
      marks.push({ kind: 'dot', name: names[row] || 'Point', cx: horizontal ? at : p.c(i), cy: horizontal ? p.c(i) : at, r, fill: colors[j], ring: ink.background });
    });
    add(s, q.name, marks);
  });
  add(s, 'Numbers', text_);
  s.count = plural(order.length, 'row');
}

export function bullet(s: Sheet, input: Input): void {
  const { o, ink, fs } = s;
  const all = rowsOf(input);
  const goals = numbers(input, 'goal');
  const rows = sortRows(o.sort, all.map((r) => r.label), (i) => all[i].value).map((i) => all[i]);
  const color = choiceColors(o.palette, o.theme)[0];
  const name = heading(input, 'values') || 'Value';
  legend(s, [{ label: name, color }, { label: heading(input, 'goal') || 'Target', color: ink.text, shape: 'tick' }], o.legend);
  const values = rows.map((r) => r.value);
  const targets = rows.map((r) => goals[r.row]);
  const words = rows.map((r) => value(s, r.value));
  const top = Math.max(high(values), high(targets));
  const axis = valueAxis(s, Math.min(low(values), low(targets)), top, true, s.box.w * 0.55);
  const wide = o.values === 'none' ? 0 : headPx(s, true, words) + 4;
  if (wide > 0) s.box = { ...s.box, w: Math.max(1, s.box.w - wide) };
  const p = plot(s, { horizontal: true, value: axis, labels: rows.map((r) => r.label) });
  noteCut(s, axis, values.concat(targets.filter((t) => t !== null) as number[]));
  const size = barSize(o, p.step, 26);
  const base = p.v(p.clip(0));
  const end = p.v(axis.ticks.max);
  const tracks: Mark[] = [];
  const bars: Mark[] = [];
  const ticks: Mark[] = [];
  const text_: Mark[] = [];
  rows.forEach((r, i) => {
    const mid = p.c(i);
    tracks.push(bar(s, true, mid, size, base, end, ramp(color, 0.1, o.theme), `${r.label} track`, 'both'));
    bars.push(bar(s, true, mid, Math.max(3, size * 0.42), base, p.v(p.clip(r.value)), color, r.label || 'Bar'));
    const t = targets[i];
    if (t !== null) ticks.push({ kind: 'line', name: `${r.label} target`, x1: p.v(p.clip(t)), y1: mid - size * 0.5 - 1, x2: p.v(p.clip(t)), y2: mid + size * 0.5 + 1, color: ink.text, weight: 2 });
    if (o.values !== 'none' && p.step >= fs) text_.push(text(words[i], end + wide, mid, ink.text, fs, 'end', 'middle', 500));
  });
  add(s, 'Tracks', tracks);
  add(s, name, bars);
  add(s, heading(input, 'goal') || 'Target', ticks);
  add(s, 'Numbers', text_);
  const reached = rows.filter((r, i) => targets[i] !== null && r.value >= (targets[i] as number)).length;
  s.count = `${plural(rows.length, 'row')}, ${reached} on target`;
}

/** Words that mark a row as a running total rather than a change. */
const TOTAL = /^(start|end|opening|closing|total|subtotal|balance|net|gross|final|begin|starting|ending)\b|\b(total|balance)$/i;

export function waterfall(s: Sheet, input: Input): void {
  const { o, ink } = s;
  const names = labelsOf(input);
  const cells = numbers(input, 'values');
  interface Step {
    label: string;
    from: number;
    to: number;
    total: boolean;
  }
  const steps: Step[] = [];
  let run = 0;
  names.forEach((label, i) => {
    const v = cells[i];
    // A row without a number, or a last row that repeats the sum so far, is a total.
    if (v === null) {
      if (label !== '') steps.push({ label, from: 0, to: run, total: true });
      return;
    }
    const isTotal = TOTAL.test(label) && (steps.length === 0 || Math.abs(v - run) <= Math.abs(run) * 1e-6 + 1e-9);
    if (isTotal) {
      steps.push({ label, from: 0, to: v, total: true });
      run = v;
    } else {
      steps.push({ label, from: run, to: run + v, total: false });
      run += v;
    }
  });
  if (o.closing && steps.length > 0 && !steps[steps.length - 1].total) steps.push({ label: 'Total', from: 0, to: run, total: true });
  const palette = choiceColors(o.palette, o.theme);
  const upColor = palette[0];
  const downColor = o.palette.kind === 'one' ? opposite(palette) : palette[1] || opposite(palette);
  const items: LegendItem[] = [];
  if (steps.some((q) => !q.total && q.to >= q.from)) items.push({ label: 'Increase', color: upColor });
  if (steps.some((q) => !q.total && q.to < q.from)) items.push({ label: 'Decrease', color: downColor });
  if (steps.some((q) => q.total)) items.push({ label: 'Total', color: ink.rest });
  legend(s, items, o.legend);
  const ends = steps.reduce<number[]>((l, q) => l.concat([q.from, q.to]), []);
  const show = o.values !== 'none';
  const words = steps.map((q) => (q.total ? value(s, q.to) : (q.to >= q.from ? '+' : '') + value(s, q.to - q.from)));
  const axis = valueAxis(s, low(ends), high(ends), true, s.box.h, o.titles ? heading(input, 'values') : '');
  const p = plot(s, { value: axis, labels: steps.map((q) => q.label), head: show ? { value: high(ends), low: low(ends), px: headPx(s, false, words) } : undefined });
  noteCut(s, axis, ends);
  noteZero(s, axis);
  const size = barSize(o, p.step, 64);
  const marks: Mark[] = [];
  const links: Mark[] = [];
  const text_: Mark[] = [];
  let skipped = 0;
  steps.forEach((q, i) => {
    const a = p.v(p.clip(q.from));
    const b = p.v(p.clip(q.to));
    const color = q.total ? ink.rest : q.to >= q.from ? upColor : downColor;
    marks.push(bar(s, false, p.c(i), size, a, b, color, q.label || 'Step', q.total ? 'end' : 'both'));
    if (i + 1 < steps.length) links.push({ kind: 'line', name: 'Link', x1: p.c(i) + size / 2, y1: b, x2: p.c(i + 1) - size / 2, y2: b, color: ink.axis, weight: 1 });
    if (!show || (o.values === 'key' && !q.total)) return;
    const down = !q.total && q.to < q.from;
    const mark = endLabel(s, p, false, words[i], p.c(i), down ? Math.min(a, b) : Math.min(a, b), true, p.step - 3);
    if (mark) text_.push(mark);
    else skipped++;
  });
  add(s, 'Links', links);
  add(s, heading(input, 'values') || 'Steps', marks);
  add(s, 'Numbers', text_);
  if (skipped > 0) s.hints.push(skippedHint(skipped));
  s.count = plural(steps.length, 'step');
}
