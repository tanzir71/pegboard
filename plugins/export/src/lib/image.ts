// Reads just enough of an image file to know what it is. No decoding, so it runs in the sandbox too.
import { formatBytes } from '@ofp/shared';

export type FileKind = 'png' | 'jpg' | 'webp' | 'gif' | 'pdf' | 'svg';

const startsWith = (bytes: Uint8Array, sig: number[], offset = 0): boolean => {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (bytes[offset + i] !== sig[i]) return false;
  return true;
};

/** The format the bytes really hold, whatever the file is called. A canvas falls back to PNG when it cannot encode a format. */
export function sniff(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpg';
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp';
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return 'gif';
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return 'pdf';
  // SVG is text: look for the root tag near the start, after an optional BOM, XML declaration or comment.
  let head = '';
  for (let i = 0; i < Math.min(bytes.length, 512); i++) head += String.fromCharCode(bytes[i]);
  if (/<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

/** Pixel size from a PNG header, or null when the bytes are not a PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (sniff(bytes) !== 'png' || bytes.length < 24) return null;
  const u32 = (at: number) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
  return { width: u32(16), height: u32(20) };
}

export const MIME: Record<FileKind, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  svg: 'image/svg+xml',
};

/** Share of the original size that was removed, 0 to 1. Negative when the new file is larger. */
export function saving(before: number, after: number): number {
  if (!(before > 0)) return 0;
  return (before - after) / before;
}

/** "72%" for a saving, "0%" when nothing was gained. */
export function savingLabel(before: number, after: number): string {
  return `${Math.max(0, Math.round(saving(before, after) * 100))}%`;
}

/** "412 KB to 96 KB". */
export function sizeChange(before: number, after: number): string {
  return `${formatBytes(before)} to ${formatBytes(after)}`;
}
