// QR codes: the text to encode for each content type, the module grid, and one merged vector path for all modules.
import qrcode from 'qrcode-generator';
import { f } from './geometry';
import type { LogoPlace } from './qrCover';
import { eyeBallPath, eyeFramePath, eyePlaces, modulesPath, type EyeBall, type EyeFrame, type ModuleShape } from './qrShapes';

export { modulesPath } from './qrShapes';
export type { EyeBall, EyeFrame, ModuleShape } from './qrShapes';

export type Level = 'L' | 'M' | 'Q' | 'H';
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

/** A phone number as a link wants it: digits, a leading plus, and the keys * and #. Spaces, dots and brackets go. */
export function cleanNumber(value: string): string {
  const plus = /^\s*(\+|\(\+)/.test(value) ? '+' : '';
  return plus + value.replace(/[^\d*#]/g, '');
}

/** "tel:+4520123456". The # of a short code has to be written as %23 inside a link. */
export function phonePayload(number: string): string {
  return `tel:${cleanNumber(number).replace(/#/g, '%23')}`;
}

export interface SmsFields {
  to: string;
  body: string;
}

/** "SMSTO:number:message", which both iPhone and Android cameras read. The message is taken as it is, up to the end. */
export function smsPayload(s: SmsFields): string {
  return `SMSTO:${cleanNumber(s.to)}:${s.body}`;
}

/** Latitude and longitude out of "55.6761, 12.5683", or null when that is not a place on earth. */
export function parsePlace(text: string): { lat: number; lon: number } | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*°?\s*([NS]?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EW]?)\s*$/i.exec(text);
  if (!m) return null;
  const lat = parseFloat(m[1]) * (/s/i.test(m[2]) ? -1 : 1);
  const lon = parseFloat(m[3]) * (/w/i.test(m[4]) ? -1 : 1);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

export function placePayload(place: { lat: number; lon: number }): string {
  return `geo:${place.lat},${place.lon}`;
}

export interface EventFields {
  title: string;
  /** "2026-12-24" */
  date: string;
  /** "18:00". Both empty makes it an event for the whole day. */
  start: string;
  end: string;
  place: string;
  notes: string;
}

function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return next.toISOString().slice(0, 10);
}

/**
 * A calendar event. Times carry no zone, so a phone reads them as the time on its own clock. An end that is not after
 * the start is taken to be on the next day, and an event without times covers the whole day.
 */
export function eventPayload(e: EventFields): string {
  const day = (date: string) => date.replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', `SUMMARY:${escapeVcard(e.title.trim())}`];
  if (e.start) {
    const at = (date: string, time: string) => `${day(date)}T${time.replace(':', '')}00`;
    lines.push(`DTSTART:${at(e.date, e.start)}`);
    if (e.end) lines.push(`DTEND:${at(e.end > e.start ? e.date : nextDay(e.date), e.end)}`);
  } else {
    lines.push(`DTSTART;VALUE=DATE:${day(e.date)}`, `DTEND;VALUE=DATE:${day(nextDay(e.date))}`);
  }
  if (e.place.trim()) lines.push(`LOCATION:${escapeVcard(e.place.trim())}`);
  if (e.notes.trim()) lines.push(`DESCRIPTION:${escapeVcard(e.notes.trim())}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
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
  /** The corner eyes. Left out, they are drawn like the modules. */
  eyeFrame?: EyeFrame;
  eyeBall?: EyeBall;
  /** The colour of the eyes. Left out or null, it is the colour of the modules. */
  eyeColor?: string | null;
}

/** How many subpaths modulesPath writes: one per run for squares, one per module for dots. */
export function countRuns(modules: ReadonlyArray<ReadonlyArray<boolean>>): number {
  let runs = 0;
  for (const line of modules) for (let col = 0; col < line.length; col++) if (line[col] && (col === 0 || !line[col - 1])) runs++;
  return runs;
}

export interface QrPart {
  name: string;
  d: string;
  fill: string;
}

/** The vectors a code is made of, in order: the modules, and the eyes when they have a shape or a colour of their own. */
export function qrParts(qr: QrResult, style: QrStyle, logo: LogoPlace | null = null): QrPart[] {
  const quiet = Math.max(0, Math.round(style.quiet));
  const m = Math.max(1, style.size) / (qr.count + quiet * 2);
  const offset = quiet * m;
  const frame = style.eyeFrame || 'modules';
  const ball = style.eyeBall || 'modules';
  const eyeFill = style.eyeColor || style.fg;
  const apart = frame !== 'modules' || ball !== 'modules' || eyeFill !== style.fg;
  const places = eyePlaces(qr.count);
  const inEye = (row: number, col: number) => places.some((e) => row >= e.row && row < e.row + 7 && col >= e.col && col < e.col + 7);
  const inBall = (row: number, col: number) => places.some((e) => row >= e.row + 2 && row < e.row + 5 && col >= e.col + 2 && col < e.col + 5);
  const pick = (keep: (row: number, col: number) => boolean) => qr.modules.map((line, row) => line.map((dark, col) => dark && keep(row, col)));

  const cleared = (row: number, col: number) => logo !== null && logo.cleared[row][col];
  const body = !apart && logo === null ? qr.modules : pick((row, col) => !cleared(row, col) && !(apart && inEye(row, col)));
  const parts: QrPart[] = [{ name: 'Modules', d: modulesPath(body, m, offset, style.shape), fill: style.fg }];
  if (apart) {
    const at = (index: number) => offset + index * m;
    const frames = frame === 'modules' ? modulesPath(pick((row, col) => inEye(row, col) && !inBall(row, col)), m, offset, style.shape) : places.map((e) => eyeFramePath(frame, at(e.col), at(e.row), m, e.corner)).join('');
    const balls = ball === 'modules' ? modulesPath(pick(inBall), m, offset, style.shape) : places.map((e) => eyeBallPath(ball, at(e.col), at(e.row), m, e.corner)).join('');
    parts.push({ name: 'Eye frames', d: frames, fill: eyeFill }, { name: 'Eye centres', d: balls, fill: eyeFill });
  }
  return parts;
}

/** Where a placed logo ends up in the finished code, in px. */
export function logoBox(qr: QrResult, style: QrStyle, logo: LogoPlace): { x: number; y: number; w: number; h: number } {
  const quiet = Math.max(0, Math.round(style.quiet));
  const m = Math.max(1, style.size) / (qr.count + quiet * 2);
  return { x: (quiet + logo.x) * m, y: (quiet + logo.y) * m, w: logo.w * m, h: logo.h * m };
}

/**
 * The code as an SVG document. With `background` false the backdrop is left out, for a frame that carries its own fill.
 * `picture` is the logo's image as a data address; without it the room for the logo is left empty.
 */
export function qrSvg(qr: QrResult, style: QrStyle, background = true, logo: LogoPlace | null = null, picture = ''): string {
  const size = Math.max(1, style.size);
  const bg = background && style.bg ? `<rect width="${f(size)}" height="${f(size)}" fill="${style.bg}"/>` : '';
  const paths = qrParts(qr, style, logo)
    .map((p) => `<path d="${p.d}" fill="${p.fill}"/>`)
    .join('');
  let image = '';
  if (logo && picture) {
    const box = logoBox(qr, style, logo);
    image = `<image x="${f(box.x)}" y="${f(box.y)}" width="${f(box.w)}" height="${f(box.h)}" preserveAspectRatio="xMidYMid meet" href="${picture}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(size)}" height="${f(size)}" viewBox="0 0 ${f(size)} ${f(size)}">${bg}${paths}${image}</svg>`;
}
