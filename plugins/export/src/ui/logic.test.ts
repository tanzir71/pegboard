import { describe, expect, it } from 'vitest';
import { planFiles } from '../lib/paths';
import {
  BATCH_FORMATS,
  BATCH_PRESETS,
  BATCH_SCALES,
  byIds,
  changeBadge,
  chunkByPixels,
  coloursForQuality,
  densityFolder,
  isOpaque,
  moveItem,
  nameOptionsFor,
  pageFormat,
  pageLabel,
  presetOf,
  sizeArrow,
  smallest,
  tagsFor,
  toggled,
  variantsFor,
} from './logic';

describe('compress decisions', () => {
  it('turns the quality slider into a PNG palette', () => {
    expect([100, 95, 94, 80, 70, 69, 45, 44, 1].map(coloursForQuality)).toEqual([0, 0, 256, 256, 256, 128, 128, 64, 64]);
  });

  it('knows when a picture has no transparency', () => {
    expect(isOpaque(new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255]))).toBe(true);
    expect(isOpaque(new Uint8Array([1, 2, 3, 255, 4, 5, 6, 254]))).toBe(false);
    expect(isOpaque(new Uint8Array([]))).toBe(true);
  });

  it('keeps the smallest candidate and the first on a tie', () => {
    expect(smallest([{ kind: 'png', size: 900 }, { kind: 'webp', size: 300 }, { kind: 'jpg', size: 400 }])).toEqual({ kind: 'webp', size: 300 });
    expect(smallest([{ kind: 'png', size: 300 }, { kind: 'webp', size: 300 }])).toEqual({ kind: 'png', size: 300 });
    expect(smallest([])).toBeNull();
  });

  it('writes a size change in words', () => {
    expect(changeBadge(412000, 96000)).toEqual({ kind: 'pass', text: '\u221277%' });
    expect(changeBadge(1000, 1120)).toEqual({ kind: 'warn', text: '+12%' });
    expect(changeBadge(1000, 1000)).toEqual({ kind: 'neutral', text: 'Same size' });
    expect(changeBadge(1000, 997)).toEqual({ kind: 'neutral', text: 'Same size' });
    expect(changeBadge(0, 50)).toEqual({ kind: 'neutral', text: 'Same size' });
    expect(sizeArrow(421888, 98304)).toBe('412 KB \u2192 96 KB');
  });

  it('groups small layers and gives a large one its own call', () => {
    const sizes = [1, 1, 1, 5, 1, 1, 9, 2];
    expect(chunkByPixels(sizes, (s) => s, 4)).toEqual([[1, 1, 1], [5], [1, 1], [9], [2]]);
    expect(chunkByPixels([1, 1, 1, 1, 1], (s) => s, 100, 2)).toEqual([[1, 1], [1, 1], [1]]);
    expect(chunkByPixels([], (s: number) => s, 4)).toEqual([]);
  });
});

