// Turns a table and a set of options into a scene. One entry point for the preview, the canvas and the tests.
import { newSheet } from './base';
import { bullet, columns, combined, dumbbell, grouped, lollipop, stacked, waterfall } from './bars';
import { funnel, progress, sankey } from './flow';
import type { Input } from './input';
import { candlestick, lines, sparkline, stackedArea } from './lines';
import { gauge, pie, polar, radar, treemap } from './round';
import { boxes, dots, heatmap, histogram } from './spread';
import { missing, unitOf, unreadable, type Roles, type Table } from './table';
import { typeOf, type ChartId, type ChartOptions } from './types';
import { pluralize } from '@ofp/shared';
import type { Scene } from './scene';

export interface ChartSpec {
  type: ChartId;
  table: Table;
  roles: Roles;
  options: ChartOptions;
}

export function layoutChart(spec: ChartSpec): Scene {
  const { type, table, roles, options: o } = spec;
  const kind = typeOf(type);
  const numeric = kind.slots.filter((s) => s.numeric).reduce<number[]>((list, s) => list.concat(roles[s.id] || []), []);
  const main = kind.slots.filter((s) => s.numeric && !s.optional)[0];
  const s = newSheet(o, unitOf(table, type === 'candlestick' ? numeric : (main && roles[main.id]) || numeric));
  const need = missing(table, kind, roles);
  if (need) s.notes.push(need);
  else {
    const bad = unreadable(table, numeric);
    if (bad > 0) s.notes.push(`${pluralize(bad, 'cell')} in the chosen columns ${bad === 1 ? 'is not a number and was' : 'are not numbers and were'} left empty.`);
    draw(type, s, { table, roles });
  }
  return {
    name: o.title.trim() || `${kind.label} chart`,
    width: o.width,
    height: o.height,
    background: o.background ? s.ink.background : null,
    groups: s.groups.concat(s.top).filter((g) => g.marks.length > 0),
    notes: s.notes,
    hints: s.hints.filter((h, i) => s.hints.indexOf(h) === i),
    count: s.count,
  };
}

function draw(type: ChartId, s: ReturnType<typeof newSheet>, input: Input): void {
  const o = s.o;
  if (type === 'column' || type === 'bar') return columns(s, input);
  if (type === 'grouped') return grouped(s, input);
  if (type === 'stacked') return stacked(s, input, false);
  if (type === 'percent') return stacked(s, input, true);
  if (type === 'combined') return combined(s, input);
  if (type === 'lollipop') return lollipop(s, input);
  if (type === 'dumbbell') return dumbbell(s, input);
  if (type === 'radar') return radar(s, input);
  if (type === 'progress') return progress(s, input);
  if (type === 'bullet') return bullet(s, input);
  if (type === 'line') return lines(s, input, 'straight', false);
  if (type === 'smooth') return lines(s, input, 'smooth', false);
  if (type === 'step') return lines(s, input, 'step', false);
  if (type === 'area') return lines(s, input, 'straight', true);
  if (type === 'stackedArea') return stackedArea(s, input);
  if (type === 'sparkline') return sparkline(s, input);
  if (type === 'candlestick') return candlestick(s, input);
  if (type === 'pie') return pie(s, input, 0, false);
  if (type === 'donut') return pie(s, input, o.inner, false);
  if (type === 'halfDonut') return pie(s, input, o.inner, true);
  if (type === 'gauge') return gauge(s, input);
  if (type === 'polar') return polar(s, input);
  if (type === 'treemap') return treemap(s, input);
  if (type === 'scatter') return dots(s, input, false);
  if (type === 'bubble') return dots(s, input, true);
  if (type === 'histogram') return histogram(s, input);
  if (type === 'box') return boxes(s, input);
  if (type === 'heatmap') return heatmap(s, input);
  if (type === 'funnel') return funnel(s, input);
  if (type === 'waterfall') return waterfall(s, input);
  return sankey(s, input);
}
