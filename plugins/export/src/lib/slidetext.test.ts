import { describe, expect, it } from 'vitest';
import { applyTextCase, boxFromTransform, letterSpacingPx, lineHeightPx, overlaps, type Matrix } from './slidetext';

/** Figma's transform for a layer rotated by `deg` (counter-clockwise, as its rotation field reads) with its origin at x, y. */
const rotated = (deg: number, x: number, y: number): Matrix => {
  const r = (deg * Math.PI) / 180;
  return [
    [Math.cos(r), Math.sin(r), x],
    [-Math.sin(r), Math.cos(r), y],
  ];
};

describe('boxFromTransform', () => {
  it('places an unrotated layer relative to its frame', () => {
    const box = boxFromTransform([[1, 0, 540], [0, 1, 380]], 200, 40, { x: 500, y: 300 });
    expect(box).toEqual({ x: 40, y: 80, width: 200, height: 40, rotation: 0, flipped: false });
  });

  it('turns a counter-clockwise Figma rotation into a clockwise angle', () => {
    expect(boxFromTransform(rotated(90, 0, 0), 100, 20, { x: 0, y: 0 }).rotation).toBe(270);
    expect(boxFromTransform(rotated(-90, 0, 0), 100, 20, { x: 0, y: 0 }).rotation).toBe(90);
    expect(boxFromTransform(rotated(-30, 0, 0), 100, 20, { x: 0, y: 0 }).rotation).toBe(30);
    expect(boxFromTransform(rotated(180, 0, 0), 100, 20, { x: 0, y: 0 }).rotation).toBe(180);
  });

  it('keeps the centre of a rotated layer where it is on the canvas', () => {
    // 100 x 20 turned a quarter clockwise around its origin at (300, 100): the centre lands at (290, 150).
    const box = boxFromTransform(rotated(-90, 300, 100), 100, 20, { x: 0, y: 0 });
    expect(box.x + box.width / 2).toBeCloseTo(290, 6);
    expect(box.y + box.height / 2).toBeCloseTo(150, 6);
    expect(box.x).toBe(240);
    expect(box.y).toBe(140);
  });

  it('flags mirrored layers', () => {
    expect(boxFromTransform([[-1, 0, 100], [0, 1, 0]], 50, 50, { x: 0, y: 0 }).flipped).toBe(true);
    expect(boxFromTransform(rotated(45, 0, 0), 50, 50, { x: 0, y: 0 }).flipped).toBe(false);
  });
});

describe('text values', () => {
  it('applies text case', () => {
    expect(applyTextCase('Start free trial', 'UPPER')).toBe('START FREE TRIAL');
    expect(applyTextCase('Start FREE', 'LOWER')).toBe('start free');
    expect(applyTextCase('start free trial\nno card-needed', 'TITLE')).toBe('Start Free Trial\nNo Card-Needed');
    expect(applyTextCase('Kept as is', 'ORIGINAL')).toBe('Kept as is');
    expect(applyTextCase('Kept as is', 'SMALL_CAPS')).toBe('Kept as is');
  });

  it('converts letter spacing to px', () => {
    expect(letterSpacingPx({ unit: 'PIXELS', value: 0.5 }, 16)).toBe(0.5);
    expect(letterSpacingPx({ unit: 'PERCENT', value: -2 }, 40)).toBe(-0.8);
    expect(letterSpacingPx({ unit: 'PERCENT', value: 0 }, 40)).toBe(0);
  });

  it('converts line height to px and leaves auto alone', () => {
    expect(lineHeightPx({ unit: 'PIXELS', value: 28 }, 20)).toBe(28);
    expect(lineHeightPx({ unit: 'PERCENT', value: 150 }, 20)).toBe(30);
    expect(lineHeightPx({ unit: 'AUTO' }, 20)).toBeNull();
  });
});

describe('overlaps', () => {
  const frame = { x: 0, y: 0, width: 100, height: 100 };
  it('is true for boxes that share area', () => {
    expect(overlaps({ x: 90, y: 90, width: 50, height: 50 }, frame)).toBe(true);
    expect(overlaps({ x: 10, y: 10, width: 5, height: 5 }, frame)).toBe(true);
  });
  it('is false for boxes that only touch or sit apart', () => {
    expect(overlaps({ x: 100, y: 0, width: 50, height: 50 }, frame)).toBe(false);
    expect(overlaps({ x: -80, y: -80, width: 50, height: 50 }, frame)).toBe(false);
  });
});
