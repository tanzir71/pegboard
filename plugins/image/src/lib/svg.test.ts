import { describe, expect, it } from 'vitest';
import { countPaths, countPoints, fillColours, finishSvg } from './svg';

// The shape of what imagetracerjs 1.2.6 writes.
const RAW =
  '<svg width="16" height="16" version="1.1" xmlns="http://www.w3.org/2000/svg" desc="Created with imagetracer.js version 1.2.6" >' +
  '<path fill="rgb(0,0,0)" stroke="rgb(0,0,0)" stroke-width="1" opacity="1" d="M 4 4.123456 L 12 4 L 12 12 Q 8 13.5 4 12 Z " />' +
  '<path fill="rgb(0,0,0)" stroke="rgb(0,0,0)" stroke-width="1" opacity="0" d="M 0 0 L 16 0 L 16 16 L 0 16 Z " />' +
  '<path fill="rgb(255,0,0)" stroke="rgb(255,0,0)" stroke-width="1" opacity="0.5019607843137255" d="M 1 1 L 2 1 L 2 2 Z " />' +
  '</svg>';

describe('finishSvg', () => {
  it('adds a viewBox, drops invisible shapes and rounds coordinates', () => {
    const svg = finishSvg(RAW, { width: 16, height: 16, stroke: true });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">')).toBe(true);
    expect(svg).not.toContain('opacity="0"');
    expect(svg).not.toContain('opacity="1"');
    expect(svg).not.toContain('desc=');
    expect(svg).toContain('M 4 4.12 L 12 4');
    expect(svg).toContain('opacity="0.5"');
    expect(svg).toContain('stroke="rgb(0,0,0)" stroke-width="1" d="M 4');
    expect(svg).toContain(' Z" />');
    expect(countPaths(svg)).toBe(2);
  });
  it('removes strokes when gaps are not being closed', () => {
    const svg = finishSvg(RAW, { width: 16, height: 16, stroke: false });
    expect(svg).not.toContain('stroke');
    expect(svg).toContain('<path fill="rgb(0,0,0)" d="M 4 4.12');
  });
});

describe('counting', () => {
  it('counts paths, anchor points and colours', () => {
    expect(countPaths(RAW)).toBe(3);
    expect(countPoints(RAW)).toBe(8);
    expect(fillColours(RAW)).toEqual(['rgb(0,0,0)', 'rgb(255,0,0)']);
    expect(countPaths('<svg></svg>')).toBe(0);
    expect(countPoints('<svg></svg>')).toBe(0);
  });
});
