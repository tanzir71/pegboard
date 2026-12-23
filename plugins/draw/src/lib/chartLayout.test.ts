import { describe, expect, it } from 'vitest';
import type { ChartData } from './chartData';
import { contrastRatio, hexToRgb, type RGB } from '@ofp/shared';
import { CHROME, DEFAULT_CHART, PALETTES, countMarks, layoutChart, textOn, valueExtent, type ChartOptions } from './chartLayout';

const bare = (o: Partial<ChartOptions>): ChartOptions => ({ ...DEFAULT_CHART, width: 400, height: 300, axis: false, grid: false, legend: false, valueLabels: false, ...o });
const ONE: ChartData = { labels: ['A', 'B'], series: [{ name: 's', values: [10, 20] }] };
const TWO: ChartData = { labels: ['A', 'B'], series: [{ name: 'one', values: [10, 20] }, { name: 'two', values: [5, 15] }] };

describe('valueExtent', () => {
  it('includes zero for bars and areas but not for lines', () => {
    const data: ChartData = { labels: ['a', 'b'], series: [{ name: 's', values: [42, 63] }] };
    expect(valueExtent(data, 'bar', false)).toEqual({ min: 0, max: 63 });
    expect(valueExtent(data, 'area', false)).toEqual({ min: 0, max: 63 });
    expect(valueExtent(data, 'line', false)).toEqual({ min: 42, max: 63 });
  });
  it('adds up stacks, positives and negatives apart', () => {
    const data: ChartData = { labels: ['a'], series: [{ name: 'x', values: [10] }, { name: 'y', values: [-4] }, { name: 'z', values: [6] }] };
    expect(valueExtent(data, 'bar', true)).toEqual({ min: -4, max: 16 });
  });
  it('falls back to 0 to 1 when there are no numbers', () => {
    expect(valueExtent({ labels: ['a'], series: [{ name: 'x', values: [null] }] }, 'line', false)).toEqual({ min: 0, max: 1 });
  });
});

describe('bar charts', () => {
  it('places each bar from the zero line to its value', () => {
    const l = layoutChart(ONE, bare({ type: 'bar' }));
    expect(l.plot).toEqual({ x: 16, y: 16, w: 368, h: 268 });
    const [a, b] = l.series[0].bars;
    // Ticks run 0 to 20, so 10 is half way up the 268 px plot.
    expect(a.x).toBeCloseTo(38.08, 6);
    expect(a.w).toBeCloseTo(139.84, 6);
    expect(a.y).toBeCloseTo(150, 6);
    expect(a.h).toBeCloseTo(134, 6);
    expect(b.x).toBeCloseTo(222.08, 6);
    expect(b.y).toBeCloseTo(16, 6);
    expect(b.h).toBeCloseTo(268, 6);
    expect(a.name).toBe('A');
    expect(a.value).toBe(10);
    expect(l.series[0].color).toBe(PALETTES[0].colors[0]);
  });

  it('groups series side by side with a small gap', () => {
    const l = layoutChart(TWO, bare({ type: 'bar' }));
    const first = l.series[0].bars[0];
    const second = l.series[1].bars[0];
    expect(first.w).toBeCloseTo(68.92, 6);
    expect(second.x).toBeCloseTo(first.x + first.w + 2, 6);
    expect(l.series[1].color).toBe(PALETTES[0].colors[1]);
  });

  it('stacks series on top of each other', () => {
    const l = layoutChart(TWO, bare({ type: 'bar', stacked: true }));
    const below = l.series[0].bars[1];
    const above = l.series[1].bars[1];
    // 20 + 15 = 35, and the ticks stop at 35, so the stack fills the plot.
    expect(below.y + below.h).toBeCloseTo(284, 6);
    expect(below.h).toBeCloseTo((268 * 20) / 35, 6);
    expect(above.y + above.h).toBeCloseTo(below.y, 6);
    expect(above.h).toBeCloseTo((268 * 15) / 35, 6);
    expect(above.y).toBeCloseTo(16, 6);
    expect(above.x).toBe(below.x);
    expect(above.w).toBe(below.w);
  });

  it('draws negative bars below the zero line', () => {
    const l = layoutChart({ labels: ['A', 'B'], series: [{ name: 's', values: [10, -10] }] }, bare({ type: 'bar' }));
    const [up, down] = l.series[0].bars;
    expect(up.y + up.h).toBeCloseTo(150, 6);
    expect(down.y).toBeCloseTo(150, 6);
    expect(down.h).toBeCloseTo(134, 6);
  });

  it('leaves out bars for empty cells and zero values', () => {
    const l = layoutChart({ labels: ['A', 'B', 'C'], series: [{ name: 's', values: [10, null, 0] }] }, bare({ type: 'bar' }));
    expect(l.series[0].bars.map((b) => b.name)).toEqual(['A']);
  });

  it('turns bars sideways', () => {
    const l = layoutChart(ONE, bare({ type: 'bar', horizontal: true }));
    const [a, b] = l.series[0].bars;
    expect(a.x).toBe(16);
    expect(a.w).toBeCloseTo(184, 6);
    expect(b.w).toBeCloseTo(368, 6);
    expect(a.y).toBeLessThan(b.y);
    expect(a.h).toBeCloseTo((268 / 2) * 0.76, 6);
  });

  it('labels values above bars, or inside stacked ones', () => {
    const above = layoutChart(ONE, bare({ type: 'bar', valueLabels: true }));
    expect(above.values.map((v) => v.text)).toEqual(['10', '20']);
    expect(above.values[0].baseline).toBe('bottom');
    expect(above.values[0].y).toBeCloseTo(above.series[0].bars[0].y - 3, 6);
    const inside = layoutChart(TWO, bare({ type: 'bar', stacked: true, valueLabels: true }));
    expect(inside.values).toHaveLength(4);
    expect(inside.values[0].baseline).toBe('middle');
    expect(inside.values[0].color).toBe(textOn(PALETTES[0].colors[0]));
  });
});

