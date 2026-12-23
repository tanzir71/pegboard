import { describe, expect, it } from 'vitest';
import {
  buildPairs,
  compareStyles,
  fontKey,
  groupAvailable,
  isItalic,
  mapStyles,
  matchStyle,
  normalizeStyle,
  searchFamilies,
  styleWeight,
  styleWidth,
  tallyFonts,
  type TextFonts,
} from './fonts';

const font = (family: string, style: string) => ({ family, style });

describe('style names', () => {
  it('reads the weight from a style name', () => {
    expect(styleWeight('Thin')).toBe(100);
    expect(styleWeight('ExtraLight')).toBe(200);
    expect(styleWeight('Ultra Light')).toBe(200);
    expect(styleWeight('Light Italic')).toBe(300);
    expect(styleWeight('Semilight')).toBe(350);
    expect(styleWeight('Regular')).toBe(400);
    expect(styleWeight('Italic')).toBe(400);
    expect(styleWeight('Book')).toBe(400);
    expect(styleWeight('Medium')).toBe(500);
    expect(styleWeight('Semi Bold')).toBe(600);
    expect(styleWeight('DemiBold Italic')).toBe(600);
    expect(styleWeight('Demi')).toBe(600);
    expect(styleWeight('Bold')).toBe(700);
    expect(styleWeight('Extra-Bold')).toBe(800);
    expect(styleWeight('Black')).toBe(900);
    expect(styleWeight('Heavy')).toBe(900);
    expect(styleWeight('ExtraBlack')).toBe(950);
  });

  it('does not mistake width words for weights', () => {
    expect(styleWeight('SemiCondensed')).toBe(400);
    expect(styleWeight('ExtraCondensed Bold')).toBe(700);
    expect(styleWeight('Extra Bold Condensed')).toBe(800);
    expect(styleWeight('Ultra Expanded Light')).toBe(300);
    expect(styleWidth('SemiCondensed')).toBe(-1);
    expect(styleWidth('Bold Extended')).toBe(1);
    expect(styleWidth('Bold')).toBe(0);
  });

  it('spots italics and obliques', () => {
    expect(isItalic('Bold Italic')).toBe(true);
    expect(isItalic('Oblique')).toBe(true);
    expect(isItalic('Bold')).toBe(false);
  });

  it('normalises spelling', () => {
    expect(normalizeStyle('Semi Bold')).toBe('semibold');
    expect(normalizeStyle('SemiBold')).toBe('semibold');
    expect(normalizeStyle('Extra-Bold_Italic')).toBe('extrabolditalic');
    expect(normalizeStyle('Regular Italic')).toBe('italic');
    expect(normalizeStyle('Normal')).toBe('regular');
    expect(normalizeStyle('Regular')).toBe('regular');
  });

  it('orders styles light to heavy with italics after uprights', () => {
    const styles = ['Bold Italic', 'Regular', 'Thin', 'Bold', 'Italic', 'Medium'];
    expect(styles.sort(compareStyles)).toEqual(['Thin', 'Regular', 'Italic', 'Medium', 'Bold', 'Bold Italic']);
  });
});

