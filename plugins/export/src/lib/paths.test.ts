import { describe, expect, it } from 'vitest';
import { DEFAULT_CUSTOM, PRESETS, applyCase, cleanSegment, defaultSuffix, fillPattern, planFiles, treeRows, treeText, unknownTokens, type NameOptions, type SourceLayer, type Variant } from './paths';
import { PLACE_LIMIT } from './scale';

const layer = (id: string, name: string, width = 24, height = 24, page = 'Icons'): SourceLayer => ({ id, name, width, height, page });
const opts = (o: Partial<NameOptions> = {}): NameOptions => ({ pattern: '{name}', nameCase: 'keep', folders: false, ...o });
const paths = (layers: SourceLayer[], variants: Variant[], o: Partial<NameOptions> = {}) => planFiles(layers, variants, opts(o)).files.map((f) => f.path);

describe('presets', () => {
  it('writes the three iOS files', () => {
    expect(paths([layer('1', 'home')], PRESETS.ios.variants)).toEqual(['home.png', 'home@2x.png', 'home@3x.png']);
  });

  it('writes Android density folders with snake_case names', () => {
    const android = PRESETS.android;
    const out = planFiles([layer('1', 'Icon/Home Filled')], android.variants, opts({ nameCase: android.nameCase, folders: false, letterFirst: android.letterFirst }));
    expect(out.files.map((f) => f.path)).toEqual([
      'drawable-mdpi/icon_home_filled.png',
      'drawable-hdpi/icon_home_filled.png',
      'drawable-xhdpi/icon_home_filled.png',
      'drawable-xxhdpi/icon_home_filled.png',
      'drawable-xxxhdpi/icon_home_filled.png',
    ]);
    expect(out.files.map((f) => f.scale)).toEqual([1, 1.5, 2, 3, 4]);
    expect(out.files.map((f) => f.width)).toEqual([24, 36, 48, 72, 96]);
  });

  it('puts a letter in front of Android names that start with a digit', () => {
    const out = paths([layer('1', '2FA key')], [PRESETS.android.variants[0]], { nameCase: 'snake', letterFirst: true });
    expect(out).toEqual(['drawable-mdpi/img_2_fa_key.png']);
  });

  it('writes PNG at two sizes and one SVG for the web', () => {
    const out = planFiles([layer('1', 'logo', 120, 40)], PRESETS.web.variants, opts());
    expect(out.files.map((f) => f.path)).toEqual(['logo.png', 'logo@2x.png', 'logo.svg']);
    expect(out.files.map((f) => f.format)).toEqual(['png', 'png', 'svg']);
    expect(out.files[1].width).toBe(240);
    expect(out.files[2].scale).toBe(1);
  });

  it('fills the scale into the default custom suffix', () => {
    expect(paths([layer('1', 'card')], DEFAULT_CUSTOM)).toEqual(['card.png', 'card@2x.png']);
    expect(defaultSuffix('png', 3)).toBe('@{scale}');
    expect(defaultSuffix('png', 1)).toBe('');
    expect(defaultSuffix('svg', 2)).toBe('');
  });
});

describe('patterns and tokens', () => {
  const one: Variant[] = [{ format: 'png', scale: 2, suffix: '', folder: '' }];

  it('fills every token', () => {
    expect(paths([layer('1', 'Hero', 1440, 900, 'Landing page')], one, { pattern: '{page}/{name}-{w}x{h}-{scale}' })).toEqual(['Landing page/Hero-2880x1800-2x.png']);
  });

  it('applies the case to names and pages but not to literal text', () => {
    expect(paths([layer('1', 'Hero Image', 10, 10, 'Landing Page')], one, { pattern: 'Export_{page}/{name}', nameCase: 'kebab' })).toEqual(['Export_landing-page/hero-image.png']);
    expect(applyCase('Hero image', 'camel')).toBe('heroImage');
    expect(applyCase('hero image', 'pascal')).toBe('HeroImage');
    expect(applyCase('  Hero image ', 'keep')).toBe('Hero image');
  });

  it('turns slashes in layer names into folders only when asked', () => {
    const l = [layer('1', 'Icons / Nav / Home')];
    expect(paths(l, one, { folders: true })).toEqual(['Icons/Nav/Home.png']);
    expect(paths(l, one, { folders: false })).toEqual(['Icons - Nav - Home.png']);
    expect(paths(l, one, { folders: true, nameCase: 'kebab' })).toEqual(['icons/nav/home.png']);
    expect(paths(l, one, { folders: false, nameCase: 'kebab' })).toEqual(['icons-nav-home.png']);
  });

  it('falls back to the layer name when the pattern is empty', () => {
    expect(paths([layer('1', 'Hero')], one, { pattern: '   ' })).toEqual(['Hero.png']);
  });

  it('leaves unknown tokens as written and reports them', () => {
    expect(fillPattern('{name}-{size}', { name: 'a' })).toBe('a-{size}');
    expect(unknownTokens('{name}-{size}-{w}-{Size}-{size}')).toEqual(['size', 'Size']);
    expect(unknownTokens('{page}/{name}@{scale}')).toEqual([]);
  });

  it('cannot climb out of the zip', () => {
    expect(paths([layer('1', 'Hero')], one, { pattern: '../../{name}' })).toEqual(['Hero.png']);
    expect(paths([layer('1', '../secret')], one, { folders: true })).toEqual(['untitled/secret.png']);
  });
});