describe('axis, grid and legend', () => {
  it('adds gridlines and tick labels for every tick', () => {
    const l = layoutChart(ONE, bare({ type: 'bar', axis: true, grid: true }));
    expect(l.ticks.map((t) => t.text)).toEqual(['0', '5', '10', '15', '20']);
    expect(l.grid).toHaveLength(5);
    expect(l.grid[0].x1).toBe(l.plot.x);
    expect(l.grid[0].x2).toBe(l.plot.x + l.plot.w);
    expect(l.grid[0].y1).toBeCloseTo(l.plot.y + l.plot.h, 6);
    expect(l.axis).toHaveLength(1);
    expect(l.axis[0].y1).toBeCloseTo(l.plot.y + l.plot.h, 6);
    expect(l.categories.map((c) => c.text)).toEqual(['A', 'B']);
    expect(l.ticks[0].anchor).toBe('end');
    expect(l.ticks[0].color).toBe(CHROME.light.muted);
    // The plot moves right and up to make room for the labels.
    expect(l.plot.x).toBeGreaterThan(16);
    expect(l.plot.y + l.plot.h).toBeLessThan(284);
  });

  it('thins category labels that would run into each other', () => {
    const labels = Array.from({ length: 60 }, (_, i) => `Week ${i + 1}`);
    const l = layoutChart({ labels, series: [{ name: 's', values: labels.map((_, i) => i) }] }, bare({ type: 'bar', axis: true }));
    expect(l.series[0].bars).toHaveLength(59);
    expect(l.categories.length).toBeLessThan(15);
    expect(l.categories[0].text).toBe('Week 1');
  });

  it('lays the legend out in a row and wraps it when it runs out of width', () => {
    const wide = layoutChart(TWO, bare({ type: 'bar', legend: true }));
    expect(wide.legend.map((i) => i.label.text)).toEqual(['one', 'two']);
    expect(wide.legend[0].y).toBe(wide.legend[1].y);
    expect(wide.legend[1].x).toBeGreaterThan(wide.legend[0].x);
    expect(wide.plot.y).toBe(16 + 18 + 8);
    const series = Array.from({ length: 8 }, (_, i) => ({ name: `A long series name ${i}`, values: [1, 2] }));
    const narrow = layoutChart({ labels: ['A', 'B'], series }, bare({ type: 'bar', legend: true, width: 300 }));
    const rows = new Set(narrow.legend.map((i) => i.y));
    expect(rows.size).toBeGreaterThan(1);
    for (const item of narrow.legend) expect(item.x).toBeGreaterThanOrEqual(16);
  });

  it('uses the dark theme colours and can leave the frame clear', () => {
    const dark = layoutChart(ONE, bare({ type: 'bar', theme: 'dark', axis: true }));
    expect(dark.background).toBe(CHROME.dark.background);
    expect(dark.ticks[0].color).toBe(CHROME.dark.muted);
    const clear = layoutChart(ONE, bare({ type: 'bar', background: false }));
    expect(clear.background).toBeNull();
    expect(clear.backdrop).toBe(CHROME.light.background);
  });
});

