// Mosaic: the picture rebuilt from pieces of one colour each.
import { oncePass, stages, type Pass } from '../pass';
import { cellFinder, type Cell } from './cells';
import { noiseTable, speck, smoothNoise } from './grain';
import { readGrid } from './smear';
import { loadColour, softCopy } from './soft';
import { choice, colour, effects, range, seed } from './spec';
import { fewColours } from './threads';
import { clamp01, eachPixel, ease, mix, rgb, share } from './tools';

/** The average colour of every cell: four numbers each, the colour already divided by the alpha. */
function cellColours(data: Uint8ClampedArray, w: number, h: number, count: number, cellOf: (x: number, y: number) => number): { pass: Pass; get(): Float32Array } {
  let sums = new Float32Array(0);
  return {
    get: () => sums,
    pass: stages(
      oncePass(() => (sums = new Float32Array(count * 4))),
      eachPixel(w, h, (i, x, y) => {
        const o = cellOf(x, y) * 4;
        const a = data[i + 3] / 255;
        sums[o] += data[i] * a;
        sums[o + 1] += data[i + 1] * a;
        sums[o + 2] += data[i + 2] * a;
        sums[o + 3] += a;
      }),
      oncePass(() => {
        for (let o = 0; o < sums.length; o += 4) if (sums[o + 3] > 0) for (let c = 0; c < 3; c++) sums[o + c] /= sums[o + 3];
      }),
    ),
  };
}

/** Square cells of `size` px, whichever fraction of a pixel that is. */
function squares(data: Uint8ClampedArray, w: number, h: number, size: number) {
  const cols = Math.ceil(w / size);
  const rows = Math.ceil(h / size);
  const across = new Int32Array(w);
  for (let x = 0; x < w; x++) across[x] = Math.min(cols - 1, Math.floor((x + 0.5) / size));
  const down = (y: number) => Math.min(rows - 1, Math.floor((y + 0.5) / size));
  return { cols, across, down, colours: cellColours(data, w, h, cols * rows, (x, y) => down(y) * cols + across[x]) };
}

