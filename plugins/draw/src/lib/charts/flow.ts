// Charts of things that move or drop off, and rows of progress: funnel, sankey and progress bars.
import { add, bar, fitText, pickOut, sortRows, straight, text, textWidth, value, valueAxis, type Sheet } from './base';
import { assignColors, choiceColors, ramp } from './color';
import { writeShare } from './format';
import { heading, numbers, pick, plural, rowsOf, type Input } from './input';
import { columnCells } from './table';
import { f } from '../geometry';
import type { Mark } from './scene';

export function progress(s: Sheet, input: Input): void {
  const { o, fs, ink, box } = s;
  const all = rowsOf(input);
  const goals = numbers(input, 'goal');
  const rows = sortRows(o.sort, all.map((r) => r.label), (i) => all[i].value / (goals[all[i].row] || 1)).map((i) => all[i]);
  const color = choiceColors(o.palette, o.theme)[0];
  const top = rows.reduce((m, r) => Math.max(m, r.value), 0);
  const withGoal = pick(input, 'goal') !== null;
  const shared = o.max !== null ? o.max : s.unit.after === '%' || top <= 100 ? 100 : valueAxis(s, 0, top, true, 200).ticks.max;
  const n = Math.max(1, rows.length);
  const row = Math.min(box.h / n, fs * 9);
  const y0 = box.y + (box.h - row * n) / 2;
  const words = fs * 1.7;
  const thick = Math.max(3, Math.min(row - words - 4, 28, (row - words) * (1 - Math.min(90, o.gap) / 100)));
  const tracks: Mark[] = [];
  const bars: Mark[] = [];
  const labels: Mark[] = [];
  let past = 0;
  rows.forEach((r, i) => {
    const goal = goals[r.row];
    const end = goal !== null && goal > 0 ? goal : shared;
    const share = r.value / end;
    if (share > 1 + 1e-9) past++;
    const y = y0 + row * i + (row - words - thick) / 2;
    const mid = y + words + thick / 2;
    const c = pickOut(s, r.label, color);
    tracks.push(bar(s, true, mid, thick, box.x, box.x + box.w, ramp(c, 0.1, o.theme), `${r.label} track`, 'both'));
    if (share > 0) bars.push(bar(s, true, mid, thick, box.x, box.x + Math.max(thick * 0.6, box.w * Math.min(1, share)), c, r.label || 'Bar', 'both'));
    const number = o.numbers === 'none' ? '' : o.numbers === 'share' ? (s.unit.after === '%' && !withGoal ? value(s, r.value) : writeShare(share, o.format.decimals)) : withGoal ? `${value(s, r.value)} of ${value(s, end)}` : value(s, r.value);
    labels.push(text(fitText(r.label, fs, box.w - textWidth(number, fs, 500) - fs), box.x, y + words * 0.36, ink.text, fs, 'start', 'middle'));
    if (number !== '') labels.push(text(number, box.x + box.w, y + words * 0.36, ink.text, fs, 'end', 'middle', 500));
  });
  add(s, 'Tracks', tracks);
  add(s, heading(input, 'values') || 'Bars', bars);
  add(s, 'Labels', labels);
  if (past > 0) s.notes.push(`${plural(past, 'row')} ${past === 1 ? 'is' : 'are'} past the end, so ${past === 1 ? 'its bar shows' : 'their bars show'} as full.`);
  s.count = plural(rows.length, 'row');
}

