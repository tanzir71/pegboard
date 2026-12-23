// Light: glows and leaks, which only ever add brightness.
import { rowsPass, stages, type Pass } from '../pass';
import { layeredNoise, noiseTable } from './grain';
import { moveAround, roundsFor, smearGrid } from './smear';
import { softCopy, type Load, type SoftCopy } from './soft';
import { choice, colour, effects, range, seed } from './spec';
import { clamp01, eachPixel, ease, lumaAt, mix, rgb, share } from './tools';
import { createRandom } from '../random';

/** Lay light over a pixel the way a second projector would: never past white. */
export const addLight = (below: number, light: number): number => 255 - ((255 - below) * (255 - Math.min(255, light))) / 255;

/** The colour of everything brighter than `level` (0 to 255), fading in around it. */
const brightParts =
  (data: Uint8ClampedArray, level: number): Load =>
  (i, sum, to) => {
    const k = (ease(level - 40, level + 25, Math.max(data[i], data[i + 1], data[i + 2]) * 0.5 + lumaAt(data, i) * 0.5) * data[i + 3]) / 255;
    if (k === 0) return;
    sum[to] += data[i] * k;
    sum[to + 1] += data[i + 1] * k;
    sum[to + 2] += data[i + 2] * k;
  };

function addSoft(data: Uint8ClampedArray, w: number, h: number, copies: SoftCopy[], strength: number, add: (i: number, r: number, g: number, b: number) => void): Pass {
  const lines = copies.map(() => new Float32Array(w * 3));
  return stages(
    ...copies.map((c) => c.pass),
    rowsPass(h, (y) => {
      copies.forEach((c, k) => c.soft.row(y, lines[k]));
      for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
        let r = 0;
        let g = 0;
        let b = 0;
        for (const line of lines) {
          r += line[x * 3];
          g += line[x * 3 + 1];
          b += line[x * 3 + 2];
        }
        add(i, r * strength, g * strength, b * strength);
      }
    }),
  );
}

