import { describe, expect, it } from 'vitest';
import { MIME, pngSize, saving, savingLabel, sizeChange, sniff } from './image';

const bytes = (...parts: Array<number[] | string>): Uint8Array => {
  const out: number[] = [];
  for (const p of parts) {
    if (typeof p === 'string') for (let i = 0; i < p.length; i++) out.push(p.charCodeAt(i));
    else out.push(...p);
  }
  return new Uint8Array(out);
};

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('sniff', () => {
  it('recognises each format by its first bytes', () => {
    expect(sniff(bytes(PNG_SIG, [0, 0, 0, 13]))).toBe('png');
    expect(sniff(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg');
    expect(sniff(bytes('RIFF', [1, 2, 3, 4], 'WEBPVP8 '))).toBe('webp');
    expect(sniff(bytes('GIF89a'))).toBe('gif');
    expect(sniff(bytes('%PDF-1.7'))).toBe('pdf');
    expect(sniff(bytes('<?xml version="1.0"?>\n<svg width="24" height="24">'))).toBe('svg');
    expect(sniff(bytes('<svg>'))).toBe('svg');
  });
  it('does not mistake other RIFF files or plain text for an image', () => {
    expect(sniff(bytes('RIFF', [1, 2, 3, 4], 'WAVEfmt '))).toBeNull();
    expect(sniff(bytes('hello'))).toBeNull();
    expect(sniff(new Uint8Array(0))).toBeNull();
  });
});

describe('pngSize', () => {
  it('reads width and height from the IHDR chunk', () => {
    const png = bytes(PNG_SIG, [0, 0, 0, 13], 'IHDR', [0, 0, 0x0b, 0x40], [0, 0, 0x07, 0x08], [8, 6, 0, 0, 0]);
    expect(pngSize(png)).toEqual({ width: 2880, height: 1800 });
  });
  it('returns null for anything else', () => {
    expect(pngSize(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    expect(pngSize(bytes(PNG_SIG))).toBeNull();
  });
});

describe('savings', () => {
  it('works out the share removed', () => {
    expect(saving(1000, 280)).toBeCloseTo(0.72, 5);
    expect(saving(100, 150)).toBeCloseTo(-0.5, 5);
    expect(saving(0, 10)).toBe(0);
  });
  it('writes labels for the tiles and rows', () => {
    expect(savingLabel(1000, 280)).toBe('72%');
    expect(savingLabel(100, 150)).toBe('0%');
    expect(sizeChange(421888, 98304)).toBe('412 KB to 96 KB');
  });
  it('maps kinds to MIME types', () => {
    expect(MIME.jpg).toBe('image/jpeg');
    expect(MIME.svg).toBe('image/svg+xml');
  });
});
