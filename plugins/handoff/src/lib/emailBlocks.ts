// Ready-made email sections, described as boxes. Every one is built from things the export writes as live
// text, tables and real buttons, so an email made of them needs no pictures except the photos put in.
import { contrastRatio, hexToRgb } from '@ofp/shared';
import { arrange, column, rect, row, words, type Box, type BoxOptions } from './boxes';

export const EMAIL_WIDTH = 600;
export const DEFAULT_ACCENT = '#0B7A75';

const INK = '#17201F';
const MUTED = '#5C6766';
const LINE = '#DDE3E2';
const TINT = '#F2F5F4';
const PHOTO = '#D5DCDB';

export type BlockGroup = 'Top' | 'Content' | 'Shop' | 'Space and end';

export interface EmailBlock {
  id: string;
  label: string;
  group: BlockGroup;
  build: (accent: string) => Box;
}

const onAccent = (accent: string) => {
  const rgb = hexToRgb(accent);
  return rgb && contrastRatio(rgb, { r: 1, g: 1, b: 1 }) >= 3 ? '#FFFFFF' : INK;
};

/** One section, as wide as the email. */
const section = (name: string, o: BoxOptions, children: Box[]) => column({ name, width: 'fill', pad: [32, 40], gap: 16, ...o }, children);
const heading = (text: string, size = 22, over = {}) => words(text, { name: 'Heading', size, weight: 700, color: INK, width: 'fill', lineHeight: Math.round(size * 1.25), ...over });
const body = (text: string, over = {}) => words(text, { name: 'Text', size: 16, color: MUTED, width: 'fill', lineHeight: 24, ...over });
const photo = (height: number, over: BoxOptions = {}) => rect({ name: 'Image', width: 'fill', height, fill: PHOTO, ...over });
const link = (text: string, over = {}) => words(text, { name: `Link / ${text}`, size: 14, color: MUTED, underline: true, lineHeight: 20, ...over });
const button = (text: string, accent: string, over: BoxOptions = {}, color?: string) =>
  row({ name: `Button / ${text}`, pad: [14, 28], fill: accent, radius: 6, align: 'center', justify: 'center', ...over }, [words(text, { name: 'Label', size: 16, weight: 600, color: color || onAccent(accent), lineHeight: 20 })]);