describe('line, area and scatter charts', () => {
  const data: ChartData = { labels: ['a', 'b', 'c', 'd'], series: [{ name: 's', values: [0, 10, 20, 10] }] };

  it('draws a line through the middle of each slot', () => {
    const l = layoutChart(data, bare({ type: 'line' }));
    // Four slots of 92 px across a 368 px plot; values 0 to 20 over 268 px.
    expect(l.series[0].lines).toEqual([[62, 284, 154, 150, 246, 16, 338, 150]]);
    expect(l.series[0].dots).toHaveLength(4);
    expect(l.series[0].dots[2]).toEqual({ cx: 246, cy: 16, r: 3, name: 'c', value: 20 });
    expect(l.series[0].areas).toEqual([]);
  });

  it('breaks the line at an empty cell', () => {
    const l = layoutChart({ labels: ['a', 'b', 'c', 'd', 'e'], series: [{ name: 's', values: [1, 2, null, 4, 5] }] }, bare({ type: 'line' }));
    expect(l.series[0].lines).toHaveLength(2);
    expect(l.series[0].lines[0]).toHaveLength(4);
    expect(l.series[0].dots).toHaveLength(4);
  });

  it('drops the dots on long lines', () => {
    const labels = Array.from({ length: 40 }, (_, i) => String(i));
    const l = layoutChart({ labels, series: [{ name: 's', values: labels.map((_, i) => i) }] }, bare({ type: 'line' }));
    expect(l.series[0].dots).toHaveLength(0);
    expect(l.series[0].lines[0]).toHaveLength(80);
  });

  it('closes an area down to the zero line', () => {
    const l = layoutChart(data, bare({ type: 'area' }));
    const area = l.series[0].areas[0];
    expect(area.slice(0, 8)).toEqual(l.series[0].lines[0]);
    expect(area.slice(8)).toEqual([338, 284, 62, 284]);
    expect(l.series[0].dots).toHaveLength(0);
  });

  it('gives a scatter chart a real x axis when the labels are numbers', () => {
    const l = layoutChart({ labels: ['0', '50', '100'], series: [{ name: 's', values: [0, 10, 20] }] }, bare({ type: 'scatter' }));
    expect(l.series[0].lines).toEqual([]);
    expect(l.series[0].dots.map((d) => [d.cx, d.cy])).toEqual([[16, 284], [200, 150], [384, 16]]);
    expect(l.series[0].dots[0].r).toBe(4);
    expect(l.notes).toEqual([]);
  });

  it('spaces scatter points evenly when the labels are text, and says so', () => {
    const l = layoutChart(data, bare({ type: 'scatter' }));
    expect(l.series[0].dots.map((d) => d.cx)).toEqual([62, 154, 246, 338]);
    expect(l.notes).toEqual(['The first column is not all numbers, so the points are spaced evenly.']);
  });
});

describe('donut charts', () => {
  const data: ChartData = { labels: ['a', 'b', 'c'], series: [{ name: 'share', values: [50, 25, 25] }] };

  it('sweeps clockwise from 12 o\'clock in proportion to each value', () => {
    const l = layoutChart(data, bare({ type: 'donut' }));
    const arcs = l.series[0].arcs;
    expect(arcs).toHaveLength(3);
    expect(arcs[0].start).toBeCloseTo(-Math.PI / 2, 10);
    expect(arcs[0].end).toBeCloseTo(Math.PI / 2, 10);
    expect(arcs[1].end).toBeCloseTo(Math.PI, 10);
    expect(arcs[2].end).toBeCloseTo((3 * Math.PI) / 2, 10);
    expect(arcs[0].cx).toBe(200);
    expect(arcs[0].cy).toBe(150);
    expect(arcs[0].r).toBe(134);
    expect(arcs[0].inner).toBe(0.6);
    expect(arcs.map((a) => a.color)).toEqual(PALETTES[0].colors.slice(0, 3));
  });

  it('labels slices with their share', () => {
    const l = layoutChart(data, bare({ type: 'donut', valueLabels: true }));
    expect(l.values.map((v) => v.text)).toEqual(['50%', '25%', '25%']);
    // The first slice is centred on 3 o'clock.
    expect(l.values[0].x).toBeCloseTo(200 + 134 * 0.8, 6);
    expect(l.values[0].y).toBeCloseTo(150, 6);
  });

  it('uses the first series, leaves out values at or below zero, and says both', () => {
    const l = layoutChart({ labels: ['a', 'b', 'c'], series: [{ name: 'one', values: [3, 0, -2] }, { name: 'two', values: [1, 1, 1] }] }, bare({ type: 'donut' }));
    expect(l.series).toHaveLength(1);
    expect(l.series[0].arcs).toHaveLength(1);
    expect(l.series[0].arcs[0].end - l.series[0].arcs[0].start).toBeCloseTo(Math.PI * 2, 10);
    expect(l.notes).toEqual(['A donut shows one series. This one uses "one".', '2 values at or below zero left out: a donut can only show positive parts.']);
  });

  it('lists the slices in the legend', () => {
    const l = layoutChart(data, bare({ type: 'donut', legend: true }));
    expect(l.legend.map((i) => i.label.text)).toEqual(['a', 'b', 'c']);
    expect(l.legend.map((i) => i.color)).toEqual(l.series[0].arcs.map((a) => a.color));
  });
});

