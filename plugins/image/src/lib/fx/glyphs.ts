// A small alphabet drawn with strokes, so characters stay crisp at any size without a font.
// Each stroke is a run of points: the first digit goes across (0 to 4), the second down (0 to 6).

const STROKES: Record<string, string> = {
  ' ': '',
  '.': '26',
  ',': '26 17',
  ':': '22 25',
  '-': '13 33',
  '~': '04 13 34 43',
  '=': '02 42|04 44',
  '+': '03 43|21 25',
  '*': '21 25|02 44|04 42',
  '/': '06 40',
  '|': '20 26',
  o: '13 33 45 36 16 05 13',
  x: '02 46|06 42',
  '%': '06 40|10 01 12 10|35 44 36 35',
  '#': '10 16|30 36|02 42|04 44',
  '&': '46 02 10 21 04 05 16 26 44',
  '@': '45 36 16 05 01 10 30 41 44 24 22 42',
  '0': '10 30 41 45 36 16 05 01 10',
  '1': '11 20 26|16 36',
  '2': '01 10 30 41 42 06 46',
  '3': '01 10 30 41 42 33 44 45 36 16 05|13 33',
  '4': '36 30 04 44',
  '5': '40 00 02 32 43 45 36 06',
  '6': '30 10 01 05 16 36 45 44 33 03',
  '7': '00 40 16',
  '8': '10 30 41 42 33 13 02 01 10|13 04 05 16 36 45 44 33',
  '9': '16 36 45 41 30 10 01 02 13 43',
  A: '06 20 46|14 34',
  B: '00 06 36 45 44 33 03|00 30 41 42 33',
  C: '41 30 10 01 05 16 36 45',
  E: '40 00 06 46|03 33',
  H: '00 06|40 46|03 43',
  I: '10 30|20 26|16 36',
  L: '00 06 46',
  M: '06 00 23 40 46',
  N: '06 00 46 40',
  O: '10 30 41 45 36 16 05 01 10',
  R: '06 00 30 41 42 33 03|23 46',
  S: '41 30 10 01 02 13 33 44 45 36 16 05',
  T: '00 40|20 26',
  V: '00 26 40',
  W: '00 16 22 36 40',
  X: '00 46|40 06',
  Y: '00 23 40|23 26',
};

export const CHARACTER_SETS: Record<string, string> = {
  symbols: ' .:-=+*x%#&@',
  letters: ' .ILTVYCOXSHENARMWB',
  numbers: ' .1742350698',
  binary: ' 10',
};

export interface GlyphSheet {
  /** Ink from 0 to 1 for each pixel of each character, one character after the other. */
  ink: Float32Array;
  /** Which character to use for a darkness from 0 to 255. */
  pick: Uint8Array;
}

/** Draws a set of characters at `cols` by `rows` px each and sorts them by how much ink they carry. */
export function drawGlyphs(set: string, cols: number, rows: number, bold: number): GlyphSheet {
  const size = cols * rows;
  const drawn: Array<{ ink: Float32Array; weight: number }> = [];
  if (set === 'blocks') {
    // Shades of a full block: more and more of a small checked pattern filled in.
    const order = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let level = 0; level <= 8; level++) {
      const ink = new Float32Array(size);
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) ink[y * cols + x] = order[(Math.floor(((y + 0.5) / rows) * 8) % 4) * 4 + Math.floor(((x + 0.5) / cols) * 4)] < level * 2 ? 1 : 0;
      drawn.push({ ink, weight: level / 8 });
    }
  } else {
    const unitX = (cols * 0.76) / 4;
    const unitY = (rows * 0.72) / 6;
    const half = Math.max(0.35, (Math.min(unitX, unitY) * bold) / 2);
    for (const char of CHARACTER_SETS[set] || CHARACTER_SETS.symbols) {
      const ink = new Float32Array(size);
      const lines = STROKES[char].split('|').filter(Boolean);
      for (const text of lines) {
        const points = text.split(' ').map((p) => [cols * 0.12 + Number(p[0]) * unitX, rows * 0.14 + Number(p[1]) * unitY]);
        for (let k = 0; k < Math.max(1, points.length - 1); k++) {
          const [ax, ay] = points[k];
          const [bx, by] = points[Math.min(points.length - 1, k + 1)];
          const dx = bx - ax;
          const dy = by - ay;
          const long = dx * dx + dy * dy;
          for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
              const px = x + 0.5 - ax;
              const py = y + 0.5 - ay;
              const t = long > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / long)) : 0;
              const d = Math.sqrt((px - dx * t) * (px - dx * t) + (py - dy * t) * (py - dy * t));
              // A lone dot is drawn a little larger than a line is wide.
              const cover = Math.min(1, Math.max(0, half * (long > 0 ? 1 : 1.5) - d + 0.5));
              if (cover > ink[y * cols + x]) ink[y * cols + x] = cover;
            }
          }
        }
      }
      let weight = 0;
      for (const v of ink) weight += v;
      drawn.push({ ink, weight: weight / size });
    }
  }
  drawn.sort((a, b) => a.weight - b.weight);
  const most = drawn[drawn.length - 1].weight || 1;
  const pick = new Uint8Array(256);
  for (let v = 0, k = 0; v < 256; v++) {
    while (k < drawn.length - 1 && (drawn[k].weight + drawn[k + 1].weight) / 2 < (v / 255) * most) k++;
    pick[v] = k;
  }
  const ink = new Float32Array(size * drawn.length);
  drawn.forEach((g, k) => ink.set(g.ink, k * size));
  return { ink, pick };
}
