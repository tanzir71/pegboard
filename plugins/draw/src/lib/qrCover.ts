// How much of a QR code a logo hides, measured the way a scanner feels it. A code is cut into blocks of codewords, and
// each block can repair a set number of wrong ones. So the question is not how much area is gone but how many codewords
// of the worst block. Codes with a logo always use the highest recovery level, so only that level is listed here.
import { eyePlaces } from './qrShapes';

/** Level H, version 1 to 40: repair codewords in each block, and the number of blocks (ISO/IEC 18004, table 9). */
const REPAIR_H = [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
const BLOCKS_H = [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81];

/** The rows and columns on which the small alignment squares are centred. */
export function alignmentPlaces(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const size = version * 4 + 17;
  const step = version === 32 ? 26 : Math.ceil((size - 13) / (count * 2 - 2)) * 2;
  const out: number[] = [];
  for (let at = size - 7; out.length < count - 1; at -= step) out.unshift(at);
  return [6].concat(out);
}

/** True for a module that holds no content: eyes, timing lines, alignment squares, format and version information. */
export function isFixed(version: number, row: number, col: number, align = alignmentPlaces(version)): boolean {
  const size = version * 4 + 17;
  if (row === 6 || col === 6) return true;
  if ((row < 9 && col < 9) || (row < 9 && col >= size - 8) || (row >= size - 8 && col < 9)) return true;
  if (version >= 7 && ((row < 6 && col >= size - 11) || (col < 6 && row >= size - 11))) return true;
  const last = align.length - 1;
  for (let i = 0; i <= last; i++) {
    for (let j = 0; j <= last; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      if (Math.abs(row - align[i]) <= 2 && Math.abs(col - align[j]) <= 2) return true;
    }
  }
  return false;
}

/** Which codeword each module belongs to, in the order they are laid into the grid. -1 for modules without content. */
export function codewordMap(version: number): { map: number[][]; total: number } {
  const size = version * 4 + 17;
  const align = alignmentPlaces(version);
  const map: number[][] = [];
  for (let row = 0; row < size; row++) {
    const line: number[] = [];
    for (let col = 0; col < size; col++) line.push(-1);
    map.push(line);
  }
  let bit = 0;
  let upward = true;
  // Two columns at a time from the right, up and down in turn, skipping the timing column.
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) {
      const row = upward ? size - 1 - i : i;
      for (const col of [right, right - 1]) {
        if (isFixed(version, row, col, align)) continue;
        map[row][col] = bit++ >> 3;
      }
    }
    upward = !upward;
  }
  // A few bits at the end can be left over. They belong to no codeword.
  const total = Math.floor(bit / 8);
  for (const line of map) for (let col = 0; col < size; col++) if (line[col] >= total) line[col] = -1;
  return { map, total };
}

/** Which block each codeword belongs to. The blocks are dealt out in turn, first their content and then their repair words. */
export function blockOf(version: number, total: number): number[] {
  const blocks = BLOCKS_H[version - 1];
  const repair = REPAIR_H[version - 1];
  const short = Math.floor(total / blocks) - repair;
  const long = total % blocks;
  const out: number[] = [];
  for (let i = 0; i < short; i++) for (let b = 0; b < blocks; b++) out.push(b);
  // The last blocks hold one more.
  for (let b = blocks - long; b < blocks; b++) out.push(b);
  for (let i = 0; i < repair; i++) for (let b = 0; b < blocks; b++) out.push(b);
  return out;
}

/** The most bytes a version holds at level H, worked out from the tables above. */
export function capacityH(version: number): number {
  const { total } = codewordMap(version);
  const bits = (total - BLOCKS_H[version - 1] * REPAIR_H[version - 1]) * 8;
  return Math.floor((bits - 4 - (version < 10 ? 8 : 16)) / 8);
}

export type LogoArea = 'square' | 'circle';

export interface LogoStyle {
  /** The logo's size as a share of the code's width, for a square logo. A wide one gets the same area. */
  share: number;
  /** Clear room around it, in modules. */
  pad: number;
  /** The shape of the cleared area. */
  area: LogoArea;
}

export interface LogoPlace {
  /** The logo in modules, measured from the top left module. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Modules left out to make room, by row and column. */
  cleared: boolean[][];
  /** Share of all modules that are hidden, 0 to 1. */
  covered: number;
  /** Share of what the code can repair that this uses up, 0 to 1 and beyond. At 1 the code is at its limit. */
  used: number;
}

/** Place a logo in the middle of a level H code, clear the modules under it, and work out whether the code survives. */
export function placeLogo(count: number, aspect: number, style: LogoStyle): LogoPlace {
  const version = (count - 17) / 4;
  const side = style.share * count;
  const stretch = Math.sqrt(Math.min(4, Math.max(0.25, aspect)));
  const w = side * stretch;
  const h = side / stretch;
  const x = (count - w) / 2;
  const y = (count - h) / 2;
  const middle = count / 2;
  const reach = Math.max(w, h) / 2 + style.pad;
  const eyes = eyePlaces(count);
  const cleared: boolean[][] = [];
  let hidden = 0;
  for (let row = 0; row < count; row++) {
    const line: boolean[] = [];
    for (let col = 0; col < count; col++) {
      let out: boolean;
      if (style.area === 'circle') {
        // The point of this module nearest to the middle.
        const nx = Math.max(col, Math.min(middle, col + 1)) - middle;
        const ny = Math.max(row, Math.min(middle, row + 1)) - middle;
        out = nx * nx + ny * ny < reach * reach - 1e-9;
      } else {
        out = col + 1 > x - style.pad + 1e-9 && col < x + w + style.pad - 1e-9 && row + 1 > y - style.pad + 1e-9 && row < y + h + style.pad - 1e-9;
      }
      if (out && eyes.some((e) => row >= e.row && row < e.row + 7 && col >= e.col && col < e.col + 7)) out = false;
      if (out) hidden++;
      line.push(out);
    }
    cleared.push(line);
  }
  const { map, total } = codewordMap(version);
  const owner = blockOf(version, total);
  const wrong: Record<number, boolean> = {};
  const perBlock: number[] = [];
  let worst = 0;
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      const word = map[row][col];
      if (!cleared[row][col] || word === -1 || wrong[word]) continue;
      wrong[word] = true;
      const b = owner[word];
      perBlock[b] = (perBlock[b] || 0) + 1;
      worst = Math.max(worst, perBlock[b]);
    }
  }
  return { x, y, w, h, cleared, covered: hidden / (count * count), used: worst / Math.floor(REPAIR_H[version - 1] / 2) };
}

/** What a logo starts out as: a fifth of the width, half a module of room, square. */
export const DEFAULT_LOGO: LogoStyle = { share: 0.22, pad: 0.5, area: 'square' };
