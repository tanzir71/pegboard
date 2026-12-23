import { describe, expect, it } from 'vitest';
import { luminance } from '@ofp/shared';
import { DEFAULT_TINT, RATIOS, boxSize, cleanSeed, cornerShare, crossOf, layerSeed, photoSize, picsumUrl, randomSeed, ratioText, wirePalette, wireframeSpec } from './placeholders';

describe('seeds', () => {
  it('cleans a seed down to what is safe in a URL path', () => {
    expect(cleanSeed('  My seed / 01 ')).toBe('My-seed-01');
    expect(cleanSeed('team_photos')).toBe('team_photos');
    expect(cleanSeed('../../etc?x=1')).toBe('etc-x-1');
    expect(cleanSeed('***')).toBe('pegboard');
    expect(cleanSeed('a'.repeat(80))).toHaveLength(40);
  });
  it('gives each layer its own seed from the base seed', () => {
    expect(layerSeed('team', 0)).toBe('team-1');
    expect(layerSeed('team', 11)).toBe('team-12');
    expect(layerSeed(' ', 2)).toBe('pegboard-3');
    expect(layerSeed('team', 3)).toBe(layerSeed('team', 3));
  });
  it('rolls a readable seed', () => {
    expect(randomSeed(() => 0)).toBe('amber-100');
    expect(randomSeed(() => 0.999)).toBe('pine-999');
    expect(randomSeed(() => 0.5)).toBe('island-550');
  });
});

describe('picsumUrl', () => {
  it('builds the seeded URL', () => {
    expect(picsumUrl({ seed: 'meadow-482-1', width: 640, height: 400 })).toBe('https://picsum.photos/seed/meadow-482-1/640/400');
  });
  it('adds greyscale and blur on request', () => {
    expect(picsumUrl({ seed: 's', width: 10, height: 20, grayscale: true })).toBe('https://picsum.photos/seed/s/10/20?grayscale');
    expect(picsumUrl({ seed: 's', width: 10, height: 20, blur: 3 })).toBe('https://picsum.photos/seed/s/10/20?blur=3');
    expect(picsumUrl({ seed: 's', width: 10, height: 20, grayscale: true, blur: 3 })).toBe('https://picsum.photos/seed/s/10/20?grayscale&blur=3');
  });
  it('rounds sizes, keeps blur in range and cleans the seed', () => {
    expect(picsumUrl({ seed: 'a b', width: 99.6, height: 0, blur: 99 })).toBe('https://picsum.photos/seed/a-b/100/1?blur=10');
    expect(picsumUrl({ seed: 's', width: 5, height: 5, blur: -2 })).toBe('https://picsum.photos/seed/s/5/5');
  });
});

describe('photoSize', () => {
  it('asks for twice the layer size', () => {
    expect(photoSize(320, 200)).toEqual({ width: 640, height: 400 });
    expect(photoSize(47.5, 47.5)).toEqual({ width: 95, height: 95 });
  });
  it('caps the longer side at 2000 px and keeps the proportions', () => {
    expect(photoSize(1600, 900)).toEqual({ width: 2000, height: 1125 });
    expect(photoSize(100, 3000)).toEqual({ width: 67, height: 2000 });
    expect(photoSize(5000, 5000)).toEqual({ width: 2000, height: 2000 });
  });
  it('never asks for less than one pixel', () => {
    expect(photoSize(0, 0)).toEqual({ width: 2, height: 2 });
    expect(photoSize(1, 4000)).toEqual({ width: 1, height: 2000 });
  });
});