export const EMAIL_BLOCKS: ReadonlyArray<EmailBlock> = [
  {
    id: 'header',
    label: 'Header',
    group: 'Top',
    build: () => section('Header', { pad: [24, 40] }, [row({ name: 'Bar', width: 'fill', justify: 'between', align: 'center' }, [words('Harbour Coffee', { name: 'Brand', size: 18, weight: 700, color: INK, lineHeight: 24 }), link('View in browser')])]),
  },
  {
    id: 'header-centre',
    label: 'Header with links',
    group: 'Top',
    build: () =>
      section('Header', { pad: [28, 40], gap: 12, align: 'center' }, [
        words('Harbour Coffee', { name: 'Brand', size: 22, weight: 700, color: INK, lineHeight: 28 }),
        row({ name: 'Links', gap: 24 }, [link('Beans', { underline: false }), link('Brewing', { underline: false }), link('Visit us', { underline: false })]),
      ]),
  },
  {
    id: 'hero',
    label: 'Hero',
    group: 'Top',
    build: (accent) =>
      column({ name: 'Hero', width: 'fill' }, [
        photo(280),
        section('Copy', { align: 'center', gap: 16, pad: [36, 40] }, [heading('The winter roast is here', 32, { align: 'center' }), body('Dark cherry, cocoa and a long, sweet finish. Roasted on Monday, at your door by Thursday.', { align: 'center' }), button('Taste it first', accent)]),
      ]),
  },
  {
    id: 'hero-colour',
    label: 'Colour hero',
    group: 'Top',
    build: (accent) => {
      const on = onAccent(accent);
      return section('Hero', { fill: accent, pad: [56, 40], gap: 20 }, [heading('Doors open at nine on Saturday', 36, { color: on }), body('A morning of tastings, a tour of the roastery and coffee on us.', { color: on, size: 18, lineHeight: 28 }), button('Save a place', on, {}, accent)]);
    },
  },
  { id: 'text', label: 'Text', group: 'Content', build: () => section('Text', { gap: 12 }, [heading('A small change to our deliveries'), body('From next week every order leaves the roastery the morning after you place it. You will get a message with a tracking link as soon as it is on its way.')]) },
  { id: 'image', label: 'Image', group: 'Content', build: () => section('Image', { gap: 10 }, [photo(260), words('The new roaster, a week after it arrived.', { name: 'Caption', size: 13, color: MUTED, width: 'fill', lineHeight: 18 })]) },
  {
    id: 'image-text',
    label: 'Image and text',
    group: 'Content',
    build: (accent) =>
      section('Image and text', {}, [
        row({ name: 'Picture and words', width: 'fill', gap: 24, align: 'center' }, [
          photo(220),
          column({ name: 'Copy', width: 'fill', gap: 10 }, [heading('Better coffee at home', 20), body('Five minutes, a scale and water just off the boil.', { size: 15, lineHeight: 22 }), link('Read the guide', { size: 15, color: accent, lineHeight: 22 })]),
        ]),
      ]),
  },
  {
    id: 'two-columns',
    label: 'Two columns',
    group: 'Content',
    build: () =>
      section('Two columns', {}, [
        row(
          { name: 'Two columns', width: 'fill', gap: 24 },
          [
            ['Espresso', 'Short, dense and sweet. Grind fine and aim for thirty seconds.'],
            ['Filter', 'Light and clear. Grind medium and pour in slow circles.'],
          ].map(([title, text]) => column({ name: title, width: 'fill', gap: 8 }, [photo(140), heading(title, 18), body(text, { size: 15, lineHeight: 22 })])),
        ),
      ]),
  },
  {
    id: 'three-columns',
    label: 'Three columns',
    group: 'Content',
    build: (accent) =>
      section('Three columns', { fill: TINT }, [
        row(
          { name: 'Three columns', width: 'fill', gap: 20 },
          [
            ['48 h', 'from roast to door'],
            ['12', 'farms we buy from'],
            ['0', 'plastic in the box'],
          ].map(([figure, text]) => column({ name: figure, width: 'fill', gap: 4 }, [words(figure, { name: 'Figure', size: 28, weight: 700, color: accent, width: 'fill', align: 'center', lineHeight: 36 }), body(text, { size: 14, lineHeight: 20, align: 'center' })])),
        ),
      ]),
  },
  {
    id: 'quote',
    label: 'Quote',
    group: 'Content',
    build: (accent) =>
      section('Quote', {}, [
        column({ name: 'Quote', width: 'fill', gap: 12, pad: [4, 0, 4, 24], stroke: accent, edges: ['left'] }, [
          words('The first cup I have finished before it went cold in years.', { name: 'Words', size: 22, weight: 500, color: INK, width: 'fill', lineHeight: 32 }),
          body('Maya, on the winter roast', { size: 14, lineHeight: 20 }),
        ]),
      ]),
  },
  { id: 'button', label: 'Button', group: 'Content', build: (accent) => section('Button', { align: 'center', pad: [16, 40] }, [button('Choose your beans', accent)]) },
  {
    id: 'product',
    label: 'Product row',
    group: 'Shop',
    build: (accent) =>
      section('Products', {}, [
        row(
          { name: 'Products', width: 'fill', gap: 24 },
          [
            ['Winter roast, 250 g', '$14'],
            ['Pour-over kit', '$32'],
          ].map(([name, price]) =>
            column({ name, width: 'fill', gap: 10 }, [
              photo(200, { radius: 6 }),
              words(name, { name: 'Product', size: 16, weight: 600, color: INK, width: 'fill', lineHeight: 22 }),
              words(price, { name: 'Price', size: 16, color: MUTED, width: 'fill', lineHeight: 22 }),
              button('Add to basket', accent, { width: 'fill', pad: [10, 20] }),
            ]),
          ),
        ),
      ]),
  },
  {
    id: 'order',
    label: 'Order lines',
    group: 'Shop',
    build: () => {
      const line = (name: string, price: string, strong = false) =>
        row({ name, width: 'fill', gap: 16, pad: [12, 0], stroke: LINE, edges: ['bottom'] }, [
          words(name, { name: 'Item', size: 15, weight: strong ? 700 : 400, color: INK, width: 'fill', lineHeight: 22 }),
          words(price, { name: 'Price', size: 15, weight: strong ? 700 : 400, color: INK, lineHeight: 22 }),
        ]);
      return section('Order', { gap: 0 }, [heading('Order 2048', 20), line('Winter roast, 250 g × 2', '$28.00'), line('Pour-over kit', '$32.00'), line('Delivery', '$4.50'), line('Total', '$64.50', true)]);
    },
  },
  { id: 'divider', label: 'Divider', group: 'Space and end', build: () => section('Divider', { pad: [8, 40] }, [rect({ name: 'Line', width: 'fill', height: 1, fill: LINE })]) },
  { id: 'spacer', label: 'Spacer', group: 'Space and end', build: () => rect({ name: 'Spacer', width: 'fill', height: 32 }) },
  {
    id: 'social',
    label: 'Social row',
    group: 'Space and end',
    build: (accent) => section('Social', { align: 'center', pad: [20, 40] }, [row({ name: 'Links', gap: 24 }, [link('Instagram', { color: accent }), link('YouTube', { color: accent }), link('LinkedIn', { color: accent })])]),
  },
  {
    id: 'footer',
    label: 'Footer',
    group: 'Space and end',
    build: () =>
      section('Footer', { align: 'center', gap: 8, fill: TINT }, [
        body('Harbour Coffee, 12 Quay Street', { size: 13, lineHeight: 20, align: 'center' }),
        body('You get this email because you signed up at the counter.', { size: 13, lineHeight: 20, align: 'center' }),
        row({ name: 'Links', gap: 16 }, [link('Unsubscribe', { size: 13 }), link('Change settings', { size: 13 })]),
      ]),
  },
];

