import { describe, expect, it } from 'vitest';
import { clearSpot } from './place';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('clearSpot', () => {
  it('stays where it was wanted when nothing is there', () => {
    expect(clearSpot(box(180, 0, 400, 300), [box(0, 0, 100, 100)], 80)).toEqual({ x: 180, y: 0 });
  });
  it('moves past everything it would cover, in order', () => {
    const row = [box(700, 50, 200, 100), box(0, 0, 100, 100), box(200, 0, 300, 100)];
    expect(clearSpot(box(180, 0, 400, 300), row, 80)).toEqual({ x: 980, y: 0 });
  });
  it('uses a hole that is wide enough and ignores layers above or below', () => {
    expect(clearSpot(box(180, 0, 200, 300), [box(200, 0, 100, 100), box(700, 0, 100, 100)], 80)).toEqual({ x: 380, y: 0 });
    expect(clearSpot(box(180, 0, 200, 300), [box(200, 400, 100, 100), box(200, -200, 100, 100)], 80)).toEqual({ x: 180, y: 0 });
  });
  it('leaves the section that holds the layer', () => {
    expect(clearSpot(box(180, 100, 400, 300), [box(-100, 0, 2000, 1000), box(0, 100, 100, 100)], 80)).toEqual({ x: 1980, y: 100 });
  });
});
