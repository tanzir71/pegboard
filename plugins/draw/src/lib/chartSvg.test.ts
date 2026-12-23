import { describe, expect, it } from 'vitest';
import type { ChartData } from './chartData';
import { CHROME, DEFAULT_CHART, layoutChart, type ChartOptions } from './chartLayout';
import { chartSvg } from './chartSvg';

const bare = (o: Partial<ChartOptions>): ChartOptions => ({ ...DEFAULT_CHART, width: 400, height: 300, axis: false, grid: false, legend: false, valueLabels: false, ...o });
const ONE: ChartData = { labels: ['A', 'B'], series: [{ name: 's', values: [10, 20] }] };
const TWO: ChartData = { labels: ['A', 'B'], series: [{ name: 'one', values: [10, 20] }, { name: 'two', values: [5, 15] }] };

describe('chartSvg', () => {
  it('draws one element per mark', () => {
    const l = layoutChart(TWO, bare({ type: 'bar', axis: true, grid: true, legend: true }));
    const svg = chartSvg(l);
    // Background, four bars and two legend swatches.
    expect(svg.split('<rect').length - 1).toBe(7);
    expect(svg.split('<line').length - 1).toBe(6);
    expect(svg.split('<text').length - 1).toBe(9);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  it('escapes labels', () => {
    const l = layoutChart({ labels: ['<b>&"'], series: [{ name: '<script>', values: [1] }] }, bare({ type: 'bar', axis: true, legend: true }));
    const svg = chartSvg(l);
    expect(svg.includes('<script>')).toBe(false);
    expect(svg.includes('&lt;script&gt;')).toBe(true);
    expect(svg.includes('&lt;b&gt;&amp;&quot;')).toBe(true);
  });

  it('paints the backdrop only when asked, for a clear frame', () => {
    const l = layoutChart(ONE, bare({ type: 'line', background: false }));
    expect(chartSvg(l).includes('<rect')).toBe(false);
    expect(chartSvg(l, { backdrop: true }).includes(`<rect width="400" height="300" fill="${CHROME.light.background}"/>`)).toBe(true);
  });

  it('draws lines, areas, dots and arcs', () => {
    const line = chartSvg(layoutChart(ONE, bare({ type: 'area', background: false })));
    expect(line.includes('fill-opacity="0.22"')).toBe(true);
    expect(line.includes('stroke-width="2"')).toBe(true);
    const donut = chartSvg(layoutChart(ONE, bare({ type: 'donut', background: false })));
    expect(donut.split('<path').length - 1).toBe(2);
    expect(chartSvg(layoutChart(ONE, bare({ type: 'scatter', background: false }))).split('<circle').length - 1).toBe(2);
  });
});
