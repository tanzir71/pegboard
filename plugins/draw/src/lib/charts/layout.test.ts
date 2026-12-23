import { describe, expect, it } from 'vitest';
import { textWidth } from '../textMetrics';
import { PALETTE_SETS } from './color';
import { layoutChart } from './layout';
import { randomTable, sampleFor, isSample } from './samples';
import type { ArcMark, LineMark, Mark, PathMark, RectMark, Scene, TextMark } from './scene';
import { changeType, columnColors, dropColumn, editTable, fromColors, fromOld, optionsOf, readState, replaceTable, setOptions, setRole, startState, writeSaved, type ChartState } from './state';
import { sceneSvg } from './svg';
import { addColumn, parseNumber, setCell, textToTable } from './table';
import { CHART_TYPES, GROUPS, type ChartId, type ChartOptions } from './types';

const scene = (s: ChartState): Scene => layoutChart({ type: s.type, table: s.table, roles: s.roles, options: optionsOf(s) });
const chart = (type: ChartId, text: string, own: Partial<ChartOptions> = {}): ChartState => setOptions(replaceTable(startState(type), textToTable(text)), own);
const marks = (s: Scene, group?: string): Mark[] => s.groups.filter((g) => !group || g.name === group).reduce<Mark[]>((l, g) => l.concat(g.marks), []);
const rects = (s: Scene, group?: string) => marks(s, group).filter((m) => m.kind === 'rect') as RectMark[];
const arcs = (s: Scene) => marks(s).filter((m) => m.kind === 'arc') as ArcMark[];
const texts = (s: Scene) => (marks(s).filter((m) => m.kind === 'text') as TextMark[]).map((m) => m.text);
const TWO = 'Month,Revenue,Costs\nJul,42,30\nAug,48,31\nSep,45,35';

