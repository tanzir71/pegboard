// Print: ink on paper, by hand or by machine.
import { blueNoise, BLUE_SIDE } from '../blue-noise';
import { createHalftonePass } from '../halftone';
import { laterPass, rowsPass, stages, type Pass } from '../pass';
import { dab } from './draw';
import { flowStrokes } from './flow';
import { layeredNoise, noiseTable, slowField, smoothNoise, speck } from './grain';
import { readGrid } from './smear';
import { loadColour, loadLuma, softCopy, type SoftCopy } from './soft';
import { centre, choice, colour, effects, range, seed, type Settings } from './spec';
import { clamp01, eachPixel, ease, lumaAt, mix, original, radians, rgb, share, table, tablePass, TAU } from './tools';

const INK = '#15191F';
const PAPER = '#FBF8F1';

/** One colour for the marks, or whatever the picture has at that place. */
const inkChoice = () =>
  choice('from', 'Colour', [
    ['ink', 'One ink'],
    ['picture', 'From the picture'],
  ]);

/**
 * Marks drawn pixel by pixel: `cover(x, y, dark)` tells how much ink lies there. Places are given in px of the full image,
 * so a preview shows the same marks. `dark` is how dark the picture is around that place, 0 to 1.
 */
function inkPass(data: Uint8ClampedArray, w: number, h: number, s: Settings, sigma: number, cover: (x: number, y: number, dark: number, tone: number) => number): Pass {
  const tone = softCopy(w, h, sigma, 1, loadLuma(data));
  const colours = s.t('from') === 'picture' ? softCopy(w, h, Math.max(1, sigma), 4, loadColour(data)) : null;
  const ink = rgb(s, 'ink');
  const paper = rgb(s, 'paper');
  const line = new Float32Array(w);
  const wide = new Float32Array(colours ? w * 4 : 0);
  const back = 1 / s.scale;
  let row = -1;
  return stages(
    tone.pass,
    ...(colours ? [colours.pass] : []),
    eachPixel(w, h, (i, x, y) => {
      if (y !== row) {
        tone.soft.row((row = y), line);
        if (colours) colours.soft.row(y, wide);
      }
      const k = clamp01(cover((x + 0.5) * back, (y + 0.5) * back, 1 - line[x] / 255, line[x]));
      for (let c = 0; c < 3; c++) {
        // Picture colours are deepened a little: they only cover part of the paper.
        const mark = colours ? (wide[x * 4 + c] * 180) / Math.max(1, wide[x * 4 + 3]) : ink[c];
        data[i + c] = mix(paper[c], mark, k);
      }
    }),
  );
}

/** How much of a line is under a pixel: `d` is the distance to its middle and `half` its half width, both in full-size px. */
const stroke = (d: number, half: number, scale: number): number => {
  const edge = 0.5 / scale;
  return half <= 0 ? 0 : clamp01((half - d + edge) / (2 * edge)) * Math.min(1, (half * 2) / edge);
};

/** A tone curve for line art: clean paper in the lights, solid in the darks. */
const press = (dark: number, contrast: number): number => ease(0.5 - 0.62 / contrast, 0.5 + 0.62 / contrast, dark);

