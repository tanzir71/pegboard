import { describe, expect, it } from 'vitest';
import { fontKey, fontsByFamily, matchFont } from './fonts';

const family = (name: string, ...styles: string[]) => styles.map((style) => ({ family: name, style }));
const fonts = fontsByFamily([
  ...family('Inter', 'Regular', 'Bold', 'Italic', 'Bold Italic', 'Light', 'Semi Bold', 'Black'),
  ...family('Carlito', 'Regular', 'Bold', 'Italic', 'Bold Italic'),
  ...family('Gill Sans', 'Light', 'Regular', 'SemiBold', 'Light Italic'),
  ...family('Arial Black', 'Regular'),
  ...family('Bodoni', 'Book', 'Book Oblique'),
]);
const match = (name: string, bold = false, italic = false) => {
  const { family: found, style, exact } = matchFont({ family: name, bold, italic }, fonts);
  return `${found} ${style}${exact ? '' : ' instead'}`;
};

describe('fonts of a PowerPoint file', () => {
  it('are used when they are here, whatever their case', () => {
    expect(match('inter')).toBe('Inter Regular');
    expect(match('Inter', true, true)).toBe('Inter Bold Italic');
    expect(match('Arial Black')).toBe('Arial Black Regular');
  });
  it('split a weight off the name when the family has it as a style', () => {
    expect(match('Inter Light')).toBe('Inter Light');
    expect(match('Inter SemiBold')).toBe('Inter Semi Bold');
    expect(match('Inter Light', true)).toBe('Inter Bold');
  });
  it('take the closest style a family has', () => {
    expect(match('Gill Sans', true)).toBe('Gill Sans SemiBold');
    expect(match('Gill Sans', false, true)).toBe('Gill Sans Light Italic');
    expect(match('Bodoni')).toBe('Bodoni Book');
    expect(match('Bodoni', false, true)).toBe('Bodoni Book Oblique');
  });
  it('are replaced by the font drawn to the same widths, then by Inter', () => {
    expect(match('Calibri', true)).toBe('Carlito Bold instead');
    expect(match('Calibri Light')).toBe('Carlito Regular instead');
    expect(match('Gill Sans MT')).toBe('Gill Sans Regular instead');
    expect(match('Wingdings')).toBe('Inter Regular instead');
  });
  it('have a key of their own for every look', () => {
    expect(fontKey({ family: 'A', bold: true, italic: true })).not.toBe(fontKey({ family: 'A', bold: true, italic: false }));
  });
});