describe('layoutChart', () => {
  it('is pure: the same input gives the same model', () => {
    expect(layoutChart(TWO, DEFAULT_CHART)).toEqual(layoutChart(TWO, DEFAULT_CHART));
  });

  it('keeps every mark inside the frame', () => {
    for (const type of ['bar', 'line', 'area', 'scatter', 'donut'] as const) {
      for (const horizontal of [false, true]) {
        const l = layoutChart(TWO, { ...DEFAULT_CHART, type, horizontal, valueLabels: true });
        for (const s of l.series) {
          for (const b of s.bars) {
            expect(b.x).toBeGreaterThanOrEqual(0);
            expect(b.y).toBeGreaterThanOrEqual(0);
            expect(b.x + b.w).toBeLessThanOrEqual(l.width + 0.001);
            expect(b.y + b.h).toBeLessThanOrEqual(l.height + 0.001);
          }
          for (const d of s.dots) {
            expect(d.cx).toBeGreaterThanOrEqual(0);
            expect(d.cx).toBeLessThanOrEqual(l.width);
            expect(d.cy).toBeGreaterThanOrEqual(0);
            expect(d.cy).toBeLessThanOrEqual(l.height);
          }
        }
        for (const t of l.values) {
          expect(t.y).toBeGreaterThan(0);
          expect(t.y).toBeLessThan(l.height);
        }
      }
    }
  });

  it('copes with no data and with odd sizes', () => {
    const empty = layoutChart({ labels: [], series: [] }, DEFAULT_CHART);
    expect(empty.series).toEqual([]);
    expect(countMarks(layoutChart({ labels: [], series: [] }, bare({ type: 'donut' })))).toBe(0);
    const tiny = layoutChart(ONE, { ...DEFAULT_CHART, width: 1, height: NaN });
    expect(tiny.width).toBe(120);
    expect(tiny.height).toBe(DEFAULT_CHART.height);
    expect(layoutChart(ONE, { ...DEFAULT_CHART, palette: [] }).series[0].color).toBe(DEFAULT_CHART.palette[0]);
  });

  it('counts the layers a chart becomes', () => {
    const l = layoutChart(TWO, bare({ type: 'bar', axis: true, grid: true, legend: true, valueLabels: true }));
    // 5 gridlines, 1 axis, 5 ticks, 2 categories, 4 bars, 4 value labels, 2 swatches and 2 legend labels.
    expect(countMarks(l)).toBe(25);
  });

  it('picks readable text for a fill', () => {
    expect(textOn('#12181F')).toBe('#FFFFFF');
    expect(textOn('#F4D35E')).toBe('#12181F');
    // Mid-tones, where white looks natural but is hard to read: 2.4 to 1 against 7.5 to 1 on the first.
    expect(textOn('#C99BB7')).toBe('#12181F');
    expect(textOn('#FF7043')).toBe('#12181F');
    expect(textOn('#6A4366')).toBe('#FFFFFF');
  });

  it('keeps labels above 4.2 to 1, the most two text colours can promise, on every palette colour', () => {
    for (const palette of PALETTES) {
      for (const color of palette.colors) {
        expect(contrastRatio(hexToRgb(textOn(color)) as RGB, hexToRgb(color) as RGB), `${palette.id} ${color}`).toBeGreaterThanOrEqual(4.2);
      }
    }
  });
});
