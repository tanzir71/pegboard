import { describe, expect, it } from 'vitest';
import { NO_EDGES, edgesOf, type Edges } from './edges';
import { CENTRE, bandsOf, dragFocus, howToResize, lay, ownSize, resizedPath, sizesOf, uniquePaths } from './resize';
import { SIZES } from './sizes';

const POST = { width: 1080, height: 1080 };
const STORY = { width: 1080, height: 1920 };
const BANNER = { width: 728, height: 90 };
const plain: Edges = { top: '#FFFFFF', right: '#FFFFFF', bottom: '#112233', left: '#FFFFFF' };

const pixels = (width: number, height: number, at: (x: number, y: number) => number[]) => {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.set(at(x, y), (y * width + x) * 4);
  return out;
};

describe('the edges of a design', () => {
  it('finds one colour an edge', () => {
    const top = [250, 250, 250, 255];
    const bottom = [10, 20, 30, 255];
    expect(edgesOf(pixels(20, 20, (_x, y) => (y < 10 ? top : bottom)), 20, 20)).toEqual({ top: '#FAFAFA', right: null, bottom: '#0A141E', left: null });
  });

  it('leaves out an edge a photo or a shape runs over', () => {
    const edges = edgesOf(pixels(40, 40, (x, y) => (y < 5 && x < 12 ? [200, 0, 0, 255] : [255, 255, 255, 255])), 40, 40);
    expect(edges.top).toBeNull();
    expect(edges.bottom).toBe('#FFFFFF');
  });

  it('forgives the odd pixel and a faint gradient', () => {
    const edges = edgesOf(pixels(100, 100, (x, y) => (x === 50 && y === 1 ? [0, 0, 0, 255] : [240 + (x % 4), 240, 240, 255])), 100, 100);
    expect(edges.top).not.toBeNull();
  });

  it('does not carry on an edge that is see-through', () => {
    expect(edgesOf(pixels(20, 20, () => [255, 255, 255, 0]), 20, 20)).toEqual(NO_EDGES);
    expect(edgesOf(new Uint8ClampedArray(0), 0, 0)).toEqual(NO_EDGES);
  });
});

