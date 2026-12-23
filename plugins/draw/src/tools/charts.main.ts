// Charts, sandbox side: builds a chart layout as named native layers, and reads a palette from the selection.
import { rgbToHex } from '@ofp/shared';
import { firstSolid, pause } from '@ofp/sandbox';
import { finish, paint } from '../canvas';
import { AREA_OPACITY, LINE_WEIGHT, type ChartLayout, type LineMark, type TextMark } from '../lib/chartLayout';
import { polylinePath } from '../lib/geometry';

const TITLES: Record<string, string> = { bar: 'Bar chart', line: 'Line chart', area: 'Area chart', scatter: 'Scatter chart', donut: 'Donut chart' };

async function drawChart(layout: ChartLayout): Promise<number> {
  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
  await figma.loadFontAsync({ family: 'Inter', style: 'Medium' });

  const frame = figma.createFrame();
  frame.name = TITLES[layout.type] || 'Chart';
  frame.resize(layout.width, layout.height);
  frame.fills = layout.background ? [paint(layout.background)] : [];
  frame.clipsContent = false;

  let made = 0;
  const tick = async () => {
    made++;
    if (made % 200 === 0) await pause();
  };

  const line = (m: LineMark): LineNode => {
    const node = figma.createLine();
    frame.appendChild(node);
    const dx = m.x2 - m.x1;
    const dy = m.y2 - m.y1;
    const length = Math.sqrt(dx * dx + dy * dy);
    node.resize(Math.max(0.01, length), 0);
    // A line layer runs along its own x axis, so turn that axis to point from the start to the end.
    const ux = length === 0 ? 1 : dx / length;
    const uy = length === 0 ? 0 : dy / length;
    node.relativeTransform = [
      [ux, -uy, m.x1],
      [uy, ux, m.y1],
    ];
    node.strokes = [paint(m.color)];
    node.strokeWeight = 1;
    return node;
  };

  const text = (m: TextMark): TextNode => {
    const node = figma.createText();
    node.fontName = { family: 'Inter', style: m.weight === 500 ? 'Medium' : 'Regular' };
    node.fontSize = m.size;
    node.characters = m.text;
    node.fills = [paint(m.color)];
    frame.appendChild(node);
    // The model says which edge of the text sits on the point; the real width of the layer decides the rest.
    node.x = m.x - (m.anchor === 'middle' ? node.width / 2 : m.anchor === 'end' ? node.width : 0);
    node.y = m.y - (m.baseline === 'middle' ? node.height / 2 : m.baseline === 'bottom' ? node.height : 0);
    return node;
  };

  const path = (flat: number[], closed: boolean): VectorNode => {
    const node = figma.createVector();
    frame.appendChild(node);
    node.vectorPaths = [{ windingRule: closed ? 'NONZERO' : 'NONE', data: polylinePath(flat, closed) }];
    return node;
  };

  const group = (nodes: SceneNode[], name: string): void => {
    if (nodes.length === 0) return;
    figma.group(nodes, frame).name = name;
  };

  // Bottom to top: gridlines, the series, the axis, then every label.
  const grid: SceneNode[] = [];
  for (const m of layout.grid) {
    const node = line(m);
    node.name = 'Gridline';
    grid.push(node);
    await tick();
  }
  group(grid, 'Gridlines');

  for (const s of layout.series) {
    const marks: SceneNode[] = [];
    const color = paint(s.color);
    for (const a of s.areas) {
      const node = path(a, true);
      node.name = 'Area';
      node.fills = [paint(s.color, AREA_OPACITY)];
      node.strokes = [];
      marks.push(node);
      await tick();
    }
    for (const l of s.lines) {
      const node = path(l, false);
      node.name = 'Line';
      node.fills = [];
      node.strokes = [color];
      node.strokeWeight = LINE_WEIGHT;
      node.strokeJoin = 'ROUND';
      node.strokeCap = 'ROUND';
      marks.push(node);
      await tick();
    }
    for (const b of s.bars) {
      const node = figma.createRectangle();
      frame.appendChild(node);
      node.name = b.name || 'Bar';
      node.resize(Math.max(0.01, b.w), Math.max(0.01, b.h));
      node.x = b.x;
      node.y = b.y;
      node.fills = [color];
      marks.push(node);
      await tick();
    }
    for (const d of s.dots) {
      const node = figma.createEllipse();
      frame.appendChild(node);
      node.name = d.name || 'Point';
      node.resize(d.r * 2, d.r * 2);
      node.x = d.cx - d.r;
      node.y = d.cy - d.r;
      node.fills = [color];
      marks.push(node);
      await tick();
    }
    for (const a of s.arcs) {
      // A native ellipse arc keeps its handles, so a slice can still be dragged wider or narrower afterwards.
      const node = figma.createEllipse();
      frame.appendChild(node);
      node.name = a.name || 'Slice';
      node.resize(a.r * 2, a.r * 2);
      node.x = a.cx - a.r;
      node.y = a.cy - a.r;
      node.arcData = { startingAngle: a.start, endingAngle: a.end, innerRadius: a.inner };
      node.fills = [paint(a.color)];
      marks.push(node);
      await tick();
    }
    group(marks, s.name || 'Series');
  }

  const axis: SceneNode[] = [];
  for (const m of layout.axis) {
    const node = line(m);
    node.name = 'Axis';
    axis.push(node);
    await tick();
  }
  group(axis, 'Axis');

  const axisLabels: SceneNode[] = [];
  for (const m of layout.ticks.concat(layout.categories)) {
    axisLabels.push(text(m));
    await tick();
  }
  group(axisLabels, 'Axis labels');

  const values: SceneNode[] = [];
  for (const m of layout.values) {
    values.push(text(m));
    await tick();
  }
  group(values, 'Value labels');

  const legend: SceneNode[] = [];
  for (const item of layout.legend) {
    const swatch = figma.createRectangle();
    frame.appendChild(swatch);
    swatch.name = 'Swatch';
    swatch.resize(item.size, item.size);
    swatch.x = item.x;
    swatch.y = item.y;
    swatch.fills = [paint(item.color)];
    legend.push(swatch, text(item.label));
    await tick();
    await tick();
  }
  group(legend, 'Legend');

  finish(frame);
  return made;
}

export const chartsHandlers = {
  /** The solid fills of the selected layers, in order and without repeats, as a palette. */
  'charts.palette': (): string[] => {
    const out: string[] = [];
    for (const node of figma.currentPage.selection) {
      const fill = 'fills' in node ? firstSolid(node.fills) : null;
      if (!fill) continue;
      const hex = rgbToHex({ r: fill.r, g: fill.g, b: fill.b });
      if (out.indexOf(hex) === -1) out.push(hex);
    }
    if (out.length === 0) throw new Error('Select one or more layers with a solid fill to use their colours.');
    return out.slice(0, 12);
  },
  /** Build the chart on the canvas from the layout the panel previewed. */
  'charts.draw': async (p: { layout: ChartLayout }): Promise<{ layers: number }> => {
    return { layers: await drawChart(p.layout) };
  },
};