export const LIGHT = effects({
  bloom: {
    label: 'Glow',
    group: 'Light',
    words: 'bloom dreamy soft highlights orton',
    params: [range('amount', 'Amount', 0, 100, 55, '%'), range('radius', 'Radius', 2, 200, 36, ' px'), range('level', 'Glows above', 0, 100, 62, '%')],
    make(data, w, h, s) {
      const load = brightParts(data, s.n('level') * 2.55);
      const copies = [softCopy(w, h, Math.max(1, s.px('radius') / 3), 3, load), softCopy(w, h, Math.max(1.5, s.px('radius')), 3, load)];
      return addSoft(data, w, h, copies, share(s, 'amount') * 0.55, (i, r, g, b) => {
        data[i] = addLight(data[i], r);
        data[i + 1] = addLight(data[i + 1], g);
        data[i + 2] = addLight(data[i + 2], b);
      });
    },
  },

  halation: {
    label: 'Halation',
    group: 'Light',
    words: 'red glow film night lights edges',
    params: [range('amount', 'Amount', 0, 100, 70, '%'), range('radius', 'Radius', 2, 120, 18, ' px'), range('level', 'Glows above', 0, 100, 68, '%'), colour('glow', 'Glow', '#FF3B14')],
    make(data, w, h, s) {
      const level = s.n('level') * 2.55;
      const copy = softCopy(w, h, Math.max(0.8, s.px('radius')), 1, (i, sum, to) => (sum[to] += ease(level - 30, level + 30, lumaAt(data, i)) * data[i + 3]));
      const line = new Float32Array(w);
      const glow = rgb(s, 'glow');
      const amount = share(s, 'amount') * 1.25;
      let row = -1;
      return stages(
        copy.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) copy.soft.row((row = y), line);
          // Light bounces off the back of the film, so the ring shows in the dark next to a bright edge, not on it.
          const k = (line[x] / 255) * amount * (1 - 0.75 * ease(level - 60, level + 20, lumaAt(data, i)));
          for (let c = 0; c < 3; c++) data[i + c] = addLight(data[i + c], glow[c] * k);
        }),
      );
    },
  },

  rays: {
    label: 'Light rays',
    group: 'Light',
    words: 'god rays sun beams volumetric',
    params: [range('amount', 'Amount', 0, 100, 70, '%'), range('length', 'Length', 5, 100, 60, '%'), range('streaks', 'Streaks', 0, 100, 70, '%'), range('level', 'From brighter than', 0, 100, 60, '%'), range('cx', 'Sun across', -20, 120, 78, '%'), range('cy', 'Sun down', -20, 120, 4, '%'), colour('glow', 'Light', '#FFF1CC')],
    make(data, w, h, s) {
      const step = Math.max(1, Math.round(Math.max(w, h) / 900));
      const load = brightParts(data, s.n('level') * 2.55);
      const cx = share(s, 'cx') * w;
      const cy = share(s, 'cy') * h;
      const reach = Math.sqrt(w * w + h * h) * 0.75;
      const copy = softCopy(
        w,
        h,
        0,
        1,
        (i, sum, to) => {
          const at = i / 4;
          const dx = (at % w) - cx;
          const dy = Math.floor(at / w) - cy;
          const near = 1 - Math.sqrt(dx * dx + dy * dy) / reach;
          if (near <= 0) return;
          one[0] = one[1] = one[2] = 0;
          load(i, one, 0);
          sum[to] += ((one[0] + one[1] + one[2]) / 3) * near;
        },
        step,
      );
      const one = new Float32Array(3);
      const length = share(s, 'length') * 0.85;
      const rounds = roundsFor((length * reach) / step);
      const samples = Math.pow(2, rounds);
      const line = new Float32Array(w);
      const glow = rgb(s, 'glow').map((v) => v / 255);
      const amount = share(s, 'amount');
      const streaks = share(s, 'streaks');
      const beams = noiseTable(77);
      let row = -1;
      return stages(
        copy.pass,
        smearGrid(copy.grid, copy.cols, copy.rows, 1, rounds, 0, (t) => moveAround(cx / step, cy / step, 0, Math.pow(1 - length, t / samples))),
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) copy.soft.row((row = y), line);
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          const angle = Math.atan2(dy, dx);
          // Beams of uneven strength, fine near the light and wider further out.
          const beam = layeredNoise(beams, angle * 9 + 40, 3.5, 3);
          const l = line[x] * amount * (1.25 - streaks) + line[x] * amount * streaks * 2.6 * ease(0.42, 0.72, beam);
          for (let c = 0; c < 3; c++) data[i + c] = addLight(data[i + c], l * glow[c]);
        }),
      );
    },
  },

  leak: {
    label: 'Light leak',
    group: 'Light',
    words: 'film burn flare orange analogue',
    params: [
      range('amount', 'Amount', 0, 100, 80, '%'),
      choice('from', 'Side', [
        ['right', 'Right'],
        ['left', 'Left'],
        ['top', 'Top'],
        ['bottom', 'Bottom'],
      ]),
      range('size', 'Reach', 10, 100, 55, '%'),
      colour('hot', 'Near', '#FFC24A'),
      colour('far', 'Far', '#E8265B'),
      seed(4),
    ],
    make(data, w, h, s) {
      const next = createRandom(s.n('seed') + 31);
      const from = s.t('from');
      const upright = from === 'left' || from === 'right';
      const hot = rgb(s, 'hot');
      const far = rgb(s, 'far');
      const amount = share(s, 'amount');
      const size = share(s, 'size');
      // A few soft tongues of light reaching in from one side, at different heights.
      const tongues = Array.from({ length: 4 }, () => ({ at: next(), wide: 0.12 + next() * 0.32, deep: (0.35 + next() * 0.65) * size, lean: (next() - 0.5) * 0.7, power: 0.5 + next() * 0.6 }));
      return eachPixel(w, h, (i, x, y) => {
        const u = (x + 0.5) / w;
        const v = (y + 0.5) / h;
        const deep = from === 'right' ? 1 - u : from === 'left' ? u : from === 'top' ? v : 1 - v;
        const along = upright ? v : u;
        let light = 0;
        for (const t of tongues) {
          const d = (along - t.at - t.lean * deep) / t.wide;
          const a = deep / t.deep;
          light += t.power * Math.exp(-d * d - a * a * 2.2);
        }
        light *= amount;
        if (light < 0.004) return;
        const heat = clamp01(light * 1.1 - 0.15);
        for (let c = 0; c < 3; c++) data[i + c] = addLight(data[i + c], mix(far[c], hot[c], heat) * Math.min(1, light * 1.25));
      });
    },
  },
});