export function funnel(s: Sheet, input: Input): void {
  const { o, fs, ink, box } = s;
  const all = rowsOf(input);
  const rows = all.filter((r) => r.value >= 0);
  if (rows.length < all.length) s.notes.push('Stages below zero were left out.');
  const top = rows.reduce((m, r) => Math.max(m, r.value), 0);
  if (rows.length === 0 || top === 0) return;
  if (rows.some((r, i) => i > 0 && r.value > rows[i - 1].value)) s.hints.push('A later stage is larger than the one before it, which a funnel does not expect.');
  const color = choiceColors(o.palette, o.theme)[0];
  const first = rows[0].value || top;
  const main = rows.map((r) => (o.numbers === 'none' ? '' : value(s, r.value)));
  const sub = rows.map((r, i) => (o.numbers === 'share' ? (i === 0 ? '100%' : writeShare(r.value / first, o.format.decimals)) : ''));
  const wideMain = main.reduce((m, w) => Math.max(m, textWidth(w, fs, 500)), 0);
  const wideSub = sub.reduce((m, w) => Math.max(m, textWidth(w, fs)), 0);
  const right = (wideMain > 0 ? wideMain + fs * 1.4 : 0) + (wideSub > 0 ? wideSub + fs * 1.1 : 0);
  const cap = Math.min(box.w * 0.32, fs * 14);
  const names = rows.map((r) => fitText(r.label, fs, cap));
  const left = names.reduce((m, w) => Math.max(m, textWidth(w, fs)), 0) + fs * 1.4;
  const x0 = box.x + left;
  const wide = Math.max(8, box.w - left - right);
  const cx = x0 + wide / 2;
  const step = box.h / rows.length;
  // The last stage has no gap under it, so the chart fills its height.
  const gap = rows.length > 1 ? Math.min(step * 0.7, (step * Math.min(90, o.gap)) / 100) : 0;
  const size = Math.min(64, (box.h - gap * (rows.length - 1)) / rows.length);
  const pitch = rows.length > 1 ? Math.min(size + Math.max(gap, 3), (box.h - size) / (rows.length - 1)) : 0;
  const y0 = box.y + (box.h - (size + pitch * (rows.length - 1))) / 2;
  const width = (v: number) => Math.max(2, (v / top) * wide);
  const links: Mark[] = [];
  const marks: Mark[] = [];
  const labels: Mark[] = [];
  rows.forEach((r, i) => {
    const y = y0 + pitch * i;
    const w = width(r.value);
    const radius = Math.min(o.radius, size / 2, w / 2);
    if (i + 1 < rows.length && pitch - size > 1) {
      const next = width(rows[i + 1].value);
      links.push({ kind: 'path', name: `${r.label} to ${rows[i + 1].label}`, d: straight([{ x: cx - w / 2 + radius, y: y + size }, { x: cx + w / 2 - radius, y: y + size }, { x: cx + next / 2 - Math.min(o.radius, next / 2), y: y + pitch }, { x: cx - next / 2 + Math.min(o.radius, next / 2), y: y + pitch }], true), fill: ramp(color, 0.14, o.theme) });
    }
    marks.push({ kind: 'rect', name: r.label || 'Stage', x: cx - w / 2, y, w, h: size, fill: color, r: [radius, radius, radius, radius] });
    const mid = y + size / 2;
    labels.push(text(names[i], box.x, mid, ink.text, fs, 'start', 'middle'));
    if (main[i] !== '') labels.push(text(main[i], box.x + box.w - (wideSub > 0 ? wideSub + fs * 1.1 : 0), mid, ink.text, fs, 'end', 'middle', 500));
    if (sub[i] !== '') labels.push(text(sub[i], box.x + box.w, mid, ink.muted, fs, 'end', 'middle'));
  });
  add(s, 'Between stages', links);
  add(s, heading(input, 'values') || 'Stages', marks);
  add(s, 'Labels', labels);
  s.count = plural(rows.length, 'stage');
}

interface FlowNode {
  name: string;
  /** Column, counted from the left. */
  depth: number;
  value: number;
  y: number;
  h: number;
  out: FlowLink[];
  in: FlowLink[];
}

interface FlowLink {
  from: FlowNode;
  to: FlowNode;
  value: number;
  /** Middle of the ribbon at each end, and its thickness. */
  y0: number;
  y1: number;
  w: number;
}

/** Whether `to` already leads back to `from`, which would make a loop. */
function leadsTo(to: FlowNode, from: FlowNode): boolean {
  const seen: FlowNode[] = [];
  const open = [to];
  while (open.length > 0) {
    const node = open.pop() as FlowNode;
    if (node === from) return true;
    if (seen.indexOf(node) !== -1) continue;
    seen.push(node);
    for (const l of node.out) open.push(l.to);
  }
  return false;
}

