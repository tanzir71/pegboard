import { describe, expect, it } from 'vitest';
import { flowSvg, type FlowPicture } from './FlowStage';

const layers = [
  { x: 0, y: 0, w: 200, h: 100 },
  { x: 400, y: 0, w: 200, h: 100 },
  { x: 800, y: 0, w: 200, h: 100 },
];
const style: FlowPicture = { style: 'elbow', start: 'none', end: 'arrow', weight: 2, color: '#0D99FF', dash: 'solid', label: '' };
const dashes = (svg: string) => svg.match(/stroke-dasharray="[^"]*"/g) ?? [];

describe('flowSvg', () => {
  it('draws a solid line with no dash', () => {
    expect(dashes(flowSvg(layers, 'chain', style, 312, 136))).toEqual([]);
  });

  it('draws dashed and dotted lines differently, on every connector', () => {
    const dashed = dashes(flowSvg(layers, 'chain', { ...style, dash: 'dashed' }, 312, 136));
    const dotted = dashes(flowSvg(layers, 'chain', { ...style, dash: 'dotted' }, 312, 136));
    expect(dashed).toHaveLength(2);
    expect(dotted).toHaveLength(2);
    expect(dotted[0]).not.toBe(dashed[0]);
  });
});