describe('lists', () => {
  it('moves one item', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 2, 0)).toEqual(['c', 'a', 'b', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 3)).toEqual(['b', 'c', 'd', 'a']);
    expect(moveItem(['a', 'b'], 1, 2)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], -1, 0)).toEqual(['a', 'b']);
  });

  it('follows a saved order and keeps new items at the end', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    expect(byIds(items, ['c', 'gone', 'a']).map((i) => i.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(byIds(items, []).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('page sizes', () => {
  it('names paper sizes in points', () => {
    expect(pageFormat(595, 842)).toBe('A4');
    expect(pageFormat(842, 595)).toBe('A4 landscape');
    expect(pageFormat(595.28, 841.89)).toBe('A4');
    expect(pageFormat(612, 792)).toBe('Letter');
    expect(pageFormat(1191, 842)).toBe('A3 landscape');
  });

  it('names screen shapes', () => {
    expect(pageFormat(1920, 1080)).toBe('16:9');
    expect(pageFormat(1080, 1920)).toBe('9:16');
    expect(pageFormat(1440, 900)).toBe('16:10');
    expect(pageFormat(1024, 768)).toBe('4:3');
    expect(pageFormat(1080, 1080)).toBe('1:1');
    expect(pageFormat(1200, 628)).toBe('');
    expect(pageFormat(0, 100)).toBe('');
  });

  it('labels a page', () => {
    expect(pageLabel(595, 842)).toBe('A4 \u00b7 595 \u00d7 842');
    expect(pageLabel(1200, 628)).toBe('1200 \u00d7 628');
  });
});

describe('batch choices', () => {
  const layers = [{ id: '1', name: 'Icons/Home', width: 24, height: 24, page: 'Page 1' }];
  const names = { pattern: '{name}', nameCase: 'keep' as const, folders: true };
  const paths = (choice: typeof BATCH_PRESETS.ios, pattern = '{name}') =>
    planFiles(layers, variantsFor(choice, pattern), nameOptionsFor(choice, { ...names, pattern })).files.map((f) => f.path);

  it('writes the iOS, Android and web sets', () => {
    expect(paths(BATCH_PRESETS.ios)).toEqual(['Icons/Home.png', 'Icons/Home@2x.png', 'Icons/Home@3x.png']);
    expect(paths(BATCH_PRESETS.android)).toEqual([
      'drawable-mdpi/icons_home.png',
      'drawable-hdpi/icons_home.png',
      'drawable-xhdpi/icons_home.png',
      'drawable-xxhdpi/icons_home.png',
      'drawable-xxxhdpi/icons_home.png',
    ]);
    expect(paths(BATCH_PRESETS.web)).toEqual(['Icons/Home.png', 'Icons/Home@2x.png', 'Icons/Home.svg']);
  });

  it('crosses every scale with every raster format, then adds vectors once', () => {
    expect(paths({ scales: [2, 1], formats: ['png', 'webp', 'pdf'], naming: 'suffix' })).toEqual([
      'Icons/Home.png',
      'Icons/Home@2x.png',
      'Icons/Home.webp',
      'Icons/Home@2x.webp',
      'Icons/Home.pdf',
    ]);
    expect(variantsFor({ scales: [], formats: ['png', 'svg'], naming: 'suffix' }, '{name}')).toEqual([{ format: 'svg', scale: 1, suffix: '', folder: '' }]);
  });

  it('drops the @2x suffix when the pattern already carries the size', () => {
    expect(paths({ scales: [1, 2], formats: ['png'], naming: 'suffix' }, '{name}-{w}')).toEqual(['Icons/Home-24.png', 'Icons/Home-48.png']);
    expect(paths({ scales: [1, 2], formats: ['png'], naming: 'suffix' }, '{name}_{scale}')).toEqual(['Icons/Home_1x.png', 'Icons/Home_2x.png']);
  });

  it('recognises presets and custom mixes', () => {
    expect(presetOf(BATCH_PRESETS.ios)).toBe('ios');
    expect(presetOf({ scales: [3, 1, 2], formats: ['png'], naming: 'suffix' })).toBe('ios');
    expect(presetOf(BATCH_PRESETS.android)).toBe('android');
    expect(presetOf(BATCH_PRESETS.web)).toBe('web');
    expect(presetOf({ scales: [1, 2, 3], formats: ['png'], naming: 'android' })).toBe('custom');
    expect(presetOf({ scales: [1, 2], formats: ['png'], naming: 'suffix' })).toBe('custom');
  });

  it('toggles a chip and keeps the display order', () => {
    expect(toggled([1, 3], 2, BATCH_SCALES)).toEqual([1, 2, 3]);
    expect(toggled([1, 2, 3], 2, BATCH_SCALES)).toEqual([1, 3]);
    expect(toggled(['svg', 'png'], 'webp', BATCH_FORMATS)).toEqual(['png', 'webp', 'svg']);
  });

  it('names Android density folders', () => {
    expect([1, 1.5, 2, 3, 4, 0.75, 2.5].map(densityFolder)).toEqual([
      'drawable-mdpi',
      'drawable-hdpi',
      'drawable-xhdpi',
      'drawable-xxhdpi',
      'drawable-xxxhdpi',
      'drawable-ldpi',
      'drawable-2.5x',
    ]);
  });
});

describe('tagsFor', () => {
  const tags = [
    '<link rel="icon" href="/favicon.ico" sizes="32x32">',
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">',
    '<meta name="theme-color" content="#FFFFFF">',
  ].join('\n');

  it('keeps every line when every group is on', () => {
    expect(tagsFor(tags, ['ico', 'svg', 'apple', 'android'])).toBe(tags);
  });

  it('drops the lines of groups that are off', () => {
    expect(tagsFor(tags, ['ico', 'apple']).split('\n')).toEqual([
      '<link rel="icon" href="/favicon.ico" sizes="32x32">',
      '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
      '<meta name="theme-color" content="#FFFFFF">',
    ]);
    expect(tagsFor(tags, [])).toBe('<meta name="theme-color" content="#FFFFFF">');
  });
});
