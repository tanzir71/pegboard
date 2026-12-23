// Stylise: the picture redrawn, painted, or seen through another kind of camera.
import { oncePass, rowsPass, stages, type Pass } from '../pass';
import { surfacePass } from './blur';
import { flowStrokes } from './flow';
import { layeredNoise, noiseTable, slowField, smoothNoise, speck } from './grain';
import { addLight } from './light';
import { sampleChannel } from './sample';
import { gridReader, loadColour, loadLuma, softCopy, type Soft } from './soft';
import { choice, colour, effects, range, seed } from './spec';
import { clamp01, eachPixel, ease, lumaAt, mix, original, radians, ramp, rgb, share, table, tablePass } from './tools';

/** Three rows of a soft copy, `apart` px from each other, for reading slopes. */
function slopes(soft: Soft, w: number, h: number, apart: number) {
  const n = w * soft.channels;
  const up = new Float32Array(n);
  const mid = new Float32Array(n);
  const down = new Float32Array(n);
  const d = Math.max(1, Math.round(apart));
  return {
    up,
    mid,
    down,
    d,
    row(y: number) {
      soft.row(Math.max(0, y - d), up);
      soft.row(y, mid);
      soft.row(Math.min(h - 1, y + d), down);
    },
  };
}

/** How steeply channel `c` changes at column `x`: 0 on flat ground, about 255 across a hard edge. */
function steepness(rows: { up: Float32Array; mid: Float32Array; down: Float32Array; d: number }, w: number, channels: number, x: number, c: number): number {
  const l = Math.max(0, x - rows.d) * channels + c;
  const r = Math.min(w - 1, x + rows.d) * channels + c;
  const m = x * channels + c;
  const { up, mid, down } = rows;
  const dx = (up[r] - up[l] + 2 * (mid[r] - mid[l]) + down[r] - down[l]) / 4;
  const dy = (down[l] - up[l] + 2 * (down[m] - up[m]) + down[r] - up[r]) / 4;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Brush-like smoothing (M. Kuwahara, 1976, with eight sides instead of four): of the areas around a pixel, the calmest
 * decide its colour. Corners stay, texture goes. Worked out on a copy no finer than the brush needs.
 */
function brushCopy(data: Uint8ClampedArray, w: number, h: number, radius: number, crisp: boolean): { pass: Pass; soft: Soft } {
  const step = Math.max(1, Math.ceil(radius / 7));
  const copy = softCopy(w, h, 0, 5, (i, sum, to) => {
    const a = data[i + 3] / 255;
    const l = lumaAt(data, i);
    sum[to] += data[i] * a;
    sum[to + 1] += data[i + 1] * a;
    sum[to + 2] += data[i + 2] * a;
    sum[to + 3] += data[i + 3];
    sum[to + 4] += l * l;
  }, step);
  const { cols, rows } = copy;
  const r = Math.max(1, radius / step);
  const box = Math.max(1, Math.round(r * 0.5));
  const reach = Math.max(1, r - box * 0.5);
  const sides = Array.from({ length: 8 }, (_v, k) => [Math.round(Math.cos((k * Math.PI) / 4) * reach), Math.round(Math.sin((k * Math.PI) / 4) * reach)]);
  let means = new Float32Array(0);
  let result = new Float32Array(0);
  const boxed = (from: () => Float32Array, to: () => Float32Array, along: boolean) => {
    const count = along ? cols : rows;
    return rowsPass(rows, (y) => {
      const src = from();
      const dst = to();
      const row = y * cols * 5;
      const norm = 1 / (box * 2 + 1);
      if (along) {
        for (let c = 0; c < 5; c++) {
          let sum = 0;
          for (let k = -box; k <= box; k++) sum += src[row + Math.min(count - 1, Math.max(0, k)) * 5 + c];
          for (let x = 0; x < cols; x++) {
            dst[row + x * 5 + c] = sum * norm;
            sum += src[row + Math.min(count - 1, x + box + 1) * 5 + c] - src[row + Math.max(0, x - box) * 5 + c];
          }
        }
        return;
      }
      for (let i = 0; i < cols * 5; i++) dst[row + i] = 0;
      for (let k = -box; k <= box; k++) {
        const other = Math.min(count - 1, Math.max(0, y + k)) * cols * 5;
        for (let i = 0; i < cols * 5; i++) dst[row + i] += src[other + i] * norm;
      }
    });
  };
  let spare = new Float32Array(0);
  return {
    pass: stages(
      copy.pass,
      oncePass(() => {
        spare = new Float32Array(cols * rows * 5);
        means = new Float32Array(cols * rows * 5);
      }),
      boxed(copy.grid, () => spare, true),
      boxed(() => spare, () => means, false),
      oncePass(() => (result = new Float32Array(cols * rows * 4))),
      rowsPass(rows, (y) => {
        for (let x = 0; x < cols; x++) {
          let r0 = 0;
          let g0 = 0;
          let b0 = 0;
          let a0 = 0;
          let total = 0;
          for (const [dx, dy] of sides) {
            const at = (Math.min(rows - 1, Math.max(0, y + dy)) * cols + Math.min(cols - 1, Math.max(0, x + dx))) * 5;
            const a = means[at + 3] / 255;
            const l = a > 0 ? 0.2126 * means[at] + 0.7152 * means[at + 1] + 0.0722 * means[at + 2] : 0;
            const spread = Math.max(0, means[at + 4] - l * l) + 2;
            const weight = 1 / (spread * (crisp ? spread : Math.sqrt(spread)));
            r0 += means[at] * weight;
            g0 += means[at + 1] * weight;
            b0 += means[at + 2] * weight;
            a0 += means[at + 3] * weight;
            total += weight;
          }
          const o = (y * cols + x) * 4;
          result[o] = r0 / total;
          result[o + 1] = g0 / total;
          result[o + 2] = b0 / total;
          result[o + 3] = a0 / total;
        }
      }),
      oncePass(() => (spare = means = new Float32Array(0))),
    ),
    soft: gridReader(() => result, cols, rows, 4, step, w),
  };
}

/** Ink where a pixel is darker than its surroundings, the way a pen follows an outline. 0 to 1. */
const penLine = (near: number, wide: number, strength: number): number => ease(3, 14, (wide - near) * strength);

const HEAT: Record<string, number[][]> = {
  iron: [[0, 0, 18], [40, 0, 110], [140, 0, 160], [222, 45, 80], [250, 125, 15], [255, 205, 40], [255, 255, 235]],
  rainbow: [[12, 8, 92], [0, 80, 220], [0, 190, 200], [60, 210, 60], [250, 230, 30], [250, 110, 20], [200, 10, 30]],
  arctic: [[4, 8, 40], [10, 50, 130], [30, 130, 200], [170, 190, 200], [240, 190, 90], [250, 235, 190]],
  white: [[6, 6, 8], [70, 70, 74], [150, 150, 154], [252, 252, 250]],
};

export const STYLISE = effects({
  edges: {
    label: 'Outline',
    group: 'Stylise',
    words: 'edge detect find edges line drawing contour',
    params: [
      range('size', 'Line', 1, 30, 3, ' px'),
      range('amount', 'Sensitivity', 0, 100, 75, '%'),
      choice('on', 'Drawn on', [
        ['paper', 'Paper'],
        ['picture', 'The picture'],
      ]),
      colour('ink', 'Ink', '#12161C'),
      colour('paper', 'Paper', '#FFFFFF'),
    ],
    shows: (s, key) => key !== 'paper' || s.t('on') === 'paper',
    make(data, w, h, s) {
      const size = Math.max(0.6, s.px('size'));
      const copy = softCopy(w, h, size * 0.45, 1, loadLuma(data));
      const rows = slopes(copy.soft, w, h, Math.max(1, size * 0.6));
      const ink = rgb(s, 'ink');
      const paper = rgb(s, 'paper');
      const over = s.t('on') === 'picture';
      const amount = share(s, 'amount');
      const floor = mix(120, 4, Math.sqrt(amount));
      let row = -1;
      return stages(
        copy.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) rows.row((row = y));
          const k = amount === 0 ? 0 : ease(floor, floor * 2.2 + 18, steepness(rows, w, 1, x, 0));
          for (let c = 0; c < 3; c++) data[i + c] = mix(over ? data[i + c] : paper[c], ink[c], k);
        }),
      );
    },
  },

  emboss: {
    label: 'Emboss',
    group: 'Stylise',
    words: 'relief metal stamp raised plaster',
    params: [
      range('amount', 'Height', 0, 300, 170, '%'),
      range('size', 'Size', 1, 40, 3, ' px'),
      range('angle', 'Light from', 0, 360, 225, '°'),
      choice('on', 'Surface', [
        ['grey', 'Grey'],
        ['picture', 'The picture'],
      ]),
    ],
    make(data, w, h, s) {
      const size = Math.max(0.6, s.px('size'));
      const copy = softCopy(w, h, size * 0.4, 1, loadLuma(data));
      const rows = slopes(copy.soft, w, h, Math.max(1, size * 0.5));
      const turn = radians(s.n('angle'));
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const amount = share(s, 'amount');
      const over = s.t('on') === 'picture';
      let row = -1;
      return stages(
        copy.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) rows.row((row = y));
          const dx = rows.mid[Math.min(w - 1, x + rows.d)] - rows.mid[Math.max(0, x - rows.d)];
          const dy = rows.down[x] - rows.up[x];
          const tilt = -(dx * cos + dy * sin) * amount;
          const light = tilt / (1 + Math.abs(tilt) / 130);
          if (over) for (let c = 0; c < 3; c++) data[i + c] += light;
          else data[i] = data[i + 1] = data[i + 2] = 158 + light * 1.7 + (rows.mid[x] - 128) * 0.1;
        }),
      );
    },
  },

  oil: {
    label: 'Oil paint',
    group: 'Stylise',
    words: 'kuwahara painting brush impasto painterly',
    params: [range('size', 'Brush', 2, 60, 8, ' px'), range('relief', 'Thick paint', 0, 100, 55, '%'), range('vivid', 'Vivid', 0, 100, 40, '%'), seed()],
    make(data, w, h, s) {
      const size = Math.max(1.5, s.px('size'));
      const brush = brushCopy(data, w, h, size, true);
      const relief = share(s, 'relief');
      const strokes = flowStrokes(data, w, h, size * 0.7, size * 6, s.n('seed'));
      const rows = slopes(strokes.soft, w, h, Math.max(1, size * 0.14));
      const line = new Float32Array(w * 4);
      const vivid = 1 + share(s, 'vivid') * 0.75;
      let row = -1;
      return stages(
        brush.pass,
        strokes.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) {
            brush.soft.row((row = y), line);
            rows.row(y);
          }
          const o = x * 4;
          const a = line[o + 3];
          if (a <= 0) return;
          const k = 255 / a;
          const l = (0.2126 * line[o] + 0.7152 * line[o + 1] + 0.0722 * line[o + 2]) * k;
          const slope = rows.mid[Math.max(0, x - rows.d)] - rows.mid[Math.min(w - 1, x + rows.d)] + rows.up[x] - rows.down[x];
          const light = relief * (slope * 30 + (rows.mid[x] - 0.5) * 22);
          for (let c = 0; c < 3; c++) data[i + c] = l + (line[o + c] * k - l) * vivid + light;
        }),
      );
    },
  },

  watercolour: {
    label: 'Watercolour',
    group: 'Stylise',
    words: 'watercolor paint wash aquarelle pigment',
    params: [range('size', 'Wash', 3, 80, 9, ' px'), range('edges', 'Dark edges', 0, 100, 60, '%'), range('paper', 'Paper', 0, 100, 55, '%'), range('light', 'Dilute', 0, 100, 50, '%'), seed()],
    make(data, w, h, s) {
      const size = Math.max(1.5, s.px('size'));
      const brush = brushCopy(data, w, h, size, false);
      const wide = softCopy(w, h, size * 0.8, 1, loadLuma(data));
      const a = noiseTable(s.n('seed') + 5);
      const b = noiseTable(s.n('seed') + 6);
      const back = 1 / s.scale;
      const near = new Float32Array(w * 4 * 3);
      const soft = new Float32Array(w);
      const spread = Math.max(1, Math.round(size * 0.35));
      const edges = share(s, 'edges');
      const paper = share(s, 'paper');
      const light = share(s, 'light');
      const rowsHeld = [near.subarray(0, w * 4), near.subarray(w * 4, w * 8), near.subarray(w * 8)];
      // Wet edges wander, and pigment gathers in pools.
      const wander = slowField(w, s.scale * 2, (x, y) => (smoothNoise(a, ((x + 0.5) * back) / 16, ((y + 0.5) * back) / 16) - 0.5) * size * 0.9);
      const pools = slowField(w, s.scale * 9, (x, y) => (layeredNoise(b, ((x + 0.5) * back) / 150, ((y + 0.5) * back) / 150, 2) - 0.5) * 0.7);
      let row = -1;
      return stages(
        brush.pass,
        wide.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) {
            row = y;
            brush.soft.row(Math.max(0, y - spread), rowsHeld[0]);
            brush.soft.row(y, rowsHeld[1]);
            brush.soft.row(Math.min(h - 1, y + spread), rowsHeld[2]);
            wide.soft.row(y, soft);
            wander.row(y);
            pools.row(y);
          }
          const u = (x + 0.5) * back;
          const v = (y + 0.5) * back;
          const px = Math.min(w - 1, Math.max(0, Math.round(x + wander.at(x))));
          const o = px * 4;
          const mid = rowsHeld[1];
          const alpha = mid[o + 3];
          if (alpha <= 0) return;
          const k = 255 / alpha;
          const l = (0.2126 * mid[o] + 0.7152 * mid[o + 1] + 0.0722 * mid[o + 2]) * k;
          const lo = Math.max(0, px - spread) * 4;
          const ro = Math.min(w - 1, px + spread) * 4;
          const slope = Math.abs(mid[ro + 1] - mid[lo + 1]) + Math.abs(rowsHeld[2][o + 1] - rowsHeld[0][o + 1]);
          // Pigment is pushed to the border of a wash and settles in the hollows of the sheet.
          const rim = ease(8, 110, slope) * edges * 0.3 + ease(3, 40, soft[x] - l) * edges * 0.16;
          const grain = (layeredNoise(a, u / 4, v / 4, 2) - 0.5) * paper * 0.42;
          // Thinned paint lets the sheet through: the darks lift, the colours stay.
          const thin = 255 * (1 - (1 - light * 0.62) * Math.pow(1 - l / 255, 0.85));
          for (let c = 0; c < 3; c++) {
            const ink = clamp01(1 - (thin + (mid[o + c] * k - l) * 1.55) / 255);
            const paint = ink * (1 + rim * 1.7 + pools.at(x) + grain * (0.6 + ink)) + rim * 0.05;
            data[i + c] = (c === 0 ? 253 : c === 1 ? 251 : 246) * (1 - clamp01(paint)) - grain * 10;
          }
        }),
      );
    },
  },

  pencil: {
    label: 'Pencil sketch',
    group: 'Stylise',
    words: 'drawing graphite charcoal crayon dodge',
    params: [
      range('size', 'Line', 1, 40, 5, ' px'),
      range('dark', 'Pressure', 0, 100, 60, '%'),
      range('shade', 'Shading', 0, 100, 55, '%'),
      choice('from', 'Pencils', [
        ['graphite', 'Graphite'],
        ['colour', 'Coloured'],
      ]),
      colour('paper', 'Paper', '#FBFAF6'),
    ],
    make(data, w, h, s) {
      const size = Math.max(0.8, s.px('size'));
      const copy = softCopy(w, h, size, 1, loadLuma(data));
      const tone = softCopy(w, h, Math.max(0.6, size * 0.5), 1, loadLuma(data));
      const tip = softCopy(w, h, Math.max(0.45, size * 0.13), 1, loadLuma(data));
      const wide = new Float32Array(w);
      const near = new Float32Array(w);
      const fine = new Float32Array(w);
      const paper = rgb(s, 'paper');
      const own = s.t('from') === 'colour';
      const dark = 0.6 + share(s, 'dark') * 2.6;
      const shade = share(s, 'shade');
      const a = noiseTable(8);
      const back = 1 / s.scale;
      let row = -1;
      return stages(
        copy.pass,
        tone.pass,
        tip.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) {
            copy.soft.row((row = y), wide);
            tone.soft.row(y, near);
            tip.soft.row(y, fine);
          }
          const u = (x + 0.5) * back;
          const v = (y + 0.5) * back;
          const l = lumaAt(data, i);
          // Colour dodge by the blurred picture leaves only what is darker than its surroundings.
          const line = Math.pow(clamp01((fine[x] + 14) / (wide[x] + 14)), dark);
          const deep = 1 - near[x] / 255;
          // Two sets of soft strokes; the second joins in where it gets darker.
          const p = (u + v) * 0.7071;
          const q = (v - u) * 0.7071;
          const first = smoothNoise(a, p / 46, q / 1.9);
          const second = smoothNoise(a, (u * 0.94 + v * 0.34) / 46 + 90, (v * 0.94 - u * 0.34) / 1.9);
          const tooth = layeredNoise(a, u / 2.6, v / 2.6, 2);
          const hatch = ease(0.02, 0.85, deep) * (0.35 + 0.95 * first) + ease(0.5, 1, deep) * second * 0.55;
          const k = clamp01((1 - line) * 1.05 + shade * hatch * (0.45 + 0.9 * tooth) * 0.95);
          for (let c = 0; c < 3; c++) {
            const mark = own ? Math.min(255, 128 + (data[i + c] - 128) * 1.15 - l * 0.35) * 0.85 : 38 + c * 3;
            data[i + c] = mix(paper[c], mark, k);
          }
        }),
      );
    },
  },

  cartoon: {
    label: 'Cartoon',
    group: 'Stylise',
    words: 'comic toon cel shading anime flat',
    params: [range('levels', 'Tones', 2, 10, 5), range('size', 'Smoothing', 2, 60, 12, ' px'), range('line', 'Outline', 0, 100, 65, '%'), range('vivid', 'Vivid', 0, 100, 55, '%')],
    make(data, w, h, s) {
      const size = Math.max(1, s.px('size'));
      const wide = softCopy(w, h, Math.max(1, size * 0.34), 1, loadLuma(data));
      const near = softCopy(w, h, Math.max(0.5, size * 0.14), 1, loadLuma(data));
      const a = new Float32Array(w);
      const b = new Float32Array(w);
      const steps = s.n('levels');
      // Tones snap to bands with a short soft border, so the bands have no jagged rims.
      const bands = new Float32Array(256);
      for (let v = 0; v < 256; v++) {
        const t = (v / 255) * steps;
        const k = Math.min(steps - 1, Math.floor(t));
        bands[v] = ((k + 0.45 + ease(0.84, 1, t - k)) / (steps - 0.1)) * 255;
      }
      const vivid = 1 + share(s, 'vivid') * 0.8;
      const pen = share(s, 'line');
      let row = -1;
      return stages(
        surfacePass(data, w, h, size, 34),
        wide.pass,
        near.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) {
            wide.soft.row((row = y), a);
            near.soft.row(y, b);
          }
          const l = lumaAt(data, i);
          const flat = bands[Math.min(255, Math.round(l))];
          const k = l > 4 ? flat / l : 1;
          const ink = pen > 0 ? 1 - penLine(b[x], a[x], 0.25 + pen * 0.75) * Math.min(1, pen * 1.4) : 1;
          for (let c = 0; c < 3; c++) {
            const v = data[i + c] * mix(1, k, 0.9);
            data[i + c] = (flat + (v - flat) * vivid) * ink;
          }
        }),
      );
    },
  },

  neon: {
    label: 'Neon edges',
    group: 'Stylise',
    words: 'glowing edges synthwave light lines night',
    params: [range('size', 'Line', 1, 30, 3, ' px'), range('amount', 'Brightness', 0, 100, 65, '%'), range('glow', 'Glow', 0, 100, 60, '%'), colour('night', 'Background', '#0B0714')],
    make(data, w, h, s) {
      const size = Math.max(0.7, s.px('size'));
      const copy = softCopy(w, h, size * 0.45, 4, loadColour(data));
      const rows = slopes(copy.soft, w, h, Math.max(1, size * 0.6));
      const night = rgb(s, 'night');
      const amount = share(s, 'amount');
      let halo: Float32Array | null = null;
      const step = Math.max(1, Math.round(size * 1.2));
      const glowing = softCopy(w, h, size * 4.5, 3, (i, sum, to) => {
        sum[to] += Math.max(0, data[i] - night[0]);
        sum[to + 1] += Math.max(0, data[i + 1] - night[1]);
        sum[to + 2] += Math.max(0, data[i + 2] - night[2]);
      }, step);
      const glow = share(s, 'glow') * 2.1;
      let row = -1;
      let lit = -1;
      return stages(
        copy.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) rows.row((row = y));
          const r = steepness(rows, w, 4, x, 0);
          const g = steepness(rows, w, 4, x, 1);
          const b = steepness(rows, w, 4, x, 2);
          const most = Math.max(r, g, b, 1);
          const k = ease(8, 92, most) * amount * 1.5;
          // The tube takes the hue of the surface it outlines, at full strength.
          const top = Math.max(rows.mid[x * 4], rows.mid[x * 4 + 1], rows.mid[x * 4 + 2], 1);
          const low = Math.min(rows.mid[x * 4], rows.mid[x * 4 + 1], rows.mid[x * 4 + 2]);
          const pale = top - low < 22 ? 0.35 : 1;
          for (let c = 0; c < 3; c++) {
            const own = rows.mid[x * 4 + c];
            const hue = ((own - low * 0.85 * pale) / (top - low * 0.85 * pale)) * 255;
            data[i + c] = night[c] + Math.min(1.25, k) * (hue * 0.75 + ([r, g, b][c] / most) * 85);
          }
        }),
        oncePass(() => (halo = new Float32Array(w * 3))),
        glowing.pass,
        eachPixel(w, h, (i, x, y) => {
          const line = halo as Float32Array;
          if (y !== lit) glowing.soft.row((lit = y), line);
          for (let c = 0; c < 3; c++) data[i + c] = addLight(data[i + c], line[x * 3 + c] * glow);
        }),
      );
    },
  },

  solarise: {
    label: 'Solarise',
    group: 'Stylise',
    words: 'sabattier darkroom invert highlights',
    params: [range('level', 'Turns at', 5, 95, 52, '%'), range('amount', 'Amount', 0, 100, 100, '%')],
    make(data, w, h, s) {
      const level = share(s, 'level');
      const amount = share(s, 'amount');
      const t = table((v) => {
        const x = v / 255;
        // Up to the turning point tones rise, after it they fall back, each half using the full range.
        const y = x < level ? x / level : (1 - x) / (1 - level);
        return mix(v, 255 * y * y * (3 - 2 * y), amount);
      });
      return tablePass(data, w, h, () => [t, t, t]);
    },
  },

  thermal: {
    label: 'Thermal camera',
    group: 'Stylise',
    words: 'heat map infrared temperature predator',
    params: [
      choice('palette', 'Colours', [
        ['iron', 'Iron'],
        ['rainbow', 'Rainbow'],
        ['arctic', 'Arctic'],
        ['white', 'White hot'],
      ]),
      range('soft', 'Softness', 0, 60, 7, ' px'),
      range('contrast', 'Contrast', 50, 300, 130, '%'),
      choice('hot', 'Hot', [
        ['dark', 'Dark parts'],
        ['light', 'Light parts'],
      ]),
    ],
    make(data, w, h, s) {
      const steps = ramp(HEAT[s.t('palette')]);
      const copy = softCopy(w, h, Math.max(0.3, s.px('soft') * 0.6), 1, loadLuma(data));
      const line = new Float32Array(w);
      const contrast = share(s, 'contrast');
      const flip = s.t('hot') === 'dark';
      let row = -1;
      return stages(
        copy.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) copy.soft.row((row = y), line);
          const l = line[x] / 255;
          const k = Math.round(ease(0.5 - 0.72 / contrast, 0.5 + 0.72 / contrast, flip ? 1 - l : l) * 255) * 3;
          data[i] = steps[k];
          data[i + 1] = steps[k + 1];
          data[i + 2] = steps[k + 2];
        }),
      );
    },
  },

  nightvision: {
    label: 'Night vision',
    group: 'Stylise',
    words: 'green goggles military scope',
    params: [range('gain', 'Gain', 0, 100, 55, '%'), range('noise', 'Noise', 0, 100, 50, '%'), range('scope', 'Scope', 0, 100, 60, '%'), colour('glow', 'Phosphor', '#7CFF6B'), seed()],
    make(data, w, h, s) {
      const copy = softCopy(w, h, Math.max(0.5, 5 * s.scale * (Math.max(w, h) / s.scale / 1200)), 1, loadLuma(data));
      const line = new Float32Array(w);
      const steps = ramp([[1, 6, 2], rgb(s, 'glow').map((v) => v * 0.42), rgb(s, 'glow'), [244, 255, 238]]);
      const gain = 0.6 + share(s, 'gain') * 0.8;
      const noise = share(s, 'noise');
      const scope = share(s, 'scope');
      const a = noiseTable(s.n('seed') + 15);
      const cell = Math.max(1, Math.max(w, h) / 700);
      const calm = Math.min(1, Math.max(w, h) / 420);
      let row = -1;
      return stages(
        copy.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) copy.soft.row((row = y), line);
          const l = (lumaAt(data, i) * 0.6 + line[x] * 0.4) / 255;
          const speckle = (speck(a, Math.floor(x / cell), Math.floor(y / cell)) + speck(a, Math.floor(x / cell) + 99, Math.floor(y / cell)) - 1) * noise * 0.42 * calm;
          const dx = (x + 0.5 - w / 2) / Math.min(w, h);
          const dy = (y + 0.5 - h / 2) / Math.min(w, h);
          const inside = 1 - scope * ease(0.4, 0.62, Math.sqrt(dx * dx * 0.55 + dy * dy));
          const v = clamp01((Math.pow(l, 0.85) * gain * 0.78 + speckle * (0.4 + l)) * inside);
          const k = Math.round(v * 255) * 3;
          data[i] = steps[k];
          data[i + 1] = steps[k + 1];
          data[i + 2] = steps[k + 2];
        }),
      );
    },
  },

  infrared: {
    label: 'Infrared film',
    group: 'Stylise',
    words: 'pink trees aerochrome foliage dream',
    params: [
      choice('film', 'Film', [
        ['pink', 'Red leaves'],
        ['white', 'White leaves'],
        ['mono', 'Black and white'],
      ]),
      range('amount', 'Amount', 0, 100, 100, '%'),
      range('reach', 'Leaves', 0, 100, 72, '%'),
    ],
    make(data, w, h, s) {
      const film = s.t('film');
      const amount = share(s, 'amount');
      const reach = 90 - share(s, 'reach') * 75;
      // The sky is found on a soft copy: compressed photos keep colour in coarse blocks, and those would show in grey.
      const copy = film === 'mono' ? softCopy(w, h, Math.max(1, (9 * Math.max(w, h)) / 1200), 4, loadColour(data)) : null;
      const line = new Float32Array(w * 4);
      let row = -1;
      const develop = eachPixel(w, h, (i, x, y) => {
        if (copy && y !== row) copy.soft.row((row = y), line);
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const l = lumaAt(data, i);
        // Leaves shine in infrared light. They are where green outweighs blue without red taking over.
        const leaf = ease(reach * 0.35, reach + 14, 2 * g - 0.75 * r - 1.25 * b) * ease(1.16, 1.03, r / (g + 1));
        const near = Math.min(255, l * (1 + leaf * 0.75) + leaf * 52);
        let nr: number;
        let ng: number;
        let nb: number;
        if (film === 'pink') {
          nr = mix(r * 0.96, near * 1.06 + 22, leaf);
          ng = mix(g * 0.97, l * 0.42, leaf);
          nb = mix(b * 1.04, l * 0.72 + 14, leaf);
        } else if (film === 'white') {
          nr = mix(b * 0.92, near * 1.05 + 12, leaf);
          ng = mix(g * 0.9, near + 6, leaf);
          nb = mix(r * 0.75 + b * 0.25, near * 0.96, leaf);
        } else {
          const o = x * 4;
          const own = b - r;
          const soft = line[o + 3] > 0 ? ((line[o + 2] - line[o]) * 255) / line[o + 3] : own;
          // Where the two disagree there is an edge, and the pixel speaks for itself.
          const sky = ease(-20, 80, mix(soft, own, ease(18, 60, Math.abs(soft - own))));
          nr = ng = nb = (near * (1 - 0.42 * sky) - 128) * 1.18 + 132;
        }
        data[i] = mix(r, nr, amount);
        data[i + 1] = mix(g, ng, amount);
        data[i + 2] = mix(b, nb, amount);
      });
      return copy ? stages(copy.pass, develop) : develop;
    },
  },

  xray: {
    label: 'X-ray',
    group: 'Stylise',
    words: 'negative medical scan blue bones',
    params: [range('depth', 'See through', 0, 100, 60, '%'), range('size', 'Detail', 2, 80, 16, ' px'), colour('tint', 'Tint', '#8FD0FF')],
    make(data, w, h, s) {
      const wide = softCopy(w, h, Math.max(1, s.px('size')), 1, loadLuma(data));
      const near = softCopy(w, h, Math.max(0.5, s.px('size') * 0.12), 1, loadLuma(data));
      const rows = slopes(near.soft, w, h, Math.max(1, s.px('size') * 0.12));
      const a = new Float32Array(w);
      const tint = rgb(s, 'tint');
      const steps = ramp([[2, 5, 12], tint.map((v) => v * 0.3), tint.map((v) => v * 0.8), [250, 254, 255]]);
      const depth = share(s, 'depth');
      let row = -1;
      return stages(
        wide.pass,
        near.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) {
            wide.soft.row((row = y), a);
            rows.row(y);
          }
          // Solid bodies turn into pale shadows whose rims, where the rays pass through most of them, are brightest.
          const body = 1 - a[x] / 255;
          const detail = (a[x] - rows.mid[x]) / 255;
          const rim = steepness(rows, w, 1, x, 0) / 255;
          const v = clamp01(body * mix(1.05, 0.62, depth) + detail * (0.7 + depth * 0.8) + rim * depth * 1.5 - 0.04);
          const k = Math.round(v * 255) * 3;
          data[i] = steps[k];
          data[i + 1] = steps[k + 1];
          data[i + 2] = steps[k + 2];
        }),
      );
    },
  },

  aberration: {
    label: 'Chromatic aberration',
    group: 'Stylise',
    words: 'lens fringe rgb split colour edges radial',
    params: [range('amount', 'Fringe', 0, 80, 18, ' px'), range('clear', 'Clear centre', 0, 90, 15, '%')],
    make(data, w, h, s) {
      const src = original(data);
      const amount = s.px('amount');
      const clear = share(s, 'clear');
      const half = Math.sqrt(w * w + h * h) / 2;
      // Red is read further in and blue further out, each at two places so the fringe is soft.
      const read = (x: number, y: number, dx: number, dy: number, channel: number) =>
        (sampleChannel(src.get(), w, h, x + dx, y + dy, channel) + sampleChannel(src.get(), w, h, x + dx / 2, y + dy / 2, channel)) / 2;
      return stages(
        src.pass,
        eachPixel(w, h, (i, x, y) => {
          const dx = x + 0.5 - w / 2;
          const dy = y + 0.5 - h / 2;
          const r = Math.sqrt(dx * dx + dy * dy);
          const t = r / half;
          const push = (amount * clamp01((t - clear) / (1 - clear)) * (0.4 + 0.6 * t)) / (r || 1);
          if (push * r < 0.05) return;
          data[i] = read(x + 0.5, y + 0.5, -dx * push, -dy * push, 0);
          data[i + 2] = read(x + 0.5, y + 0.5, dx * push, dy * push, 2);
        }),
      );
    },
  },
});
