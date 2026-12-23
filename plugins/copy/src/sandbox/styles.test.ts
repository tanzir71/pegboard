import { beforeEach, describe, expect, it } from 'vitest';
import { installFakeFigma, type FakeFigma, type FakeText } from './fake-figma';
import { markedText, setMarkedText } from './styles';

let f: FakeFigma;
beforeEach(() => {
  f = installFakeFigma();
});
const real = (node: FakeText) => node as unknown as TextNode;
/** The words in each style, in order: "Read the |terms*| first". */
const shown = (node: FakeText) => node.getStyledTextSegments().map((s) => [s.characters, (s.fontName as { style: string }).style]);
const link = () => f.text('Note', 'Read the terms first').paint(9, 14, 'bold');

describe('mixed styles', () => {
  it('reads them as marks', () => {
    expect(markedText(real(link()))).toBe('Read the <x1>terms</x1> first');
    expect(markedText(real(f.text('Plain', 'Save')))).toBeNull();
  });
  it('puts them back on the words that carry them', async () => {
    const node = link();
    expect(await setMarkedText(real(node), 'Lisez les <x1>conditions</x1> avant')).toEqual({ result: 'changed', styles: 'kept' });
    expect(shown(node)).toEqual([
      ['Lisez les ', 'regular'],
      ['conditions', 'bold'],
      [' avant', 'regular'],
    ]);
  });
  it('follows a new word order, also when a style is used twice', async () => {
    const node = link();
    await setMarkedText(real(node), '<x1>利用規約</x1>を先に<x1>確認</x1>');
    expect(shown(node)).toEqual([
      ['利用規約', 'bold'],
      ['を先に', 'regular'],
      ['確認', 'bold'],
    ]);
  });
  it('puts back what was set on top of a text style, such as the underline of a link', async () => {
    const node = f.text('Note', 'Read the terms and the policy', undefined, 'regular|Body').paint(9, 14, 'regular|Strong').paint(23, 29, 'regular|Body|UNDERLINE');
    expect(markedText(real(node))).toBe('Read the <x1>terms</x1> and the <x2>policy</x2>');
    await setMarkedText(real(node), 'Lisez la <x2>politique</x2> et les <x1>conditions</x1>');
    expect(node.getStyledTextSegments().map((s) => [s.characters, s.textStyleId, s.textDecoration])).toEqual([
      ['Lisez la ', 'Body', 'NONE'],
      ['politique', 'Body', 'UNDERLINE'],
      [' et les ', 'Body', 'NONE'],
      ['conditions', 'Strong', 'NONE'],
    ]);
  });
  it('uses the main style when the marks are broken', async () => {
    const node = f.text('Note', 'Terms apply to every order').paint(0, 5, 'bold');
    expect(await setMarkedText(real(node), '<x1>Conditions valables pour tout achat')).toEqual({ result: 'changed', styles: 'lost' });
    expect(shown(node)).toEqual([['Conditions valables pour tout achat', 'regular']]);
  });
  it('changes nothing when the text is the same or a font is missing', async () => {
    const node = link();
    expect(await setMarkedText(real(node), 'Read the <x1>terms</x1> first')).toEqual({ result: 'same', styles: 'kept' });
    node.hasMissingFont = true;
    expect((await setMarkedText(real(node), 'Lisez les <x1>conditions</x1>')).result).toBe('font');
    expect(node.characters).toBe('Read the terms first');
  });
});