export function sankey(s: Sheet, input: Input): void {
  const { o, fs, ink, box } = s;
  const from = columnCells(input.table, pick(input, 'from') as number);
  const to = columnCells(input.table, pick(input, 'to') as number);
  const amounts = numbers(input, 'values');
  const nodes: FlowNode[] = [];
  const links: FlowLink[] = [];
  const find = (name: string): FlowNode => {
    const had = nodes.filter((n) => n.name === name)[0];
    if (had) return had;
    const node: FlowNode = { name, depth: 0, value: 0, y: 0, h: 0, out: [], in: [] };
    nodes.push(node);
    return node;
  };
  let loops = 0;
  let blank = 0;
  amounts.forEach((v, i) => {
    const a = from[i].trim();
    const b = to[i].trim();
    if (v === null || v <= 0 || a === '' || b === '') {
      blank++;
      return;
    }
    const source = find(a);
    const target = find(b);
    if (leadsTo(target, source)) {
      loops++;
      return;
    }
    const twin = source.out.filter((l) => l.to === target)[0];
    if (twin) {
      twin.value += v;
      return;
    }
    const link: FlowLink = { from: source, to: target, value: v, y0: 0, y1: 0, w: 0 };
    links.push(link);
    source.out.push(link);
    target.in.push(link);
  });
  if (blank > 0) s.notes.push(`${plural(blank, 'row')} without two names and an amount above zero ${blank === 1 ? 'was' : 'were'} left out.`);
  if (loops > 0) s.notes.push(`${plural(loops, 'flow')} ${loops === 1 ? 'leads' : 'lead'} back to where ${loops === 1 ? 'it' : 'they'} came from and ${loops === 1 ? 'was' : 'were'} left out.`);
  const used = nodes.filter((n) => n.in.length + n.out.length > 0);
  if (used.length === 0) return;
  // Each name goes one column to the right of the furthest name that feeds it.
  for (let round = 0; round < used.length; round++) {
    let moved = false;
    for (const l of links) {
      if (l.to.depth < l.from.depth + 1) {
        l.to.depth = l.from.depth + 1;
        moved = true;
      }
    }
    if (!moved) break;
  }
  const last = used.reduce((m, n) => Math.max(m, n.depth), 0);
  for (const n of used) {
    n.value = Math.max(n.in.reduce((m, l) => m + l.value, 0), n.out.reduce((m, l) => m + l.value, 0));
  }
  const byDepth: FlowNode[][] = [];
  for (let d = 0; d <= last; d++) byDepth.push(used.filter((n) => n.depth === d));
  const most = byDepth.reduce((m, c) => Math.max(m, c.length), 0);
  const tallest = byDepth.reduce((m, c) => Math.max(m, c.reduce((t, n) => t + n.value, 0)), 0);
  const gap = most > 1 ? Math.min((box.h * 0.5) / (most - 1), Math.max(fs * 0.5, (o.gap / 100) * fs * 4)) : 0;
  const scale = byDepth.reduce((m, c) => Math.min(m, (box.h - gap * (c.length - 1)) / c.reduce((t, n) => t + n.value, 0)), box.h / tallest);
  for (const n of used) n.h = Math.max(1, n.value * scale);
  for (const l of links) l.w = Math.max(0.75, l.value * scale);
  for (const column of byDepth) {
    let y = box.y + (box.h - column.reduce((m, n) => m + n.h, 0) - gap * (column.length - 1)) / 2;
    for (const n of column) {
      n.y = y;
      y += n.h + gap;
    }
  }
  const settle = (column: FlowNode[]) => {
    // The order may change while names drift, then they are pushed apart and back into the frame.
    column.sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
    let y = box.y;
    for (const n of column) {
      n.y = Math.max(n.y, y);
      y = n.y + n.h + gap;
    }
    let bottom = box.y + box.h;
    for (let i = column.length - 1; i >= 0; i--) {
      column[i].y = Math.min(column[i].y, bottom - column[i].h);
      bottom = column[i].y - gap;
    }
  };
  const middle = (n: FlowNode) => n.y + n.h / 2;
  // Pull every name toward the average of what it is joined to, a little less each round.
  for (let round = 0; round < 24; round++) {
    const pull = 0.9 * Math.pow(0.93, round);
    for (let d = 1; d <= last; d++) {
      for (const n of byDepth[d]) if (n.in.length > 0) n.y += (n.in.reduce((m, l) => m + middle(l.from) * l.value, 0) / n.in.reduce((m, l) => m + l.value, 0) - middle(n)) * pull;
      settle(byDepth[d]);
    }
    for (let d = last - 1; d >= 0; d--) {
      for (const n of byDepth[d]) if (n.out.length > 0) n.y += (n.out.reduce((m, l) => m + middle(l.to) * l.value, 0) / n.out.reduce((m, l) => m + l.value, 0) - middle(n)) * pull;
      settle(byDepth[d]);
    }
  }
  for (const n of used) {
    let y = n.y;
    n.out.sort((a, b) => middle(a.to) - middle(b.to));
    for (const l of n.out) {
      l.y0 = y + l.w / 2;
      y += l.w;
    }
    y = n.y;
    n.in.sort((a, b) => middle(a.from) - middle(b.from));
    for (const l of n.in) {
      l.y1 = y + l.w / 2;
      y += l.w;
    }
  }
  // The column with the most names carries the colours, and they follow the flow from there.
  const lead = byDepth.reduce((m, c) => (c.length > m.length && c.length <= 8 ? c : m), byDepth[0]);
  const palette = assignColors(o.palette, lead.length, o.theme);
  const order = lead.slice().sort((a, b) => used.indexOf(a) - used.indexOf(b));
  if (lead.length > 8) s.notes.push('There are more names than the palette has colours, so the last ones are grey.');
  const colors = used.map((n) => (order.indexOf(n) === -1 ? '' : palette[order.indexOf(n)]));
  const colorOf = (n: FlowNode): string => colors[used.indexOf(n)] || ink.rest;
  const leadDepth = lead[0].depth;
  // Names after the coloured column take the colour of their largest source, when one source is most of them.
  for (let d = leadDepth + 1; d <= last; d++) {
    for (const n of byDepth[d]) {
      const big = n.in.slice().sort((a, b) => b.value - a.value)[0];
      if (big && big.value > n.value * 0.999 && colorOf(big.from) !== ink.rest) colors[used.indexOf(n)] = colorOf(big.from);
    }
  }
  const words = used.map((n) => value(s, n.value));
  const cap = Math.min(box.w * 0.26, fs * 13);
  const label = (n: FlowNode) => fitText(n.name, fs, cap);
  const lineWide = (n: FlowNode) => Math.max(textWidth(label(n), fs), o.values === 'none' ? 0 : textWidth(words[used.indexOf(n)], fs, 500));
  const left = byDepth[0].reduce((m, n) => Math.max(m, lineWide(n)), 0) + 8;
  const right = byDepth[last].reduce((m, n) => Math.max(m, lineWide(n)), 0) + 8;
  const thick = Math.max(6, Math.round(fs * 0.9));
  const x = (d: number) => box.x + left + (last === 0 ? 0 : (d * (box.w - left - right - thick)) / last);
  const ribbons: Mark[] = links.map((l) => {
    const a = x(l.from.depth) + thick + 1;
    const b = x(l.to.depth) - 1;
    const c = (a + b) / 2;
    const h = l.w / 2;
    const color = colorOf(l.from) !== ink.rest ? colorOf(l.from) : l.from.depth < leadDepth ? colorOf(l.to) : ink.rest;
    return { kind: 'path', name: `${l.from.name} to ${l.to.name}`, d: `M ${f(a)} ${f(l.y0 - h)} C ${f(c)} ${f(l.y0 - h)} ${f(c)} ${f(l.y1 - h)} ${f(b)} ${f(l.y1 - h)} L ${f(b)} ${f(l.y1 + h)} C ${f(c)} ${f(l.y1 + h)} ${f(c)} ${f(l.y0 + h)} ${f(a)} ${f(l.y0 + h)} Z`, fill: color, opacity: 0.32 };
  });
  const blocks: Mark[] = used.map((n) => {
    const r = Math.min(o.radius, thick / 2, n.h / 2);
    return { kind: 'rect', name: n.name, x: x(n.depth), y: n.y, w: thick, h: n.h, fill: colorOf(n), r: [r, r, r, r] };
  });
  const labels: Mark[] = [];
  // Names in the middle sit on the ribbons and must end before the next column.
  const between = last > 1 ? x(1) - x(0) - thick - 14 : 0;
  let unnamed = 0;
  const pitch = o.values === 'none' ? fs * 1.2 : fs * 2.45;
  byDepth.forEach((column, d) => {
    let free = -Infinity;
    for (const n of column) {
      const at = Math.max(middle(n), free);
      // A pair of lines when there is height for it, one line with the amount behind the name when there is not.
      const room = Math.min.apply(null, column.filter((q) => q !== n).map((q) => Math.abs(middle(q) - middle(n))).concat([Infinity]));
      const two = o.values !== 'none' && room >= pitch;
      const end = d === 0;
      const lx = end ? x(d) - 7 : x(d) + thick + 7;
      const anchor = end ? 'end' : 'start';
      if (d > 0 && d < last && lineWide(n) > between) {
        const short = fitText(n.name, fs, between);
        if (short.length - 1 < n.name.length * 0.6 && short !== n.name) unnamed++;
        else labels.push(text(short, lx, at, ink.text, fs, anchor, 'middle'));
        free = at + fs * 1.2;
        continue;
      }
      labels.push(text(label(n), lx, at - (two ? fs * 0.62 : 0), ink.text, fs, anchor, 'middle'));
      if (two) labels.push(text(words[used.indexOf(n)], lx, at + fs * 0.62, d > 0 && n.out.length > 0 ? ink.text : ink.muted, fs, anchor, 'middle'));
      free = at + (two ? pitch : fs * 1.2);
    }
  });
  if (unnamed > 0) s.hints.push(`${plural(unnamed, 'name')} in the middle did not fit. A wider chart shows ${unnamed === 1 ? 'it' : 'them'}.`);
  add(s, 'Flows', ribbons);
  add(s, 'Names', blocks);
  add(s, 'Labels', labels);
  s.count = `${plural(links.length, 'flow')}, ${plural(used.length, 'name')}`;
}