export const MOSAIC = effects({
  tiles: {
    label: 'Mosaic tiles',
    group: 'Mosaic',
    words: 'ceramic squares grout bathroom',
    params: [range('size', 'Tile', 6, 200, 20, ' px'), range('gap', 'Gap', 0, 24, 2, ' px'), colour('grout', 'Grout', '#E9E4DA'), range('vary', 'Variation', 0, 100, 40, '%'), range('shine', 'Glaze', 0, 100, 45, '%'), seed()],
    make(data, w, h, s) {
      const size = Math.max(3, s.px('size'));
      const gap = Math.min(size * 0.6, s.px('gap'));
      const { cols, across, down, colours } = squares(data, w, h, size);
      const grout = rgb(s, 'grout');
      const table = noiseTable(s.n('seed'));
      const vary = share(s, 'vary') * 58;
      const shine = share(s, 'shine') * 52;
      return stages(
        colours.pass,
        eachPixel(w, h, (i, x, y) => {
          const cx = across[x];
          const cy = down(y);
          const o = (cy * cols + cx) * 4;
          const get = colours.get();
          const u = (x + 0.5) / size - cx;
          const v = (y + 0.5) / size - cy;
          const inside = Math.min(u, v, 1 - u, 1 - v) * size - gap / 2;
          const cover = clamp01(inside + 0.5);
          // A glazed edge: lit from the top left, dark at the bottom right.
          const rim = ease(size * 0.12 + 0.5, 0, inside);
          const light = (speck(table, cx, cy) - 0.5) * vary + shine * ((1 - u - v) * 0.35 + rim * (u + v < 1 ? 0.7 : -0.7));
          for (let c = 0; c < 3; c++) data[i + c] = mix(grout[c], get[o + c] + light, cover);
        }),
      );
    },
  },

  hexagons: {
    label: 'Hexagons',
    group: 'Mosaic',
    words: 'honeycomb hex tiles',
    params: [range('size', 'Size', 6, 200, 24, ' px'), range('gap', 'Gap', 0, 24, 1, ' px'), colour('line', 'Lines', '#FFFFFF')],
    make(data, w, h, s) {
      const size = Math.max(3, s.px('size'));
      const gap = Math.min(size * 0.6, s.px('gap'));
      const tall = size * Math.sqrt(3) * 0.5;
      const cols = Math.ceil(w / size) + 3;
      const rows = Math.ceil(h / tall) + 3;
      let edge = 0;
      // Two overlapping grids of rectangles; the nearer middle wins, and its cell is a hexagon.
      const cellOf = (x: number, y: number): number => {
        const r = Math.floor((y + 0.5) / tall);
        let best = Infinity;
        let second = Infinity;
        let cell = 0;
        for (let j = r - 1; j <= r + 1; j++) {
          const shift = j & 1 ? 0.5 : 0;
          const q = Math.floor((x + 0.5) / size - shift);
          for (let k = q - 1; k <= q + 1; k++) {
            const dx = x + 0.5 - (k + shift + 0.5) * size;
            const dy = y + 0.5 - (j + 0.5) * tall;
            const d = dx * dx + dy * dy;
            if (d < best) {
              second = best;
              best = d;
              cell = (j + 1) * cols + k + 1;
            } else if (d < second) second = d;
          }
        }
        // Both middles are `size` apart, which turns the difference of squares into the distance to the border.
        edge = (second - best) / (2 * size);
        return cell;
      };
      const colours = cellColours(data, w, h, cols * (rows + 1), cellOf);
      const line = rgb(s, 'line');
      return stages(
        colours.pass,
        eachPixel(w, h, (i, x, y) => {
          const o = cellOf(x, y) * 4;
          const get = colours.get();
          const cover = gap > 0 ? clamp01(edge - gap / 2 + 0.5) : 1;
          for (let c = 0; c < 3; c++) data[i + c] = mix(line[c], get[o + c], cover);
        }),
      );
    },
  },

  triangles: {
    label: 'Low poly',
    group: 'Mosaic',
    words: 'triangles facets geometric polygon',
    params: [range('size', 'Triangle', 10, 300, 36, ' px'), range('loose', 'Irregular', 0, 100, 70, '%'), range('light', 'Facets', 0, 100, 35, '%'), seed(6)],
    make(data, w, h, s) {
      const size = Math.max(4, s.px('size'));
      const cols = Math.ceil(w / size) + 1;
      const rows = Math.ceil(h / size) + 1;
      const copy = softCopy(w, h, size * 0.22, 4, loadColour(data));
      const tx = noiseTable(s.n('seed'));
      const ty = noiseTable(s.n('seed') + 33);
      const loose = share(s, 'loose') * 0.85;
      const light = share(s, 'light') * 60;
      const corner = (i: number, j: number): [number, number] => [(i - 0.5 + (speck(tx, i, j) - 0.5) * loose) * size, (j - 0.5 + (speck(ty, i, j) - 0.5) * loose) * size];
      const mean = new Float32Array(4);
      const fill = (a: [number, number], b: [number, number], c: [number, number], pick: number) => {
        // Edges as lines with a unit length, so the value at a pixel is its distance to them.
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0) [b, c] = [c, b];
        const edges = [
          [a, b],
          [b, c],
          [c, a],
        ].map(([p, q]) => {
          const dx = q[0] - p[0];
          const dy = q[1] - p[1];
          const n = Math.sqrt(dx * dx + dy * dy) || 1;
          return [-dy / n, dx / n, (dy * p[0] - dx * p[1]) / n];
        });
        readGrid(copy.grid(), copy.cols, copy.rows, 4, (a[0] + b[0] + c[0]) / 3 / copy.step, (a[1] + b[1] + c[1]) / 3 / copy.step, mean);
        const k = mean[3] > 0 ? 255 / mean[3] : 0;
        const add = (pick - 0.5) * light;
        const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - 1));
        const x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0]) + 1));
        const y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1]) + 1));
        for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) - 1)); y <= y1; y++) {
          for (let x = x0, i = (y * w + x0) * 4; x <= x1; x++, i += 4) {
            let d = Infinity;
            for (const e of edges) d = Math.min(d, e[0] * (x + 0.5) + e[1] * (y + 0.5) + e[2]);
            if (d <= -0.5) continue;
            const cover = d >= 0.5 ? 1 : d + 0.5;
            for (let ch = 0; ch < 3; ch++) data[i + ch] += (mean[ch] * k + add - data[i + ch]) * cover;
          }
        }
      };
      return stages(copy.pass, {
        units: rows,
        step(from, to) {
          for (let j = from; j < to; j++) {
            for (let i = 0; i < cols; i++) {
              const a = corner(i, j);
              const b = corner(i + 1, j);
              const c = corner(i, j + 1);
              const d = corner(i + 1, j + 1);
              const p = speck(tx, i + 77, j + 13);
              const q = speck(ty, i + 77, j + 13);
              if ((i + j) & 1) {
                fill(a, b, d, p);
                fill(a, d, c, q);
              } else {
                fill(a, b, c, p);
                fill(b, d, c, q);
              }
            }
          }
        },
      });
    },
  },

  stainedglass: {
    label: 'Stained glass',
    group: 'Mosaic',
    words: 'voronoi window lead crystal cells',
    params: [range('size', 'Pane', 10, 300, 36, ' px'), range('lead', 'Lead', 0, 24, 3, ' px'), colour('line', 'Lead colour', '#15161A'), range('glow', 'Vivid', 0, 100, 55, '%'), range('loose', 'Irregular', 0, 100, 90, '%'), seed(5)],
    make(data, w, h, s) {
      const size = Math.max(4, s.px('size'));
      const lead = s.px('lead');
      const copy = softCopy(w, h, size * 0.2, 4, loadColour(data));
      const find = cellFinder(s.n('seed'), share(s, 'loose'));
      const cell: Cell = { cx: 0, cy: 0, x: 0, y: 0, edge: 0 };
      const mean = new Float32Array(4);
      const line = rgb(s, 'line');
      const vivid = share(s, 'glow');
      const ripple = noiseTable(s.n('seed') + 71);
      let lastX = NaN;
      let lastY = NaN;
      return stages(
        copy.pass,
        eachPixel(w, h, (i, x, y) => {
          find((x + 0.5) / size, (y + 0.5) / size, cell);
          if (cell.cx !== lastX || cell.cy !== lastY) {
            lastX = cell.cx;
            lastY = cell.cy;
            readGrid(copy.grid(), copy.cols, copy.rows, 4, (cell.x * size) / copy.step, (cell.y * size) / copy.step, mean);
            const k = mean[3] > 0 ? 255 / mean[3] : 0;
            const l = (0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2]) * k;
            for (let c = 0; c < 3; c++) mean[c] = l + (mean[c] * k - l) * (1 + 1.5 * vivid);
          }
          const away = cell.edge * size;
          const cover = lead > 0 ? clamp01(away - lead / 2 + 0.5) : 1;
          // Light falls through the middle of a pane; its rim is thicker and darker.
          const pane = 1 + vivid * (0.24 * ease(0, 0.34, cell.edge) - 0.16 + 0.22 * (smoothNoise(ripple, x / size / 0.22, y / size / 0.5) - 0.5));
          for (let c = 0; c < 3; c++) data[i + c] = mix(line[c], mean[c] * pane, cover);
        }),
      );
    },
  },

  crossstitch: {
    label: 'Cross stitch',
    group: 'Mosaic',
    words: 'embroidery thread sewing fabric',
    params: [range('size', 'Stitch', 5, 60, 11, ' px'), range('steps', 'Thread colours', 2, 48, 20), colour('cloth', 'Cloth', '#F4EFE3')],
    make(data, w, h, s) {
      const size = Math.max(3, s.px('size'));
      const { cols, across, down, colours } = squares(data, w, h, size);
      const cloth = rgb(s, 'cloth');
      return stages(
        colours.pass,
        oncePass(() => fewColours(colours.get(), s.n('steps'))),
        eachPixel(w, h, (i, x, y) => {
          const cx = across[x];
          const cy = down(y);
          const o = (cy * cols + cx) * 4;
          const get = colours.get();
          const u = ((x + 0.5) / size - cx) * 2 - 1;
          const v = ((y + 0.5) / size - cy) * 2 - 1;
          const over = Math.abs(u - v) / Math.SQRT2;
          const under = Math.abs(u + v) / Math.SQRT2;
          const soft = 1.4 / size;
          const end = ease(1.06, 0.92, Math.max(Math.abs(u), Math.abs(v)));
          const top = ease(0.45 + soft, 0.45 - soft, over) * end;
          const low = ease(0.45 + soft, 0.45 - soft, under) * end;
          // Threads are round: bright along the middle, dark at the sides and where one dips under the other.
          const twist = 0.06 * Math.sin((u + v) * 14);
          const shadeTop = 1.12 - 1.5 * over * over + twist;
          const shadeLow = 0.98 - 1.5 * under * under - 0.24 * ease(0.62, 0.4, over) + twist;
          const holes = 1 - 0.32 * ease(0.8, 1, Math.min(Math.abs(u), Math.abs(v)));
          for (let c = 0; c < 3; c++) {
            const thread = get[o + c];
            data[i + c] = mix(mix(cloth[c] * holes, thread * shadeLow, low), thread * shadeTop, top);
          }
        }),
      );
    },
  },

  bricks: {
    label: 'Toy bricks',
    group: 'Mosaic',
    words: 'plastic blocks studs building',
    params: [range('size', 'Brick', 8, 120, 20, ' px'), range('shine', 'Shine', 0, 100, 60, '%'), range('steps', 'Brick colours', 2, 48, 28)],
    make(data, w, h, s) {
      const size = Math.max(4, s.px('size'));
      const { cols, across, down, colours } = squares(data, w, h, size);
      const shine = share(s, 'shine') * 90;
      return stages(
        colours.pass,
        oncePass(() => fewColours(colours.get(), s.n('steps'))),
        eachPixel(w, h, (i, x, y) => {
          const cx = across[x];
          const cy = down(y);
          const o = (cy * cols + cx) * 4;
          const get = colours.get();
          const u = ((x + 0.5) / size - cx) * 2 - 1;
          const v = ((y + 0.5) / size - cy) * 2 - 1;
          const soft = 1.5 / size;
          const r = Math.sqrt(u * u + v * v);
          const facing = r > 0 ? -(u + v) / r / Math.SQRT2 : 0;
          const ring = ease(0.6 + soft, 0.58, r) * ease(0.44, 0.56, r);
          const shadow = ease(0.88, 0.5, Math.sqrt((u - 0.16) * (u - 0.16) + (v - 0.16) * (v - 0.16))) * ease(0.58, 0.6 + soft, r);
          const side = ease(1 - 2.4 * soft, 1, Math.max(u, v)) - ease(1 - 2.4 * soft, 1, Math.max(-u, -v)) * 0.6;
          const light = shine * (ring * facing * 0.8 - shadow * 0.55 - side * 0.5 + ease(0.58, 0.5, r) * 0.08);
          for (let c = 0; c < 3; c++) data[i + c] = get[o + c] + light;
        }),
      );
    },
  },

  leds: {
    label: 'LED wall',
    group: 'Mosaic',
    words: 'dot matrix lights screen stadium bulbs',
    params: [
      range('size', 'Spacing', 4, 80, 11, ' px'),
      range('dot', 'Light', 20, 100, 84, '%'),
      choice('shape', 'Shape', [
        ['round', 'Round'],
        ['square', 'Square'],
      ]),
      range('glow', 'Glow', 0, 100, 60, '%'),
      colour('board', 'Board', '#0A0B0F'),
    ],
    make(data, w, h, s) {
      const size = Math.max(2, s.px('size'));
      const { cols, across, down, colours } = squares(data, w, h, size);
      const board = rgb(s, 'board');
      const radius = (share(s, 'dot') * size) / 2;
      const glow = share(s, 'glow') * 0.55;
      const round = s.t('shape') === 'round';
      return stages(
        colours.pass,
        eachPixel(w, h, (i, x, y) => {
          const cx = across[x];
          const cy = down(y);
          const o = (cy * cols + cx) * 4;
          const get = colours.get();
          const dx = Math.abs(x + 0.5 - (cx + 0.5) * size);
          const dy = Math.abs(y + 0.5 - (cy + 0.5) * size);
          const r = round ? Math.sqrt(dx * dx + dy * dy) : Math.max(dx, dy);
          const on = clamp01(radius - r + 0.5);
          const halo = glow * Math.max(0, 1 - r / (size * 0.75));
          for (let c = 0; c < 3; c++) {
            const v = get[o + c];
            const lamp = Math.min(255, v * (1.18 + 0.3 * Math.max(0, 1 - r / radius)) + 8);
            data[i + c] = mix(board[c] + v * halo, lamp, on);
          }
        }),
      );
    },
  },
});

