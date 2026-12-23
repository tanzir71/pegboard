import { describe, expect, it } from 'vitest';
import { ICO_ENTRY_BYTES, ICO_HEADER_BYTES, buildIco, readIcoDirectory } from './ico';

/** Stand-in PNG data of a known length, starting with the PNG signature. */
const png = (length: number, fill: number): Uint8Array => {
  const out = new Uint8Array(length).fill(fill);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return out;
};

describe('buildIco', () => {
  const p16 = png(120, 0x16);
  const p32 = png(300, 0x32);
  const p48 = png(70000, 0x48);
  const ico = buildIco([
    { size: 16, png: p16 },
    { size: 32, png: p32 },
    { size: 48, png: p48 },
  ]);

  it('writes the six byte header: reserved 0, type 1, image count', () => {
    expect(Array.from(ico.subarray(0, 6))).toEqual([0, 0, 1, 0, 3, 0]);
  });

  it('writes one sixteen byte directory entry per image', () => {
    // 16 px: width, height, no palette, reserved, 1 plane, 32 bits, 120 bytes, at offset 6 + 3 * 16 = 54.
    expect(Array.from(ico.subarray(6, 22))).toEqual([16, 16, 0, 0, 1, 0, 32, 0, 120, 0, 0, 0, 54, 0, 0, 0]);
    // 32 px: 300 bytes (0x012C) at 54 + 120 = 174.
    expect(Array.from(ico.subarray(22, 38))).toEqual([32, 32, 0, 0, 1, 0, 32, 0, 0x2c, 0x01, 0, 0, 174, 0, 0, 0]);
    // 48 px: 70000 bytes (0x011170) at 174 + 300 = 474 (0x01DA).
    expect(Array.from(ico.subarray(38, 54))).toEqual([48, 48, 0, 0, 1, 0, 32, 0, 0x70, 0x11, 0x01, 0, 0xda, 0x01, 0, 0]);
  });

  it('stores each PNG whole at the offset its entry names', () => {
    expect(ico.length).toBe(ICO_HEADER_BYTES + 3 * ICO_ENTRY_BYTES + 120 + 300 + 70000);
    expect(Array.from(ico.subarray(54, 54 + 120))).toEqual(Array.from(p16));
    expect(Array.from(ico.subarray(174, 174 + 300))).toEqual(Array.from(p32));
    expect(ico[474 + 69999]).toBe(0x48);
    for (const entry of readIcoDirectory(ico)) {
      expect(Array.from(ico.subarray(entry.offset, entry.offset + 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    }
  });

  it('reads back what it wrote', () => {
    expect(readIcoDirectory(ico)).toEqual([
      { size: 16, planes: 1, bitCount: 32, bytes: 120, offset: 54 },
      { size: 32, planes: 1, bitCount: 32, bytes: 300, offset: 174 },
      { size: 48, planes: 1, bitCount: 32, bytes: 70000, offset: 474 },
    ]);
  });

  it('writes 256 px as 0, the way the format spells it', () => {
    const big = buildIco([{ size: 256, png: png(40, 1) }]);
    expect(big[6]).toBe(0);
    expect(big[7]).toBe(0);
    expect(readIcoDirectory(big)[0].size).toBe(256);
  });

  it('refuses sizes the format cannot hold and empty files', () => {
    expect(() => buildIco([])).toThrow('An icon file needs at least one image.');
    expect(() => buildIco([{ size: 512, png: png(40, 1) }])).toThrow('Icon sizes must be whole numbers from 1 to 256 px.');
    expect(() => buildIco([{ size: 16.5, png: png(40, 1) }])).toThrow('Icon sizes must be whole numbers from 1 to 256 px.');
  });

  it('rejects bytes that are not an icon file', () => {
    expect(() => readIcoDirectory(png(40, 1))).toThrow('Not an icon file.');
  });
});