describe('wireframeSpec', () => {
  it('writes the size as the label and scales the type to the box', () => {
    expect(wireframeSpec(320, 200)).toEqual({ label: '320 × 200', fontSize: 24, pad: 12, stroke: 1, showLabel: true });
    expect(wireframeSpec(1200, 600)).toEqual({ label: '1200 × 600', fontSize: 32, pad: 16, stroke: 2, showLabel: true });
    expect(wireframeSpec(100, 40)).toEqual({ label: '100 × 40', fontSize: 10, pad: 5, stroke: 1, showLabel: true });
  });
  it('can say the proportions or own words, and falls back to the size for empty words', () => {
    expect(wireframeSpec(1600, 900, 'ratio').label).toBe('16:9');
    expect(wireframeSpec(320, 200, 'text', ' Team photo ').label).toBe('Team photo');
    expect(wireframeSpec(320, 200, 'text', '  ').label).toBe('320 × 200');
    expect(wireframeSpec(120, 200, 'text', 'A label far too long for the box').showLabel).toBe(false);
  });
  it('rounds the size in the label', () => {
    expect(wireframeSpec(319.6, 200.4).label).toBe('320 × 200');
  });
  it('hides the label when the box cannot hold readable type', () => {
    expect(wireframeSpec(48, 48).showLabel).toBe(false);
    expect(wireframeSpec(200, 16).showLabel).toBe(false);
    expect(wireframeSpec(48, 48).fontSize).toBe(8);
  });
});

describe('proportions', () => {
  it('names the common ones and writes the rest as a number', () => {
    for (const r of RATIOS) expect(ratioText(r.width * 80, r.height * 80)).toBe(r.id);
    expect(ratioText(375, 667)).toBe('9:16');
    expect(ratioText(1200, 630)).toBe('1.9:1');
    expect(ratioText(630, 1200)).toBe('1:1.9');
  });
  it('makes a box from the longest side', () => {
    expect(boxSize('16:9', 480)).toEqual({ width: 480, height: 270 });
    expect(boxSize('9:16', 480)).toEqual({ width: 270, height: 480 });
    expect(boxSize('no', 0)).toEqual({ width: 8, height: 6 });
  });
});

describe('wirePalette', () => {
  it('steps the cross and the label away from a light tint, the label further', () => {
    const p = wirePalette(DEFAULT_TINT);
    expect(luminance(p.line)).toBeLessThan(luminance(p.tint));
    expect(luminance(p.text)).toBeLessThan(luminance(p.line));
  });
  it('steps towards white on a dark tint', () => {
    const p = wirePalette('#1D2026');
    expect(luminance(p.line)).toBeGreaterThan(luminance(p.tint));
    expect(luminance(p.text)).toBeGreaterThan(luminance(p.line));
  });
  it('falls back to the default tint for a bad colour', () => {
    expect(wirePalette('nope').tint).toEqual(wirePalette(DEFAULT_TINT).tint);
  });
});

describe('crossOf', () => {
  it('draws both diagonals', () => {
    expect(crossOf(320, 200)).toEqual({ path: 'M 0 0 L 320 200 M 320 0 L 0 200', x: 0, y: 0 });
    expect(crossOf(10.123, 5.5).path).toBe('M 0 0 L 10.12 5.5 M 10.12 0 L 0 5.5');
  });
  it('ends on the outline of an oval and of rounded corners', () => {
    const [x, y] = [29.29, 14.64];
    expect(crossOf(200, 100, 'oval')).toEqual({ path: `M ${x} ${y} L 170.71 85.36 M 170.71 ${y} L ${x} 85.36`, x, y });
    // Half of a square's side as the radius is the same circle.
    expect(crossOf(100, 100, [50, 50, 50, 50])).toEqual(crossOf(100, 100, 'oval'));
    for (const [w, h, r] of [[320, 200, 24], [400, 40, 20], [90, 300, 45]]) {
      const s = cornerShare(w, h, r);
      expect(Math.hypot(s * w - r, s * h - r)).toBeCloseTo(r, 6);
      expect(s * w).toBeLessThanOrEqual(r);
      expect(s * h).toBeLessThanOrEqual(r);
    }
    expect(crossOf(320, 200, [0, 0, 24, 0]).path).toMatch(/^M 0 0 L 31\d\.\d+ 19\d\.\d+ M 320 0 L 0 200$/);
  });
});
