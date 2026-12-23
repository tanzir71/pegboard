// Slides of a PowerPoint file to the canvas, one call per slide so a long deck shows how far it is and can be stopped.
import { hexToRgb } from '@ofp/shared';
import { client } from '../../client';
import { fontsOf, mediaKey, mediaOf, scaleSlide, type Fill, type Slide } from '../../lib/deck';
import { fontKey, type FoundFont } from '../../lib/fonts';
import { sniff } from '../../lib/image';
import type { OpenDeck } from '../../lib/pptxread';
import { context, encode, newCanvas, pixelsOf } from '../canvas';
import type { Steps } from './job';

/** Figma takes pictures up to this many px a side. */
const MOST = 4096;
/** Slides in a row on the canvas. */
const ROW = 5;

type Picture = Extract<Fill, { kind: 'picture' }>;

const TYPES: Record<string, string> = { svg: 'image/svg+xml', bmp: 'image/bmp', jfif: 'image/jpeg', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };

/** A picture of the file as something the panel can show. */
export function pictureUrl(deck: OpenDeck, media: string): string {
  const bytes = deck.media(media);
  if (!bytes) return '';
  const type = TYPES[media.slice(media.lastIndexOf('.') + 1).toLowerCase()] || 'image/png';
  return URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type }));
}

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('A picture in this file could not be read.'));
    image.src = url;
  });
}

/** From black and white to the two colours of the theme. */
function tinted(canvas: HTMLCanvasElement, tint: [string, string]): void {
  const pixels = pixelsOf(canvas);
  const { data } = pixels;
  const [dark, light] = tint.map((hex) => hexToRgb(hex) || { r: 0, g: 0, b: 0 });
  for (let i = 0; i < data.length; i += 4) {
    const grey = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
    data[i] = 255 * (dark.r + (light.r - dark.r) * grey);
    data[i + 1] = 255 * (dark.g + (light.g - dark.g) * grey);
    data[i + 2] = 255 * (dark.b + (light.b - dark.b) * grey);
  }
  context(canvas).putImageData(pixels, 0, 0);
}

/** The bytes to hand to Figma: the ones in the file when it can take them, or a copy it can. */
async function figmaBytes(deck: OpenDeck, picture: Picture): Promise<Uint8Array | null> {
  const bytes = deck.media(picture.media);
  if (!bytes) return null;
  const kind = sniff(bytes);
  const url = pictureUrl(deck, picture.media);
  try {
    const image = await load(url);
    const width = image.naturalWidth || 1024;
    const height = image.naturalHeight || 1024;
    if ((kind === 'png' || kind === 'jpg' || kind === 'gif') && !picture.tint && Math.max(width, height) <= MOST) return bytes;
    // A drawing has no size of its own, so it is made large enough to stay sharp.
    const k = kind === 'svg' ? 2048 / Math.max(width, height) : Math.min(1, MOST / Math.max(width, height));
    const canvas = newCanvas(width * k, height * k);
    context(canvas).drawImage(image, 0, 0, canvas.width, canvas.height);
    if (picture.tint) tinted(canvas, picture.tint);
    return await encode(canvas, kind === 'jpg' ? 'jpg' : 'png', 0.92);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const readFonts = (slides: ReadonlyArray<Slide>): Promise<Record<string, FoundFont>> => client.call('deck.fonts', { wanted: fontsOf(slides) });

/** The families another one stands in for, as "Aptos" and what is used. */
export function standIns(slides: ReadonlyArray<Slide>, fonts: Record<string, FoundFont>): Array<{ family: string; use: string }> {
  const out = new Map<string, string>();
  for (const font of fontsOf(slides)) {
    const found = fonts[fontKey(font)];
    if (found && !found.exact) out.set(font.family, found.family);
  }
  return Array.from(out, ([family, use]) => ({ family, use }));
}

export interface PlacedDeck {
  placed: number;
  failed: string[];
  /** Pictures left out because they are damaged or no picture at all. */
  unread: number;
}

export async function placeSlides(p: { deck: OpenDeck; slides: ReadonlyArray<{ slide: Slide; number: number }>; width: number; steps: Steps }): Promise<PlacedDeck> {
  const { deck, slides, steps } = p;
  const k = p.width / deck.width;
  const height = Math.round(deck.height * k);
  const gap = Math.round(p.width / 12);
  steps.start(slides.length);
  const fonts = await readFonts(slides.map((s) => s.slide));
  const from = await client.call('deck.start');
  const images: Record<string, string> = {};
  const unread = new Set<string>();
  const ids: string[] = [];
  const failed: string[] = [];
  const digits = String(deck.slides.length).length;
  try {
    for (let i = 0; i < slides.length && !steps.stopped(); i++) {
      const { slide, number } = slides[i];
      try {
        const own: Record<string, string> = {};
        for (const picture of mediaOf(slide)) {
          const key = mediaKey(picture);
          if (!images[key] && !unread.has(key)) {
            try {
              const bytes = await figmaBytes(deck, picture);
              if (bytes) images[key] = await client.call('deck.image', { bytes });
            } catch (_err) {
              // One damaged picture must not cost the words around it, or a logo on the master every slide.
              unread.add(key);
            }
          }
          if (images[key]) own[key] = images[key];
        }
        const wanted = new Set(fontsOf([slide]).map(fontKey));
        ids.push(
          await client.call('deck.slide', {
            slide: scaleSlide(slide, k),
            name: `${String(number).padStart(digits, '0')} ${slide.name}`,
            width: p.width,
            height,
            page: from.page,
            x: from.x + (ids.length % ROW) * (p.width + gap),
            y: from.y + Math.floor(ids.length / ROW) * (height + gap),
            fonts: Object.fromEntries(Object.entries(fonts).filter(([key]) => wanted.has(key))),
            images: own,
          }),
        );
      } catch (err) {
        failed.push(`Slide ${number}: ${(err as Error).message}`);
      }
      steps.step(i + 1, slide.name);
    }
  } finally {
    if (ids.length > 0) await client.call('deck.done', { ids });
  }
  return { placed: ids.length, failed, unread: unread.size };
}