describe('cropping or adding room', () => {
  it('looks only at the edges that are carried on', () => {
    // A square in a story gets room above and below.
    expect(howToResize('auto', POST, STORY, plain)).toBe('fit');
    expect(howToResize('auto', POST, STORY, { ...plain, left: null })).toBe('fit');
    expect(howToResize('auto', POST, STORY, { ...plain, top: null })).toBe('crop');
    expect(howToResize('auto', POST, BANNER, { ...plain, left: null })).toBe('crop');
  });

  it('does as told, and does nothing to a design of the same shape', () => {
    expect(howToResize('crop', POST, STORY, plain)).toBe('crop');
    expect(howToResize('fit', POST, STORY, NO_EDGES)).toBe('fit');
    expect(howToResize('fit', POST, { width: 400, height: 400 }, plain)).toBe('crop');
  });

  it.each(SIZES.map((s) => [s.id, s] as const))('covers %s fully when cropped and shows all of the design when fitted', (_id, size) => {
    for (const design of [POST, STORY, { width: 1440, height: 900 }, BANNER]) {
      const crop = lay('crop', design, size);
      expect(crop.x).toBeLessThanOrEqual(0.001);
      expect(crop.y).toBeLessThanOrEqual(0.001);
      expect(crop.x + crop.width).toBeGreaterThanOrEqual(size.width - 0.001);
      expect(crop.y + crop.height).toBeGreaterThanOrEqual(size.height - 0.001);
      const fit = lay('fit', design, size);
      expect(fit.x).toBeGreaterThanOrEqual(-0.001);
      expect(fit.y).toBeGreaterThanOrEqual(-0.001);
      expect(fit.width).toBeLessThanOrEqual(size.width + 0.001);
      expect(fit.height).toBeLessThanOrEqual(size.height + 0.001);
      expect(crop.width / crop.height).toBeCloseTo(design.width / design.height, 5);
    }
  });

  it('keeps the focus in view and never shows past the design', () => {
    const design = { width: 2000, height: 1000 };
    expect(lay('crop', design, POST, { x: 0, y: 0.5 }).x).toBe(0);
    const right = lay('crop', design, POST, { x: 1, y: 0.5 });
    expect(right.x + right.width).toBeCloseTo(POST.width);
    expect(lay('crop', design, POST, CENTRE).x).toBeCloseTo((POST.width - 2160) / 2);
  });

  it('drags the design along with the pointer', () => {
    const design = { width: 2000, height: 1000 };
    const before = lay('crop', design, POST, CENTRE);
    const after = lay('crop', design, POST, dragFocus(design, POST, CENTRE, 100, 40));
    expect(after.x - before.x).toBeCloseTo(100);
    expect(after.y).toBeCloseTo(before.y);
    expect(lay('crop', design, POST, dragFocus(design, POST, CENTRE, 9999, 0)).x).toBeCloseTo(0);
  });

  it('fills the room with the colours of the edges, without a gap', () => {
    const [top, bottom] = bandsOf(POST, STORY, plain);
    expect(top).toEqual({ x: 0, y: 0, width: 1080, height: 421, hex: '#FFFFFF' });
    expect(bottom).toEqual({ x: 0, y: 1499, width: 1080, height: 421, hex: '#112233' });
    const [left, right] = bandsOf(POST, { width: 1600, height: 900 }, plain);
    expect(left.width + 900 + right.width).toBe(1602);
    expect(bandsOf(POST, STORY, { ...plain, bottom: null })).toEqual([]);
  });
});

describe('sizes and names', () => {
  it('has ids that differ and numbers that make sense', () => {
    expect(new Set(SIZES.map((s) => s.id)).size).toBe(SIZES.length);
    expect(new Set(SIZES.map((s) => `${s.group} ${s.label}`)).size).toBe(SIZES.length);
    for (const size of SIZES) {
      expect(Number.isInteger(size.width) && size.width > 0 && size.width <= 8000).toBe(true);
      expect(Number.isInteger(size.height) && size.height > 0 && size.height <= 8000).toBe(true);
      expect(ownSize(size.id)).toBeNull();
    }
  });

  it('keeps the sizes of a site together in the list', () => {
    const groups = SIZES.map((s) => s.group).filter((g, i, all) => g !== all[i - 1]);
    expect(new Set(groups).size).toBe(groups.length);
  });

  it('reads own sizes and passes over what it does not know', () => {
    expect(sizesOf(['640x200', 'gone', SIZES[1].id, SIZES[0].id]).map((s) => s.id)).toEqual([SIZES[0].id, SIZES[1].id, '640x200']);
    expect(ownSize('0x10')).toBeNull();
    expect(ownSize('9000x10')).toBeNull();
    expect(ownSize('10x')).toBeNull();
  });

  it('names files so they can be told apart', () => {
    const story = SIZES.find((s) => s.id === 'ig-story');
    if (!story) throw new Error('no story');
    expect(resizedPath('Spring sale / hero', story, { designs: false, groups: false })).toBe('spring-sale-hero-instagram-story-or-reel-1080x1920');
    expect(resizedPath('Spring sale', story, { designs: true, groups: true })).toBe('spring-sale/instagram/story-or-reel-1080x1920');
    expect(resizedPath('///', story, { designs: false, groups: false })).toBe('design-instagram-story-or-reel-1080x1920');
    expect(resizedPath('Sale', sizesOf(['640x200'])[0], { designs: false, groups: false })).toBe('sale-own-size-640x200');
    expect(uniquePaths(['a', 'a', 'b', 'a'])).toEqual(['a', 'a-2', 'b', 'a-3']);
  });
});