describe('matchStyle', () => {
  const geist = ['Thin', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold', 'Black'];

  it('takes the same-named style when there is one', () => {
    expect(matchStyle('Bold', geist)).toEqual({ from: 'Bold', to: 'Bold', exact: true });
    expect(matchStyle('Semi Bold', geist)).toEqual({ from: 'Semi Bold', to: 'SemiBold', exact: true });
    expect(matchStyle('Italic', ['Regular', 'Regular Italic'])).toEqual({ from: 'Italic', to: 'Regular Italic', exact: true });
  });

  it('falls back to the nearest weight', () => {
    expect(matchStyle('Book', ['Light', 'Regular', 'Bold'])).toEqual({ from: 'Book', to: 'Regular', exact: false });
    // Bold (700) and Black (900) are equally far from ExtraBold (800): bold text goes heavier.
    expect(matchStyle('ExtraBold', geist)).toEqual({ from: 'ExtraBold', to: 'Black', exact: false });
    // Thin (100) and Light (300) are equally far from ExtraLight (200): light text goes lighter.
    expect(matchStyle('ExtraLight', geist)).toEqual({ from: 'ExtraLight', to: 'Thin', exact: false });
    expect(matchStyle('Heavy', geist)).toEqual({ from: 'Heavy', to: 'Black', exact: false });
  });

  it('breaks ties towards lighter for light text and bolder for bold text', () => {
    expect(matchStyle('Medium', ['Regular', 'SemiBold'])?.to).toBe('Regular');
    expect(matchStyle('SemiBold', ['Medium', 'Bold'])?.to).toBe('Bold');
    expect(matchStyle('SemiBold', ['Bold', 'Medium'])?.to).toBe('Bold');
  });

  it('keeps italic when the family has one, and gives it up when it does not', () => {
    const family = ['Regular', 'Italic', 'Bold', 'Bold Italic'];
    expect(matchStyle('SemiBold Italic', family)).toEqual({ from: 'SemiBold Italic', to: 'Bold Italic', exact: false });
    expect(matchStyle('Light Italic', family)?.to).toBe('Italic');
    expect(matchStyle('Bold Italic', geist)?.to).toBe('Bold');
  });

  it('prefers the same width', () => {
    expect(matchStyle('Condensed Medium', ['Regular', 'Bold', 'Condensed Bold'])?.to).toBe('Condensed Bold');
  });

  it('has no answer for a family without styles', () => {
    expect(matchStyle('Bold', [])).toBeNull();
    expect(mapStyles(['Bold', 'Regular'], [])).toEqual([]);
  });

  it('maps every used style', () => {
    expect(mapStyles(['Regular', 'Medium', 'ExtraBold'], ['Regular', 'Bold'])).toEqual([
      { from: 'Regular', to: 'Regular', exact: true },
      { from: 'Medium', to: 'Regular', exact: false },
      { from: 'ExtraBold', to: 'Bold', exact: false },
    ]);
  });
});

describe('tallyFonts', () => {
  const layers: TextFonts[] = [
    { fonts: [font('Inter', 'Regular')], inInstance: false },
    { fonts: [font('Inter', 'Regular'), font('Inter', 'Bold'), font('Inter', 'Regular')], inInstance: false },
    { fonts: [font('Inter', 'Bold')], inInstance: true },
    { fonts: [font('Helvetica Neue', 'Medium'), font('Inter', 'Regular')], inInstance: true },
    { fonts: [font('Agency 2', 'Regular')], inInstance: false },
    { fonts: [font('Agency 10', 'Regular')], inInstance: false },
  ];
  const available = new Set([fontKey('Inter', 'Regular'), fontKey('Inter', 'Bold'), fontKey('Agency 2', 'Regular'), fontKey('Agency 10', 'Regular')]);
  const textStyles = [font('Inter', 'Bold'), font('Inter', 'Bold'), font('Inter', 'Regular'), font('Roboto', 'Regular')];
  const families = tallyFonts(layers, available, textStyles);

  it('lists families in natural name order', () => {
    expect(families.map((f) => f.family)).toEqual(['Agency 2', 'Agency 10', 'Helvetica Neue', 'Inter']);
  });

  it('counts a layer once per style and once per family', () => {
    const inter = families.find((f) => f.family === 'Inter');
    expect(inter).toEqual({
      family: 'Inter',
      layers: 4,
      inInstances: 2,
      textStyles: 3,
      missing: false,
      styles: [
        { style: 'Regular', layers: 3, inInstances: 1, textStyles: 1, missing: false },
        { style: 'Bold', layers: 2, inInstances: 1, textStyles: 2, missing: false },
      ],
    });
  });

  it('flags fonts that cannot be loaded', () => {
    const helvetica = families.find((f) => f.family === 'Helvetica Neue');
    expect(helvetica?.missing).toBe(true);
    expect(helvetica?.styles).toEqual([{ style: 'Medium', layers: 1, inInstances: 1, textStyles: 0, missing: true }]);
  });

  it('ignores text styles in fonts the scope does not use', () => {
    expect(families.some((f) => f.family === 'Roboto')).toBe(false);
  });

  it('returns nothing for no text', () => {
    expect(tallyFonts([], available)).toEqual([]);
  });
});

describe('available fonts', () => {
  const families = groupAvailable([
    font('Inter', 'Bold'),
    font('Geist Mono', 'Regular'),
    font('Inter', 'Regular'),
    font('Geist', 'Medium'),
    font('Inter', 'Bold'),
    font('Geist', 'Light'),
    font('Integral', 'Regular'),
    font('Winter', 'Regular'),
  ]);

  it('groups styles under their family, without duplicates', () => {
    expect(families).toEqual([
      { family: 'Geist', styles: ['Light', 'Medium'] },
      { family: 'Geist Mono', styles: ['Regular'] },
      { family: 'Integral', styles: ['Regular'] },
      { family: 'Inter', styles: ['Regular', 'Bold'] },
      { family: 'Winter', styles: ['Regular'] },
    ]);
  });

  it('searches with prefix matches first', () => {
    expect(searchFamilies(families, 'inte', 10).map((f) => f.family)).toEqual(['Integral', 'Inter', 'Winter']);
    expect(searchFamilies(families, ' GEIST ', 10).map((f) => f.family)).toEqual(['Geist', 'Geist Mono']);
    expect(searchFamilies(families, 'inte', 2).map((f) => f.family)).toEqual(['Integral', 'Inter']);
    expect(searchFamilies(families, '', 3)).toHaveLength(3);
    expect(searchFamilies(families, 'zzz', 10)).toEqual([]);
  });
});

describe('buildPairs', () => {
  it('pairs each style and drops ones that would not change', () => {
    const mapping = [
      { from: 'Regular', to: 'Regular' },
      { from: 'Bold', to: 'SemiBold' },
    ];
    expect(buildPairs('Inter', 'Geist', mapping)).toEqual([
      { from: font('Inter', 'Regular'), to: font('Geist', 'Regular') },
      { from: font('Inter', 'Bold'), to: font('Geist', 'SemiBold') },
    ]);
    expect(buildPairs('Inter', 'Inter', mapping)).toEqual([{ from: font('Inter', 'Bold'), to: font('Inter', 'SemiBold') }]);
  });
});
