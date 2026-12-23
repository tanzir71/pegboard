// QR codes: the text to encode for each content type, the module grid, and one merged vector path for all modules.
import qrcode from 'qrcode-generator';
import { f } from './geometry';

export type Level = 'L' | 'M' | 'Q' | 'H';
export type ModuleShape = 'square' | 'dot';
export type WifiSecurity = 'WPA' | 'WEP' | 'nopass';

/** The most bytes a version 40 code holds in byte mode at each error correction level. */
export const BYTE_CAPACITY: Record<Level, number> = { L: 2953, M: 2331, Q: 1663, H: 1273 };

export interface WifiFields {
  ssid: string;
  password: string;
  security: WifiSecurity;
  hidden: boolean;
}

export interface ContactFields {
  firstName: string;
  lastName: string;
  organisation: string;
  title: string;
  phone: string;
  email: string;
  website: string;
}

export interface EmailFields {
  to: string;
  subject: string;
  body: string;
}

/** Wi-Fi fields escape backslash, semicolon, comma, colon and double quote with a backslash. */
export function escapeWifi(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

/** "WIFI:T:WPA;S:name;P:password;;" as phones expect it. Open networks leave the password out. */
export function wifiPayload(w: WifiFields): string {
  const open = w.security === 'nopass' || w.password === '';
  let out = `WIFI:T:${open ? 'nopass' : w.security};S:${escapeWifi(w.ssid)};`;
  if (!open) out += `P:${escapeWifi(w.password)};`;
  if (w.hidden) out += 'H:true;';
  return out + ';';
}

/** vCard text values escape backslash, comma and semicolon, and write line breaks as \n. */
export function escapeVcard(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');
}

/** A vCard 3.0 contact. Empty fields are left out; lines end with CRLF as the format requires. */
export function vcardPayload(c: ContactFields): string {
  const first = c.firstName.trim();
  const last = c.lastName.trim();
  const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
  lines.push(`N:${escapeVcard(last)};${escapeVcard(first)};;;`);
  lines.push(`FN:${escapeVcard([first, last].filter(Boolean).join(' ') || c.organisation.trim())}`);
  if (c.organisation.trim()) lines.push(`ORG:${escapeVcard(c.organisation.trim())}`);
  if (c.title.trim()) lines.push(`TITLE:${escapeVcard(c.title.trim())}`);
  if (c.phone.trim()) lines.push(`TEL;TYPE=CELL:${c.phone.trim()}`);
  if (c.email.trim()) lines.push(`EMAIL;TYPE=INTERNET:${c.email.trim()}`);
  if (c.website.trim()) lines.push(`URL:${c.website.trim()}`);
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

/** A mailto link with the subject and body percent-encoded. */
export function emailPayload(e: EmailFields): string {
  const query: string[] = [];
  if (e.subject) query.push(`subject=${encodeURIComponent(e.subject)}`);
  if (e.body) query.push(`body=${encodeURIComponent(e.body)}`);
  return `mailto:${e.to.trim()}${query.length > 0 ? `?${query.join('&')}` : ''}`;
}

/** The text as UTF-8 bytes, so accents, CJK and emoji survive the trip through a scanner. */
export function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    // Join a surrogate pair into one code point.
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return out;
}

export interface QrResult {
  /** modules[row][col] is true for a dark module. Empty when there is an error. */
  modules: boolean[][];
  /** Modules per side, without the quiet zone. */
  count: number;
  /** QR version, 1 to 40. */
  version: number;
  /** Length of the encoded text in bytes. */
  bytes: number;
  /** A sentence to show instead of a code, or '' when all is well. */
  error: string;
}

/** Encode text as a QR code at the smallest version that fits. */
export function encodeQr(text: string, level: Level): QrResult {
  const bytes = utf8Bytes(text);
  const empty = { modules: [], count: 0, version: 0, bytes: bytes.length };
  if (bytes.length === 0) return { ...empty, error: 'Type something to encode.' };
  const tooLong = `This content is ${bytes.length} bytes. Level ${level} holds at most ${BYTE_CAPACITY[level]}. Shorten it or pick a lower error correction level.`;
  if (bytes.length > BYTE_CAPACITY[level]) return { ...empty, error: tooLong };
  try {
    const qr = qrcode(0, level);
    // The library reads one byte per character in byte mode, so hand it the UTF-8 bytes as a binary string.
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    qr.addData(binary, 'Byte');
    qr.make();
    const count = qr.getModuleCount();
    const modules: boolean[][] = [];
    for (let row = 0; row < count; row++) {
      const line: boolean[] = [];
      for (let col = 0; col < count; col++) line.push(qr.isDark(row, col));
      modules.push(line);
    }
    return { modules, count, version: (count - 17) / 4, bytes: bytes.length, error: '' };
  } catch (_err) {
    return { ...empty, error: tooLong };
  }
}

export interface QrStyle {
  /** Width and height of the whole code in px, quiet zone included. */
  size: number;
  /** Clear margin around the code, in modules. The standard asks for 4. */
  quiet: number;
  shape: ModuleShape;
  fg: string;
  /** null leaves the background clear. */
  bg: string | null;
}

/**
 * Every dark module as one path. Squares are merged along each row into runs, so a row of ten dark modules is one
 * rectangle rather than ten, and the whole code becomes a single clean vector.
 */
export function modulesPath(modules: ReadonlyArray<ReadonlyArray<boolean>>, moduleSize: number, offset: number, shape: ModuleShape): string {
  const parts: string[] = [];
  // Every edge is written as an absolute coordinate worked out from its index, so neighbouring runs share the exact
  // same numbers and no hairline can open between them.
  const edge = (index: number) => f(offset + index * moduleSize);
  for (let row = 0; row < modules.length; row++) {
    const line = modules[row];
    if (shape === 'dot') {
      const r = moduleSize * 0.45;
      const cy = offset + (row + 0.5) * moduleSize;
      for (let col = 0; col < line.length; col++) {
        if (!line[col]) continue;
        const cx = offset + (col + 0.5) * moduleSize;
        parts.push(`M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(r * 2)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-r * 2)} 0z`);
      }
      continue;
    }
    let col = 0;
    while (col < line.length) {
      if (!line[col]) {
        col++;
        continue;
      }
      let end = col;
      while (end < line.length && line[end]) end++;
      parts.push(`M${edge(col)} ${edge(row)}H${edge(end)}V${edge(row + 1)}H${edge(col)}z`);
      col = end;
    }
  }
  return parts.join('');
}

/** How many subpaths modulesPath writes: one per run for squares, one per module for dots. */
export function countRuns(modules: ReadonlyArray<ReadonlyArray<boolean>>): number {
  let runs = 0;
  for (const line of modules) for (let col = 0; col < line.length; col++) if (line[col] && (col === 0 || !line[col - 1])) runs++;
  return runs;
}

/** The code as an SVG document. With `background` false the backdrop is left out, for a frame that carries its own fill. */
export function qrSvg(qr: QrResult, style: QrStyle, background = true): string {
  const size = Math.max(1, style.size);
  const quiet = Math.max(0, Math.round(style.quiet));
  const moduleSize = size / (qr.count + quiet * 2);
  const path = modulesPath(qr.modules, moduleSize, quiet * moduleSize, style.shape);
  const bg = background && style.bg ? `<rect width="${f(size)}" height="${f(size)}" fill="${style.bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(size)}" height="${f(size)}" viewBox="0 0 ${f(size)} ${f(size)}">${bg}<path d="${path}" fill="${style.fg}"/></svg>`;
}