/** The box a mark covers, as far as it matters for staying on the sheet. */
function boxOf(m: Mark): [number, number, number, number] {
  if (m.kind === 'rect') return [m.x, m.y, m.x + m.w, m.y + m.h];
  if (m.kind === 'line') return [Math.min(m.x1, m.x2), Math.min(m.y1, m.y2), Math.max(m.x1, m.x2), Math.max(m.y1, m.y2)];
  if (m.kind === 'dot' || m.kind === 'arc') return [m.cx - m.r, m.cy - m.r, m.cx + m.r, m.cy + m.r];
  if (m.kind === 'path') {
    const n = (m.d.match(/-?\d+(\.\d+)?(e-?\d+)?/g) || []).map(Number);
    const xs = n.filter((_, i) => i % 2 === 0);
    const ys = n.filter((_, i) => i % 2 === 1);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const w = textWidth(m.text, m.size, m.weight);
  const h = m.size;
  const x = m.x - (m.anchor === 'middle' ? w / 2 : m.anchor === 'end' ? w : 0);
  const y = m.y - (m.baseline === 'middle' ? h / 2 : m.baseline === 'bottom' ? h : 0);
  return [x, y, x + w, y + h];
}

describe('every type', () => {
  it('is listed once, in a group, with a label', () => {
    expect(CHART_TYPES).toHaveLength(32);
    expect(new Set(CHART_TYPES.map((t) => t.id)).size).toBe(32);
    expect(new Set(CHART_TYPES.map((t) => t.label)).size).toBe(32);
    for (const t of CHART_TYPES) expect(GROUPS.some((g) => g.id === t.group)).toBe(true);
  });

  it('draws its sample inside the sheet, large and small, light and dark, with every setting turned over', () => {
    const sizes: Array<[number, number]> = [[480, 320], [240, 160], [900, 260], [260, 520]];
    for (const t of CHART_TYPES)
      for (const [width, height] of sizes)
        for (const own of [{}, { title: 'A title', theme: 'dark' as const, values: 'all' as const, legend: 'right' as const, horizontal: true, points: true }, { values: 'none' as const, legend: 'bottom' as const, grid: false, axis: false }]) {
          const s = scene(setOptions(startState(t.id), { width, height, ...own }));
          const where = `${t.id} ${width}x${height} ${JSON.stringify(own)}`;
          expect(s.groups.length, where).toBeGreaterThan(0);
          for (const m of marks(s)) {
            const box = boxOf(m);
            expect(box.every(Number.isFinite), `${where} ${m.kind}`).toBe(true);
            // An arc says where its whole circle is, which may hang over the edge of a half donut.
            if (m.kind === 'arc') continue;
            expect(box[0] >= -1 && box[1] >= -1.5 && box[2] <= width + 1 && box[3] <= height + 1.5, `${where} ${JSON.stringify(m).slice(0, 160)}`).toBe(true);
          }
        }
  });

  it('never draws two labels over each other', () => {
    for (const t of CHART_TYPES) {
      const s = scene(startState(t.id));
      const labels = marks(s).filter((m) => m.kind === 'text') as TextMark[];
      labels.forEach((a, i) =>
        labels.slice(i + 1).forEach((b) => {
          const p = boxOf(a);
          const q = boxOf(b);
          const over = Math.min(p[2], q[2]) - Math.max(p[0], q[0]) > 0.5 && Math.min(p[3], q[3]) - Math.max(p[1], q[1]) > 0.5;
          expect(over, `${t.id}: "${a.text}" and "${b.text}"`).toBe(false);
        }),
      );
    }
  });

  it('says what it needs instead of drawing half a chart', () => {
    for (const t of CHART_TYPES) {
      const s = scene(chart(t.id, 'Name\nA\nB'));
      expect(s.groups, t.id).toEqual([]);
      expect(s.notes[0], t.id).toMatch(/\.$/);
    }
  });
});

describe('what the marks say', () => {
  it('makes columns as tall as their values', () => {
    const s = scene(chart('column', 'Month,Orders\nJan,100\nFeb,200\nMar,50'));
    const [a, b, c] = rects(s, 'Orders');
    expect(b.h / a.h).toBeCloseTo(2, 6);
    expect(a.h / c.h).toBeCloseTo(2, 6);
    expect(a.y + a.h).toBeCloseTo(b.y + b.h, 6);
    expect(a.r).toEqual([4, 4, 0, 0]);
  });
  it('hangs negative columns under zero and rounds their other end', () => {
    const s = scene(chart('column', 'Month,Profit\nJan,40\nFeb,-20'));
    const [up, down] = rects(s, 'Profit');
    expect(down.y).toBeCloseTo(up.y + up.h, 6);
    expect(down.r).toEqual([0, 0, 4, 4]);
    expect(texts(s)).toContain('\u221220');
  });
  it('sorts bars, and picks one out in colour', () => {
    const s = scene(chart('bar', 'City,Trips\nA,3\nB,9\nC,6', { sort: 'high', highlight: 'C' }));
    const bars = rects(s, 'Trips');
    expect(bars.map((b) => b.name)).toEqual(['B', 'C', 'A']);
    expect(new Set([bars[0].fill, bars[2].fill]).size).toBe(1);
    expect(bars[1].fill).toBe(PALETTE_SETS[0].light[0]);
  });
  it('fills every 100% bar to the end', () => {
    const s = scene(chart('percent', TWO, { gap: 34 }));
    const jul = [rects(s, 'Revenue')[0], rects(s, 'Costs')[0]];
    // Two parts and the two pixels between them make up the whole width.
    const whole = jul[1].x + jul[1].w - jul[0].x;
    expect(jul[0].w + jul[1].w).toBeCloseTo(whole - 2, 1);
    expect((jul[0].w + 1) / whole).toBeCloseTo(42 / 72, 2);
  });
  it('gives a second axis its own unit and the same gridlines', () => {
    const s = scene(chart('combined', 'Month,Revenue,Margin\nJan,$42,24%\nFeb,$61,33%'));
    expect(texts(s)).toEqual(expect.arrayContaining(['$0', '0%', 'Revenue', 'Margin']));
    const ys = (after: RegExp) => (marks(s).filter((m) => m.kind === 'text' && after.test(m.text)) as TextMark[]).map((m) => Math.round(m.y)).sort((a, b) => a - b);
    expect(ys(/^\$\d+$/)).toEqual(ys(/^\d+%$/));
  });
  it('makes slices of the right angle and leaves a hole when asked', () => {
    const s = scene(chart('donut', 'Kind,Share\nA,50\nB,25\nC,25', { inner: 70 }));
    const a = arcs(s);
    expect(a.map((m) => m.name)).toEqual(['A', 'B', 'C']);
    const turns = a.map((m) => (m.end - m.start) / (Math.PI * 2));
    expect(turns[0]).toBeGreaterThan(turns[1] * 1.9);
    expect(turns.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 1);
    expect(a[0].inner).toBe(0.7);
    expect(texts(s)).toContain('100');
  });
  it('keeps the axis range and step that were typed, and says what falls outside', () => {
    const s = scene(chart('line', TWO, { min: 30, max: 45, step: 5 }));
    expect(texts(s)).toEqual(expect.arrayContaining(['30', '35', '40', '45']));
    expect(s.notes.join(' ')).not.toBe('');
  });
  it('breaks a line where a value is missing instead of guessing it', () => {
    const s = scene(chart('line', 'Day,Visits\n1,10\n2,12\n3,\n4,9\n5,14', { legend: 'none' }));
    const lines = marks(s, 'Visits').filter((m) => m.kind === 'path') as PathMark[];
    expect(lines).toHaveLength(2);
  });
  it('adds up a waterfall and closes it with a total', () => {
    const s = scene(chart('waterfall', 'Step,Amount\nOpening,420\nSales,186\nRefunds,-48'));
    expect(texts(s)).toEqual(expect.arrayContaining(['420', '+186', '\u221248', '558']));
  });
  it('keeps the flows of a sankey in proportion', () => {
    const s = scene(chart('sankey', 'From,To,Amount\nA,X,30\nA,Y,10\nB,X,10'));
    const nodes = rects(s).filter((r) => ['A', 'B', 'X', 'Y'].indexOf(r.name) !== -1);
    const h = (name: string) => nodes.filter((n) => n.name === name)[0].h;
    expect(h('A') / h('B')).toBeCloseTo(4, 1);
    expect(h('X') / h('Y')).toBeCloseTo(4, 1);
  });
  it('writes numbers in the chosen format', () => {
    const s = scene(chart('column', 'Year,Sales\n2024,12400\n2025,18900', { format: { style: 'moneyShort', symbol: '€', decimals: null } }));
    expect(texts(s)).toEqual(expect.arrayContaining(['€12.4k', '€18.9k', '€0', '€10k']));
  });
  it('thins the grid out on a short chart', () => {
    const lines = (height: number) => (marks(scene(chart('column', 'M,V\nA,320\nB,410', { height })), 'Gridlines') as LineMark[]).length;
    expect(lines(320)).toBeLessThanOrEqual(7);
    expect(lines(120)).toBeLessThan(lines(320));
  });
  it('keeps long names under a line on the sheet, and leaves none out', () => {
    const names = 'Channel,Bookings\nInternational partners and resellers,4200\nReturning customers,900\nWalk-in customers,3100\nTravel agencies and tour operators,1500';
    const s = scene(chart('line', names));
    for (const word of ['International', 'Returning', 'Walk-in', 'Travel']) expect(texts(s).some((t) => t.indexOf(word) === 0), word).toBe(true);
    for (const m of marks(s)) {
      const box = boxOf(m);
      expect(box[0] >= 0 && box[2] <= 480, JSON.stringify(m).slice(0, 120)).toBe(true);
    }
    // Dates may be thinned out, but a long one still has to stay on the sheet.
    const dates = scene(chart('line', 'Week,Bookings\n' + Array.from({ length: 12 }, (_, i) => `Week ${i + 1} of the summer season 2026,${i * 3}`).join('\n')));
    for (const m of marks(dates)) expect(boxOf(m)[0], JSON.stringify(m).slice(0, 120)).toBeGreaterThanOrEqual(0);
  });
  it('writes the same marks as SVG', () => {
    const s = scene(startState('grouped'));
    const svg = sceneSvg(s);
    expect(svg.slice(0, 4)).toBe('<svg');
    expect((svg.match(/<text/g) || []).length).toBe(texts(s).length);
    expect(sceneSvg(scene(chart('column', 'A & B <1>,v\nx,1')))).not.toContain('<1>');
  });
});

describe('the state of the panel', () => {
  it('goes to the layer and back without a change', () => {
    const s = setOptions(chart('stacked', TWO), { gap: 12, width: 600, palette: { kind: 'one', color: '#0D99FF' } });
    expect(readState(writeSaved(s))).toEqual(s);
    expect(readState('{"v":1,"type":"stacked"')).toBeNull();
    expect(readState({ v: 1, type: 'hologram', table: { head: [], rows: [] } })).toBeNull();
    expect(readState(null)).toBeNull();
  });
  it('keeps shared settings across types and the rest with the type', () => {
    let s = setOptions(chart('grouped', TWO), { gap: 10, theme: 'dark' });
    s = changeType(s, 'line');
    expect(optionsOf(s)).toMatchObject({ theme: 'dark', gap: 40 });
    expect(optionsOf(changeType(s, 'grouped')).gap).toBe(10);
  });
  it('swaps a sample for the next sample, and never the data of the person', () => {
    const pie = changeType(startState('column'), 'pie');
    expect(pie.table).toEqual(sampleFor('pie'));
    const mine = changeType(chart('column', TWO), 'grouped');
    expect(mine.table).toEqual(textToTable(TWO));
    expect(mine.roles).toEqual({ label: [0], values: [1, 2] });
    expect(isSample(setCell(sampleFor('pie'), 0, 0, 'Mine'))).toBe(false);
  });
  it('follows columns that are added and removed', () => {
    const s = chart('grouped', TWO);
    const wide = editTable(s, addColumn(s.table, 'Profit'));
    expect(wide.roles.values).toEqual([1, 2, 3]);
    expect(dropColumn(wide, 1)).toMatchObject({ roles: { label: [0], values: [1, 2] }, table: { head: ['Month', 'Costs', 'Profit'] } });
    // A type that takes one column leaves the new one for the person to choose.
    expect(editTable(chart('column', TWO), addColumn(s.table)).roles.values).toEqual([1]);
  });
  it('moves a column from one part of a chart to another', () => {
    const s = chart('combined', 'Month,Revenue,Costs,Margin\nJan,42,30,24\nFeb,48,31,27');
    const moved = setRole({ ...s, roles: { label: [0], bars: [1, 2], lines: [3] } }, 'lines', [2, 3]);
    expect(moved.roles).toEqual({ label: [0], bars: [1], lines: [2, 3] });
    const dots = setRole({ ...chart('scatter', 'A,B\n1,2\n3,4'), roles: { x: [0], y: [1], group: [], label: [] } }, 'x', [1]);
    expect(dots.roles).toMatchObject({ x: [1], y: [0] });
  });
  it('colours a column the way the chart draws it', () => {
    const s = chart('grouped', TWO);
    const colors = columnColors(s);
    expect(colors).toEqual({ 1: rects(scene(s), 'Revenue')[0].fill, 2: rects(scene(s), 'Costs')[0].fill });
    // Costs keeps its colour when Revenue is switched off.
    expect(columnColors(setRole(s, 'values', [2]))[2]).toBe(colors[2]);
  });
  it('opens what the first version stored', () => {
    const old = fromOld({ type: 'bar', horizontal: true, stacked: false, width: 640, height: 360, theme: 'dark', background: false, valueLabels: true, legend: true, palette: ['#111111', '#222222'] }, ',Signups\nMon,42\nTue,58') as ChartState;
    expect(old.type).toBe('bar');
    expect(optionsOf(old)).toMatchObject({ width: 640, height: 360, theme: 'dark', background: false, values: 'all', palette: { kind: 'own', colors: ['#111111', '#222222'] } });
    expect(old.table.rows).toEqual([['Mon', '42'], ['Tue', '58']]);
    expect((fromOld({ type: 'bar', stacked: true }, TWO) as ChartState).type).toBe('stacked');
    expect((fromOld({ type: 'donut' }, TWO) as ChartState).type).toBe('donut');
    expect(fromOld(null, null)).toBeNull();
    expect(fromColors(PALETTE_SETS[2].light)).toEqual({ kind: 'set', id: PALETTE_SETS[2].id });
  });
});

describe('made-up numbers', () => {
  it('stay in the range, leave labels alone and repeat for the same seed', () => {
    const s = chart('grouped', TWO);
    const a = randomTable(s.table, 'grouped', s.roles, 10, 100, 7);
    expect(a).toEqual(randomTable(s.table, 'grouped', s.roles, 10, 100, 7));
    expect(a).not.toEqual(randomTable(s.table, 'grouped', s.roles, 10, 100, 8));
    expect(a.rows.map((r) => r[0])).toEqual(['Jul', 'Aug', 'Sep']);
    for (const r of a.rows) for (const c of r.slice(1)) expect((parseNumber(c) as number) >= 10 && (parseNumber(c) as number) <= 100).toBe(true);
  });
  it('make sense for the type: candles hold their open and close, a funnel only narrows', () => {
    const t = sampleFor('candlestick');
    const roles = startState('candlestick').roles;
    for (const r of randomTable(t, 'candlestick', roles, 50, 90, 3).rows) {
      const [o, h, l, c] = ['open', 'high', 'low', 'close'].map((k) => parseNumber(r[roles[k][0]]) as number);
      expect(h >= Math.max(o, c) && l <= Math.min(o, c)).toBe(true);
    }
    const f = randomTable(sampleFor('funnel'), 'funnel', startState('funnel').roles, 0, 1000, 3).rows.map((r) => parseNumber(r[1]) as number);
    expect(f).toEqual(f.slice().sort((x, y) => y - x));
  });
});
