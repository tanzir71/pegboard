// Writes an .ico file that holds PNG images. Windows Vista and later, and every current browser, read PNG entries.
//
// Layout: a 6 byte header, one 16 byte directory entry per image, then the PNG files back to back.
// All numbers are little-endian.

export interface IcoImage {
  /** Width and height in px. Icons are square; 256 is the largest size the format can name. */
  size: number;
  png: Uint8Array;
}

export const ICO_HEADER_BYTES = 6;
export const ICO_ENTRY_BYTES = 16;

export function buildIco(images: ReadonlyArray<IcoImage>): Uint8Array {
  if (images.length === 0) throw new Error('An icon file needs at least one image.');
  for (const image of images) {
    if (!(image.size >= 1 && image.size <= 256) || Math.round(image.size) !== image.size) throw new Error('Icon sizes must be whole numbers from 1 to 256 px.');
  }
  const tableEnd = ICO_HEADER_BYTES + ICO_ENTRY_BYTES * images.length;
  const total = images.reduce((sum, i) => sum + i.png.length, tableEnd);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);

  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type 1: icon
  view.setUint16(4, images.length, true);

  let offset = tableEnd;
  images.forEach((image, i) => {
    const at = ICO_HEADER_BYTES + ICO_ENTRY_BYTES * i;
    // One byte each for width and height, where 0 stands for 256.
    out[at] = image.size === 256 ? 0 : image.size;
    out[at + 1] = image.size === 256 ? 0 : image.size;
    out[at + 2] = 0; // colours in the palette: none
    out[at + 3] = 0; // reserved
    view.setUint16(at + 4, 1, true); // colour planes
    view.setUint16(at + 6, 32, true); // bits per pixel
    view.setUint32(at + 8, image.png.length, true);
    view.setUint32(at + 12, offset, true);
    out.set(image.png, offset);
    offset += image.png.length;
  });
  return out;
}

export interface IcoEntry {
  size: number;
  planes: number;
  bitCount: number;
  bytes: number;
  offset: number;
}

/** Read the directory back. Used by the panel to list what the file holds, and by the tests. */
export function readIcoDirectory(ico: Uint8Array): IcoEntry[] {
  const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
  if (ico.length < ICO_HEADER_BYTES || view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) throw new Error('Not an icon file.');
  const count = view.getUint16(4, true);
  const entries: IcoEntry[] = [];
  for (let i = 0; i < count; i++) {
    const at = ICO_HEADER_BYTES + ICO_ENTRY_BYTES * i;
    entries.push({ size: ico[at] === 0 ? 256 : ico[at], planes: view.getUint16(at + 4, true), bitCount: view.getUint16(at + 6, true), bytes: view.getUint32(at + 8, true), offset: view.getUint32(at + 12, true) });
  }
  return entries;
}