export const PRINT = effects({
  riso: {
    label: 'Risograph',
    group: 'Print',
    words: 'riso spot colour grain overprint zine',
    params: [
      choice('inks', 'Inks', [
        ['two', 'Two'],
        ['three', 'Three'],
      ]),
      colour('a', 'Ink 1', '#FF4C65'),
      colour('b', 'Ink 2', '#0071C6'),
      colour('c', 'Ink 3', '#FFD23F'),
      colour('paper', 'Paper', '#F7F2E7'),
      range('grain', 'Grain', 0, 100, 60, '%'),
      range('offset', 'Slip', 0, 40, 5, ' px'),
      seed(),
    ],
    shows: (s, key) => key !== 'c' || s.t('inks') === 'three',
    make(data, w, h, s) {
      const src = original(data);
      const three = s.t('inks') === 'three';
      const paper = rgb(s, 'paper');
      const inks = (three ? ['a', 'b', 'c'] : ['a', 'b']).map((key) => rgb(s, key).map((v) => 1 - v / 255));
      // Each ink prints what it would absorb: a red ink takes the greens and blues, a blue ink the reds.
      const reads = inks.map((ink) => {
        const sum = ink[0] + ink[1] + ink[2] || 1;
        return ink.map((v) => v / sum);
      });
      const slip = s.px('offset');
      const moves = [
        [slip, slip * 0.45],
        [-slip * 0.4, -slip * 0.6],
        [slip * 0.1, slip],
      ].map(([x, y]) => [Math.round(x), Math.round(y)]);
      const grain = share(s, 'grain');
      const size = Math.max(1, Math.round((1.4 * Math.max(w, h)) / 1200));
      const noises = inks.map((_v, k) => noiseTable(s.n('seed') * 3 + k));
      const uneven = noiseTable(s.n('seed') + 401);
      const calm = Math.min(1, 1.2 * s.scale + 0.2);
      return stages(
        src.pass,
        eachPixel(w, h, (i, x, y) => {
          const from = src.get();
          let r = paper[0];
          let g = paper[1];
          let b = paper[2];
          for (let k = 0; k < inks.length; k++) {
            const px = Math.min(w - 1, Math.max(0, x - moves[k][0]));
            const py = Math.min(h - 1, Math.max(0, y - moves[k][1]));
            const p = (py * w + px) * 4;
            const read = reads[k];
            const dark = ((1 - (from[p] * read[0] + from[p + 1] * read[1] + from[p + 2] * read[2]) / 255) * from[p + 3]) / 255;
            const wanted = three ? 0.94 * ease(0.1, 1, dark) : ease(0.04, 0.92, dark);
            const n = speck(noises[k], (x / size) | 0, (y / size) | 0);
            const dotted = clamp01((wanted - n) * 5 + 0.5);
            const patch = 1 - 0.16 * grain * smoothNoise(uneven, x / (w * 0.09) + k * 9, y / (w * 0.05));
            const cover = mix(wanted, dotted, grain * calm) * patch * 0.96;
            const ink = inks[k];
            r *= 1 - cover * ink[0];
            g *= 1 - cover * ink[1];
            b *= 1 - cover * ink[2];
          }
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
        }),
      );
    },
  },

  stipple: {
    label: 'Stipple',
    group: 'Print',
    words: 'pointillism dots pen dotwork',
    params: [range('size', 'Spacing', 2, 40, 4, ' px'), range('dot', 'Dot', 20, 150, 80, '%'), range('contrast', 'Contrast', 50, 300, 130, '%'), inkChoice(), colour('ink', 'Ink', INK), colour('paper', 'Paper', PAPER)],
    shows: (s, key) => key !== 'ink' || s.t('from') === 'ink',
    make(data, w, h, s) {
      const gap = Math.max(1.5, s.px('size'));
      const copy: SoftCopy = softCopy(w, h, gap * 0.45, 4, loadColour(data));
      const ranks = blueNoise();
      const sway = noiseTable(3);
      const tilt = noiseTable(4);
      const ink = rgb(s, 'ink');
      const paper = rgb(s, 'paper');
      const own = s.t('from') === 'picture';
      const contrast = share(s, 'contrast');
      const size = share(s, 'dot') * gap * 0.62;
      const mean = new Float32Array(4);
      const cols = Math.ceil(w / gap) + 1;
      return stages(
        copy.pass,
        eachPixel(w, h, (i) => {
          data[i] = paper[0];
          data[i + 1] = paper[1];
          data[i + 2] = paper[2];
        }),
        rowsPass(Math.ceil(h / gap) + 1, (cy) => {
          for (let cx = 0; cx < cols; cx++) {
            const rank = ranks[(cy % BLUE_SIDE) * BLUE_SIDE + (cx % BLUE_SIDE)];
            const x = (cx + 0.5 + (speck(sway, cx, cy) - 0.5) * 0.6) * gap;
            const y = (cy + 0.5 + (speck(tilt, cx, cy) - 0.5) * 0.6) * gap;
            readGrid(copy.grid(), copy.cols, copy.rows, 4, x / copy.step, y / copy.step, mean);
            if (mean[3] < 8) continue;
            const k = 255 / mean[3];
            const l = (0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2]) * k;
            const dark = press(1 - l / 255, contrast);
            if (dark <= rank * 0.97 + 0.01) continue;
            const r = size * (0.75 + 0.5 * dark);
            if (own) dab(data, w, h, x, y, r, mean[0] * k * 0.78, mean[1] * k * 0.78, mean[2] * k * 0.78);
            else dab(data, w, h, x, y, r, ink[0], ink[1], ink[2]);
          }
        }),
      );
    },
  },

  crosshatch: {
    label: 'Crosshatch',
    group: 'Print',
    words: 'pen ink drawing hatching sketch lines',
    params: [range('size', 'Spacing', 3, 48, 7, ' px'), range('angle', 'Angle', 0, 90, 45, '°'), range('contrast', 'Contrast', 50, 300, 105, '%'), range('hand', 'By hand', 0, 100, 45, '%'), inkChoice(), colour('ink', 'Ink', '#1B2740'), colour('paper', 'Paper', PAPER)],
    shows: (s, key) => key !== 'ink' || s.t('from') === 'ink',
    make(data, w, h, s) {
      const gap = Math.max(2, s.n('size'));
      const contrast = share(s, 'contrast');
      const hand = share(s, 'hand');
      const noise = noiseTable(12);
      // Each set of lines joins in at a darker tone than the one before.
      const sets = [0, 90, 45, 135].map((turn, k) => {
        const a = radians(s.n('angle') + turn);
        return { cos: Math.cos(a), sin: Math.sin(a), from: [0.06, 0.4, 0.66, 0.86][k] };
      });
      return inkPass(data, w, h, s, Math.max(0.6, gap * s.scale * 0.3), (x, y, tone) => {
        const dark = press(tone, contrast);
        let paper = 1;
        for (let k = 0; k < sets.length; k++) {
          const set = sets[k];
          if (dark < set.from) break;
          const along = x * set.cos + y * set.sin;
          const across = (-x * set.sin + y * set.cos) / gap + hand * 0.9 * (smoothNoise(noise, along / (gap * 14), (k * 50 + (-x * set.sin + y * set.cos) / gap) * 0.35) - 0.5);
          const row = Math.floor(across);
          const push = 1 - hand * 0.7 * smoothNoise(noise, along / (gap * 5) + row * 7.7, row * 3.1 + k * 40);
          const half = gap * (0.06 + 0.17 * ease(set.from, set.from + 0.5, dark)) * push;
          paper *= 1 - stroke(Math.abs(across - row - 0.5) * gap, half, s.scale);
        }
        return 1 - paper;
      });
    },
  },

  engraving: {
    label: 'Engraved lines',
    group: 'Print',
    words: 'banknote etching guilloche contour portrait',
    params: [range('size', 'Spacing', 3, 48, 7, ' px'), range('angle', 'Angle', -90, 90, 20, '°'), range('relief', 'Follow the shape', 0, 100, 60, '%'), range('contrast', 'Contrast', 50, 300, 120, '%'), inkChoice(), colour('ink', 'Ink', '#16382F'), colour('paper', 'Paper', '#F5F2E6')],
    shows: (s, key) => key !== 'ink' || s.t('from') === 'ink',
    make(data, w, h, s) {
      const gap = Math.max(2, s.n('size'));
      const a = radians(s.n('angle'));
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const contrast = share(s, 'contrast');
      const form = softCopy(w, h, Math.max(2, gap * s.scale * 1.6), 1, loadLuma(data));
      const line = new Float32Array(w);
      const relief = (share(s, 'relief') * 7) / 255;
      let row = -1;
      const marks = inkPass(data, w, h, s, Math.max(0.6, gap * s.scale * 0.35), (x, y, tone) => {
        const py = Math.min(h - 1, Math.floor(y * s.scale));
        if (py !== row) form.soft.row((row = py), line);
        const dark = press(tone, contrast);
        // Lines are pushed sideways by the brightness, so they climb over the shapes like contour lines.
        const across = (-x * sin + y * cos) / gap + line[Math.min(w - 1, Math.floor(x * s.scale))] * relief;
        const main = stroke(Math.abs(across - Math.floor(across) - 0.5) * gap, gap * (0.045 + 0.42 * dark), s.scale);
        if (dark < 0.62) return main;
        const second = (x * cos + y * sin) / gap / 0.9;
        const cross = stroke(Math.abs(second - Math.floor(second) - 0.5) * gap, gap * 0.34 * ease(0.62, 1, dark), s.scale);
        return 1 - (1 - main) * (1 - cross);
      });
      return stages(form.pass, marks);
    },
  },

  woodcut: {
    label: 'Woodcut',
    group: 'Print',
    words: 'linocut block print carved gouge relief',
    params: [range('size', 'Gouge', 3, 40, 7, ' px'), range('length', 'Length', 10, 200, 60, ' px'), range('contrast', 'Contrast', 50, 300, 150, '%'), range('level', 'Darkness', 0, 100, 50, '%'), inkChoice(), colour('ink', 'Ink', '#1C1712'), colour('paper', 'Paper', '#F3E9D6'), seed()],
    shows: (s, key) => key !== 'ink' || s.t('from') === 'ink',
    make(data, w, h, s) {
      const size = Math.max(2, s.px('size'));
      const strokes = flowStrokes(data, w, h, size, Math.max(4, s.px('length')), s.n('seed'));
      const line = new Float32Array(w);
      const contrast = share(s, 'contrast');
      const shift = (s.n('level') - 50) / 110;
      let row = -1;
      return stages(
        strokes.pass,
        inkPass(data, w, h, s, Math.max(0.5, size * 0.22), (x, y, tone) => {
          const py = Math.min(h - 1, Math.floor(y * s.scale));
          if (py !== row) strokes.soft.row((row = py), line);
          const dark = press(tone + shift, contrast);
          return clamp01((dark * 1.12 - 0.06 - line[Math.min(w - 1, Math.floor(x * s.scale))]) * 7 + 0.5);
        }),
      );
    },
  },

  spiral: {
    label: 'Spiral',
    group: 'Print',
    words: 'single line rings circles portrait vinyl',
    params: [
      range('size', 'Spacing', 3, 48, 8, ' px'),
      choice('shape', 'Line', [
        ['spiral', 'One spiral'],
        ['rings', 'Rings'],
      ]),
      range('contrast', 'Contrast', 50, 300, 115, '%'),
      ...centre(),
      inkChoice(),
      colour('ink', 'Ink', INK),
      colour('paper', 'Paper', PAPER),
    ],
    shows: (s, key) => key !== 'ink' || s.t('from') === 'ink',
    make(data, w, h, s) {
      const gap = Math.max(2, s.n('size'));
      const cx = (share(s, 'cx') * w) / s.scale;
      const cy = (share(s, 'cy') * h) / s.scale;
      const contrast = share(s, 'contrast');
      const spiral = s.t('shape') === 'spiral' ? 1 : 0;
      return inkPass(data, w, h, s, Math.max(0.6, gap * s.scale * 0.35), (x, y, tone) => {
        const dx = x - cx;
        const dy = y - cy;
        const turn = Math.sqrt(dx * dx + dy * dy) / gap - spiral * (Math.atan2(dy, dx) / TAU);
        return stroke(Math.abs(turn - Math.floor(turn) - 0.5) * gap, gap * (0.05 + 0.45 * press(tone, contrast)), s.scale);
      });
    },
  },

  newspaper: {
    label: 'Newspaper',
    group: 'Print',
    words: 'newsprint press old halftone',
    params: [range('size', 'Screen', 3, 40, 6, ' px'), range('age', 'Age', 0, 100, 50, '%'), colour('ink', 'Ink', '#2B2927'), seed()],
    make(data, w, h, s) {
      const age = share(s, 'age');
      const bump = table((v) => 255 * ease(-0.05, 0.95, Math.pow(v / 255, 0.9)));
      const paper: [number, number, number] = [mix(244, 226, age), mix(241, 212, age), mix(233, 184, age)];
      const [r, g, b] = rgb(s, 'ink');
      const noise = noiseTable(s.n('seed') + 5);
      const fine = noiseTable(s.n('seed') + 6);
      const back = 1 / s.scale;
      const calm = Math.min(1, s.scale * 1.6);
      const blotch = slowField(w, s.scale * 3, (x, y) => (layeredNoise(noise, ((x + 0.5) * back) / 90, ((y + 0.5) * back) / 60, 3) - 0.5) * 34 * age);
      const bare = slowField(w, s.scale, (x, y) => ease(0.55, 0.85, smoothNoise(noise, ((x + 0.5) * back) / 7, ((y + 0.5) * back) / 7)) * 70 * age);
      let row = -1;
      return stages(
        tablePass(data, w, h, () => [bump, bump, bump]),
        laterPass(h, () => createHalftonePass(data, w, h, { cell: Math.max(2, s.px('size')), angle: 45, shape: 'dot', inks: 'one', ink: [r, g, b], paper })),
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) {
            blotch.row((row = y));
            bare.row(y);
          }
          // Fibres and blotches in the pulp, and ink that did not take everywhere.
          const pulp = blotch.at(x) + (speck(fine, Math.floor(((x + 0.5) * back) / 1.5), Math.floor(((y + 0.5) * back) / 3)) - 0.5) * (10 + 16 * age) * calm;
          const worn = (1 - lumaAt(data, i) / 255) * bare.at(x);
          data[i] += pulp + worn;
          data[i + 1] += pulp + worn;
          data[i + 2] += pulp * 0.8 + worn;
        }),
      );
    },
  },

  photocopy: {
    label: 'Photocopy',
    group: 'Print',
    words: 'xerox toner punk zine copier',
    params: [range('dark', 'Darkness', 0, 100, 52, '%'), range('radius', 'Detail', 2, 80, 12, ' px'), range('noise', 'Toner dust', 0, 100, 45, '%'), colour('ink', 'Toner', '#17171A'), colour('paper', 'Paper', '#F6F5F1'), seed()],
    make(data, w, h, s) {
      const wide = softCopy(w, h, Math.max(1.2, s.px('radius')), 1, loadLuma(data));
      const near = softCopy(w, h, Math.max(0.4, s.px('radius') * 0.07), 1, loadLuma(data));
      const a = new Float32Array(w);
      const b = new Float32Array(w);
      const ink = rgb(s, 'ink');
      const paper = rgb(s, 'paper');
      const level = 60 + s.n('dark') * 1.3;
      const noise = share(s, 'noise');
      const toner = noiseTable(s.n('seed') + 2);
      const blot = noiseTable(s.n('seed') + 3);
      const back = 1 / s.scale;
      const calm = Math.min(1, s.scale * 1.8);
      let row = -1;
      return stages(
        wide.pass,
        near.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) {
            wide.soft.row((row = y), a);
            near.soft.row(y, b);
          }
          const u = (x + 0.5) * back;
          const v = (y + 0.5) * back;
          // A copier sees contrast better than tone: edges go black and the middle of a dark area starves.
          const tone = b[x] + (b[x] - a[x]) * 2.6;
          let k = clamp01((level - tone) / 26 + 0.5);
          const starve = ease(0.35, 0.75, layeredNoise(blot, u / 60, v / 24, 3)) * 0.4;
          k *= 1 - noise * (starve + 0.45 * calm * ease(0.55, 1, speck(toner, Math.floor(u / 1.4), Math.floor(v / 1.4))));
          const dust = speck(blot, Math.floor(u / 2), Math.floor(v / 2));
          if (dust > 1 - 0.006 * noise) k = Math.max(k, 0.8 * calm);
          for (let c = 0; c < 3; c++) data[i + c] = mix(paper[c], ink[c], k);
        }),
      );
    },
  },

  misregister: {
    label: 'Misregistration',
    group: 'Print',
    words: 'cmyk offset plates colour slip press',
    params: [range('distance', 'Slip', 0, 60, 9, ' px'), range('angle', 'Angle', 0, 360, 20, '°')],
    make(data, w, h, s) {
      const src = original(data);
      const slip = s.px('distance');
      // Cyan, magenta and yellow each slide their own way. Black stays, and carries most of the drawing.
      const moves = [0, 130, 235].map((turn, k) => {
        const a = radians(s.n('angle') + turn);
        const far = slip * [1, 0.8, 0.9][k];
        return [Math.round(Math.cos(a) * far), Math.round(Math.sin(a) * far)];
      });
      return stages(
        src.pass,
        eachPixel(w, h, (i, x, y) => {
          const from = src.get();
          const black = 0.55 * Math.min(255 - from[i], 255 - from[i + 1], 255 - from[i + 2]);
          for (let c = 0; c < 3; c++) {
            const px = Math.min(w - 1, Math.max(0, x - moves[c][0]));
            const py = Math.min(h - 1, Math.max(0, y - moves[c][1]));
            const p = (py * w + px) * 4;
            const own = 255 - from[p + c] - 0.55 * Math.min(255 - from[p], 255 - from[p + 1], 255 - from[p + 2]);
            data[i + c] = 255 - own * (from[p + 3] / 255) - black;
          }
        }),
      );
    },
  },
});
