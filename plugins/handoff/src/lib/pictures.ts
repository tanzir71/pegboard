// Pictures for the generated code: names for the files, and the same pictures as data URLs for the preview.
import { kebabCase } from '@ofp/shared';
import { bytesToBase64 } from './email';
import type { PictureFile, Pictures } from './markup';
import type { Artwork } from './svg';

/** What the sandbox sends for a snapshot. */
export interface CodeAssets {
  art: Array<{ id: string; name: string } & Artwork>;
  images: Array<{ key: string; name: string; width: number; height: number; bytes: Uint8Array }>;
  /**
   * The layer as Figma draws it, to compare the result with. A shadow makes the picture larger than the layer,
   * so x and y say where it starts. Null when it could not be drawn.
   */
  layer: { x: number; y: number; width: number; height: number; bytes: Uint8Array } | null;
  /** Pictures that could not be read. */
  failed: number;
}

export interface AssetFile {
  /** Inside the assets folder. */
  name: string;
  data: Uint8Array | string;
}

/** Artwork larger than this would drown the markup around it, so it becomes a file. */
const MAX_INLINE_SVG = 12000;

/** The type of a picture, from its first bytes. */
export function imageType(bytes: Uint8Array): { ext: string; mime: string } {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { ext: 'jpg', mime: 'image/jpeg' };
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return { ext: 'gif', mime: 'image/gif' };
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return { ext: 'webp', mime: 'image/webp' };
  return { ext: 'png', mime: 'image/png' };
}

const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')}`;

/**
 * The pictures as the markup wants them. `folder` is what stands in front of a file name in the code;
 * with null every picture is written into the code as a data URL.
 */
export function placePictures(assets: CodeAssets, folder: string | null): { pictures: Pictures; files: AssetFile[] } {
  const files: AssetFile[] = [];
  const taken: string[] = [];
  const nameFor = (layer: string, ext: string) => {
    const stem = kebabCase(layer.split('/').pop() || '') || 'picture';
    let name = `${stem}.${ext}`;
    for (let n = 2; taken.indexOf(name) !== -1; n++) name = `${stem}-${n}.${ext}`;
    taken.push(name);
    return name;
  };
  const pictures: Pictures = { svg: {}, image: {}, svgFile: {} };
  const large: Record<string, string> = {};
  for (const { id, name, svg, dx, dy } of assets.art) {
    if (svg.length <= MAX_INLINE_SVG) {
      pictures.svg[id] = { svg, dx, dy };
      continue;
    }
    // The same illustration twice is one file.
    if (!large[svg]) {
      const file = nameFor(name, 'svg');
      files.push({ name: file, data: svg });
      large[svg] = folder === null ? svgUrl(svg) : `${folder}${file}`;
    }
    pictures.svgFile[id] = large[svg];
  }
  for (const image of assets.images) {
    const type = imageType(image.bytes);
    const name = nameFor(image.name, type.ext);
    files.push({ name, data: image.bytes });
    const placed: PictureFile = { src: folder === null ? `data:${type.mime};base64,${bytesToBase64(image.bytes)}` : `${folder}${name}`, width: image.width, height: image.height };
    pictures.image[image.key] = placed;
  }
  return { pictures, files };
}

/** Data URLs cut short, for reading. The copy and the download keep them whole. */
export const shortenDataUrls = (code: string) => code.replace(/(data:image\/[a-z+]+[;,][^"')\s]{40})[^"')\s]{40,}/g, '$1…');