describe('cleanSegment', () => {
  it('removes characters file systems reject', () => {
    expect(cleanSegment('a<b>c:d"e|f?g*h')).toBe('a-b-c-d-e-f-g-h');
    expect(cleanSegment('  .hidden. ')).toBe('hidden');
    expect(cleanSegment('tab\tname')).toBe('tab-name');
  });
  it('never returns an empty or reserved name', () => {
    expect(cleanSegment('')).toBe('untitled');
    expect(cleanSegment(' . ')).toBe('untitled');
    expect(cleanSegment('CON')).toBe('CON_');
    expect(cleanSegment('lpt1')).toBe('lpt1_');
    expect(cleanSegment('console')).toBe('console');
  });
  it('keeps names short enough for any file system', () => {
    expect(cleanSegment('x'.repeat(300))).toHaveLength(100);
  });
});

describe('collisions', () => {
  it('numbers the later layer on all of its files', () => {
    const out = planFiles([layer('1', 'icon'), layer('2', 'icon'), layer('3', 'icon')], PRESETS.ios.variants, opts());
    expect(out.files.map((f) => f.path)).toEqual([
      'icon.png',
      'icon@2x.png',
      'icon@3x.png',
      'icon-2.png',
      'icon-2@2x.png',
      'icon-2@3x.png',
      'icon-3.png',
      'icon-3@2x.png',
      'icon-3@3x.png',
    ]);
    expect(out.renamedLayers).toBe(2);
    expect(out.files.filter((f) => f.renamed).map((f) => f.layerId)).toEqual(['2', '2', '2', '3', '3', '3']);
  });

  it('compares paths without case', () => {
    expect(paths([layer('1', 'Icon'), layer('2', 'icon')], [PRESETS.ios.variants[0]])).toEqual(['Icon.png', 'icon-2.png']);
  });

  it('joins the number with an underscore in snake_case', () => {
    expect(paths([layer('1', 'Home'), layer('2', 'home')], [PRESETS.android.variants[0]], { nameCase: 'snake' })).toEqual(['drawable-mdpi/home.png', 'drawable-mdpi/home_2.png']);
  });

  it('skips a number that a real layer already uses', () => {
    expect(paths([layer('1', 'icon'), layer('2', 'icon-2'), layer('3', 'icon')], [PRESETS.ios.variants[0]])).toEqual(['icon.png', 'icon-2.png', 'icon-3.png']);
  });

  it('numbers files when one layer writes the same path twice', () => {
    const twice: Variant[] = [
      { format: 'png', scale: 1, suffix: '', folder: '' },
      { format: 'png', scale: 2, suffix: '', folder: '' },
      { format: 'jpg', scale: 1, suffix: '', folder: '' },
    ];
    const out = planFiles([layer('1', 'hero')], twice, opts());
    expect(out.files.map((f) => f.path)).toEqual(['hero.png', 'hero-2.png', 'hero.jpg']);
    expect(out.files.map((f) => f.renamed)).toEqual([false, true, false]);
    expect(out.renamedLayers).toBe(0);
  });

  it('stays quick with thousands of layers of one name', () => {
    const many = Array.from({ length: 8000 }, (_, i) => layer(String(i), i % 2 === 0 ? 'Vector' : 'vector'));
    const start = performance.now();
    const out = planFiles(many, PRESETS.ios.variants, opts());
    expect(performance.now() - start).toBeLessThan(10000);
    expect(new Set(out.files.map((f) => f.path.toLowerCase())).size).toBe(24000);
    expect(out.files[out.files.length - 1].path).toBe('vector-8000@3x.png');
  });

  it('has no clash when the pattern already separates layers', () => {
    const out = planFiles([layer('1', 'icon', 24, 24, 'A'), layer('2', 'icon', 24, 24, 'B')], [PRESETS.ios.variants[0]], opts({ pattern: '{page}/{name}' }));
    expect(out.files.map((f) => f.path)).toEqual(['A/icon.png', 'B/icon.png']);
    expect(out.renamedLayers).toBe(0);
  });
});