/** Whole emails, as the blocks they are made of. */
export const EMAIL_STARTS: ReadonlyArray<{ id: string; label: string; blocks: string[] }> = [
  { id: 'news', label: 'Newsletter', blocks: ['header', 'hero', 'text', 'image-text', 'two-columns', 'quote', 'social', 'footer'] },
  { id: 'launch', label: 'Launch', blocks: ['header', 'hero-colour', 'three-columns', 'text', 'button', 'footer'] },
  { id: 'shop', label: 'Shop', blocks: ['header-centre', 'hero', 'product', 'divider', 'image-text', 'social', 'footer'] },
  { id: 'receipt', label: 'Receipt', blocks: ['header', 'text', 'order', 'button', 'footer'] },
  { id: 'welcome', label: 'Welcome', blocks: ['header-centre', 'image', 'text', 'button', 'divider', 'footer'] },
];

export function blockById(id: string): EmailBlock | undefined {
  return EMAIL_BLOCKS.filter((b) => b.id === id)[0];
}

/** One block at the width of the email, sized and placed. */
export function drawBlock(block: EmailBlock, accent: string, width = EMAIL_WIDTH): Box {
  return arrange(block.build(accent), width);
}

/** A whole email of blocks, ready to build on the canvas. */
export function drawEmail(ids: string[], accent: string): Box {
  const blocks = ids.map(blockById).filter((b): b is EmailBlock => b !== undefined);
  return arrange(
    column(
      { name: 'Email', width: EMAIL_WIDTH, fill: '#FFFFFF' },
      blocks.map((b) => b.build(accent)),
    ),
  );
}