describe('section, file and date in a name', () => {
  const inSection = { ...layer('1', 'Cover', 100, 100), section: 'Phase 1' };
  const names = (pattern: string) => planFiles([inSection, layer('2', 'Loose', 100, 100)], [PRESETS.ios.variants[0]], opts({ pattern, file: 'Acme site', date: '2026-12-23' })).files.map((f) => f.path);
  it('makes a folder for each section and leaves loose layers beside them', () => {
    expect(names('{section}/{name}')).toEqual(['Phase 1/Cover.png', 'Loose.png']);
    expect(names('{section}-{name}')).toEqual(['Phase 1-Cover.png', 'Loose.png']);
    expect(names('{section}')).toEqual(['Phase 1.png', 'Loose.png']);
  });
  it('fills in the file and the day', () => {
    expect(names('{file} {date}/{name}')).toEqual(['Acme site 2026-12-23/Cover.png', 'Acme site 2026-12-23/Loose.png']);
  });
});

describe('the size limit', () => {
  it('lowers the scale of large layers and says so', () => {
    const out = planFiles([layer('1', 'Poster', 2000, 3000)], PRESETS.ios.variants, opts({ pattern: '{name}-{w}x{h}' }), PLACE_LIMIT);
    expect(out.files.map((f) => f.capped)).toEqual([false, true, true]);
    expect(out.capped).toBe(2);
    expect(out.files[2].scale).toBeCloseTo(1.3653, 4);
    expect(out.files[2].height).toBeLessThanOrEqual(4096);
    expect(out.files[0].path).toBe('Poster-2000x3000.png');
  });

  it('leaves a long page at 3x alone', () => {
    const out = planFiles([layer('1', 'Landing', 1440, 5000)], PRESETS.ios.variants, opts());
    expect(out.capped).toBe(0);
    expect(out.files[2]).toMatchObject({ width: 4320, height: 15000 });
  });

  it('lowers the scale to a maximum width without calling that a cap', () => {
    const limited: Variant[] = [{ format: 'webp', scale: 2, suffix: '@{scale}', folder: '', maxWidth: 1600 }];
    const out = planFiles([layer('1', 'Hero', 1440, 900), layer('2', 'Card', 400, 300)], limited, opts());
    expect(out.files.map((f) => f.path)).toEqual(['Hero@1.11x.webp', 'Card@2x.webp']);
    expect(out.files.map((f) => f.width)).toEqual([1600, 800]);
    expect(out.files.map((f) => f.capped)).toEqual([false, false]);
    expect(out.capped).toBe(0);
  });

  it('never caps vector formats', () => {
    const out = planFiles([layer('1', 'Poster', 9000, 9000)], [{ format: 'pdf', scale: 4, suffix: '', folder: '' }], opts());
    expect(out.files[0].capped).toBe(false);
    expect(out.files[0].path).toBe('Poster.pdf');
  });
});

describe('treeRows', () => {
  it('lists folders first, nested and in natural order', () => {
    const rows = treeRows(['b.png', 'icons/nav/home.png', 'icons/x10.png', 'icons/x2.png', 'a.png', 'drawable-hdpi/home.png']);
    expect(rows.map((r) => `${'  '.repeat(r.depth)}${r.name}${r.folder ? '/' : ''}`)).toEqual([
      'drawable-hdpi/',
      '  home.png',
      'icons/',
      '  nav/',
      '    home.png',
      '  x2.png',
      '  x10.png',
      'a.png',
      'b.png',
    ]);
    expect(rows[4].path).toBe('icons/nav/home.png');
    expect(rows[3].path).toBe('icons/nav');
  });

  it('is empty for no files', () => {
    expect(treeRows([])).toEqual([]);
  });
});

describe('treeText', () => {
  it('writes the tree as indented text', () => {
    expect(treeText(['icons/home@2x.png', 'icons/home.png', 'logo.svg', 'icons/nav/back.png'])).toBe(
      ['icons/', '  nav/', '    back.png', '  home.png', '  home@2x.png', 'logo.svg'].join('\n'),
    );
  });

  it('counts the files it leaves out', () => {
    expect(treeText(['a.png', 'b.png', 'c.png', 'd.png'], 2)).toBe('a.png\nb.png\nand 2 more files');
    expect(treeText(['a.png', 'b.png', 'c.png'], 2)).toBe('a.png\nb.png\nand 1 more file');
    expect(treeText([])).toBe('');
  });
});
