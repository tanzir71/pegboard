// Adjust and Colour: effects that change how bright a pixel is and what colour it has, and leave it where it is.
import { curveTable, parseCurve, STRAIGHT } from '../curve';
import { oncePass, stages } from '../pass';
import { loadColour, loadLuma, softCopy } from './soft';
import { choice, colour, curve, effects, range } from './spec';
import { clamp01, eachPixel, ease, lumaAt, mix, putHsl, radians, ramp, rgb, share, table, tablePass, toHsl } from './tools';

/** The middle of each hue range, in sixths of the colour wheel. */
const HUES: Record<string, number> = { red: 0, orange: 0.5, yellow: 1, green: 2, cyan: 3, blue: 3.75, purple: 4.5, magenta: 5.2 };

/** Counts of each byte value per channel, sampled so that a large picture costs no more than a small one. */
function histogram(data: Uint8ClampedArray): Float64Array[] {
  const out = [new Float64Array(256), new Float64Array(256), new Float64Array(256)];
  const stride = Math.max(1, Math.floor(data.length / 4 / 400000)) * 4;
  for (let i = 0; i < data.length; i += stride) {
    if (data[i + 3] < 128) continue;
    out[0][data[i]]++;
    out[1][data[i + 1]]++;
    out[2][data[i + 2]]++;
  }
  return out;
}

/** The values that leave `clip` (0 to 1) of the pixels outside at either end. */
function endsOf(counts: ArrayLike<number>, clip: number): [number, number] {
  let total = 0;
  for (let i = 0; i < 256; i++) total += counts[i];
  let low = 0;
  let high = 255;
  for (let seen = 0; low < 255 && (seen += counts[low]) <= total * clip; ) low++;
  for (let seen = 0; high > 0 && (seen += counts[high]) <= total * clip; ) high--;
  return high > low ? [low, high] : [0, 255];
}

export const TONE = effects({
  levels: {
    label: 'Levels',
    group: 'Adjust',
    words: 'black point white point midtones histogram',
    params: [
      choice('channel', 'Channel', [
        ['all', 'All'],
        ['red', 'Red'],
        ['green', 'Green'],
        ['blue', 'Blue'],
      ]),
      range('black', 'Black point', 0, 250, 20),
      range('mid', 'Midtones', 0.1, 4, 1.1, '', 0.05),
      range('white', 'White point', 5, 255, 232),
      range('low', 'Darkest result', 0, 255, 0),
      range('high', 'Lightest result', 0, 255, 255),
    ],
    make(data, w, h, s) {
      const black = s.n('black');
      const white = Math.max(black + 1, s.n('white'));
      const low = s.n('low');
      const high = s.n('high');
      const t = table((v) => mix(low, high, Math.pow(clamp01((v - black) / (white - black)), 1 / s.n('mid'))));
      const same = table((v) => v);
      const on = s.t('channel');
      const pick = (name: string) => (on === 'all' || on === name ? t : same);
      return tablePass(data, w, h, () => [pick('red'), pick('green'), pick('blue')]);
    },
  },

  curves: {
    label: 'Curves',
    group: 'Adjust',
    words: 'tone curve contrast channels',
    params: [curve('all', 'All', '0,0;64,48;192,210;255,255'), curve('red', 'Red', STRAIGHT), curve('green', 'Green', STRAIGHT), curve('blue', 'Blue', STRAIGHT)],
    make(data, w, h, s) {
      const every = curveTable(parseCurve(s.t('all')));
      const through = (key: string) => {
        const own = curveTable(parseCurve(s.t(key)));
        return table((v) => every[Math.min(255, Math.max(0, Math.round(own[v])))]);
      };
      return tablePass(data, w, h, () => [through('red'), through('green'), through('blue')]);
    },
  },

  tone: {
    label: 'Shadows and highlights',
    group: 'Adjust',
    words: 'recover lift hdr fill light',
    params: [range('shadows', 'Shadows', -100, 100, 60), range('highlights', 'Highlights', -100, 100, -50), range('radius', 'Area', 4, 200, 40, ' px')],
    make(data, w, h, s) {
      const soft = softCopy(w, h, Math.max(1, s.px('radius')), 1, loadLuma(data));
      const line = new Float32Array(w);
      const lift = share(s, 'shadows') * 1.7;
      const hold = share(s, 'highlights') * 0.6;
      let row = -1;
      return stages(
        soft.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) soft.soft.row((row = y), line);
          // Mostly the brightness of the neighbourhood, so detail inside a shadow keeps its contrast.
          const l = (line[x] * 0.65 + lumaAt(data, i) * 0.35) / 255;
          const low = ease(0.55, 0, l);
          const high = ease(0.4, 1, l);
          const gain = Math.pow(2, lift * low + hold * high);
          // Tones that were squeezed together have lost colour too: give a little back.
          const own = lumaAt(data, i) * gain;
          const rich = 1 + 0.35 * Math.max(0, lift * low - hold * high * 1.6);
          for (let c = 0; c < 3; c++) data[i + c] = own + (data[i + c] * gain - own) * rich;
        }),
      );
    },
  },

  vibrance: {
    label: 'Vibrance',
    group: 'Adjust',
    words: 'saturation muted colours',
    params: [range('amount', 'Amount', -100, 100, 60)],
    make(data, w, h, s) {
      const amount = share(s, 'amount');
      return eachPixel(w, h, (i) => {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const l = lumaAt(data, i);
        const spread = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
        // Pale colours move most. Skin, where red leads and blue trails, moves half as far.
        const skin = r > g && g > b ? 0.5 : 1;
        const k = 1 + amount * (amount > 0 ? (1 - spread) * (1 - spread) * 1.6 * skin : 1 - spread * 0.5);
        data[i] = l + (r - l) * k;
        data[i + 1] = l + (g - l) * k;
        data[i + 2] = l + (b - l) * k;
      });
    },
  },

  gamma: {
    label: 'Gamma',
    group: 'Adjust',
    words: 'midtones brighten darken',
    params: [range('gamma', 'Gamma', 0.2, 4, 1.4, '', 0.05)],
    make(data, w, h, s) {
      const t = table((v) => 255 * Math.pow(v / 255, 1 / s.n('gamma')));
      return tablePass(data, w, h, () => [t, t, t]);
    },
  },

  clarity: {
    label: 'Clarity',
    group: 'Adjust',
    words: 'local contrast structure detail punch',
    params: [range('amount', 'Amount', -100, 100, 50), range('radius', 'Area', 2, 160, 18, ' px')],
    make(data, w, h, s) {
      const soft = softCopy(w, h, Math.max(0.5, s.px('radius')), 1, loadLuma(data));
      const line = new Float32Array(w);
      const amount = share(s, 'amount') * 1.3;
      let row = -1;
      return stages(
        soft.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) soft.soft.row((row = y), line);
          const l = lumaAt(data, i);
          // Strongest in the middle tones: black and white have nowhere left to go.
          const room = 4 * (l / 255) * (1 - l / 255);
          const d = (l - line[x]) * amount * (0.25 + 0.75 * room);
          data[i] += d;
          data[i + 1] += d;
          data[i + 2] += d;
        }),
      );
    },
  },

  dehaze: {
    label: 'Dehaze',
    group: 'Adjust',
    words: 'fog mist haze clear',
    params: [range('amount', 'Amount', -100, 100, 60)],
    make(data, w, h, s) {
      // Haze lifts the darkest channel of every pixel. Its local average tells how much haze lies in front.
      const least = (i: number) => Math.min(data[i], data[i + 1], data[i + 2]);
      const soft = softCopy(w, h, Math.max(1, Math.max(w, h) / 60), 1, (i, sum, to) => (sum[to] += least(i)));
      const line = new Float32Array(w);
      const amount = share(s, 'amount');
      let air = 235;
      let row = -1;
      return stages(
        soft.pass,
        oncePass(() => {
          const counts = new Float64Array(256);
          for (const v of soft.grid()) counts[Math.min(255, Math.round(v))]++;
          air = Math.max(90, endsOf(counts, 0.01)[1]);
        }),
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) soft.soft.row((row = y), line);
          const haze = clamp01((line[x] * 0.7 + least(i) * 0.3) / air);
          if (amount < 0) {
            const k = -amount * 0.75 * (0.35 + 0.65 * haze);
            for (let c = 0; c < 3; c++) data[i + c] += (air - data[i + c]) * k;
            return;
          }
          const clear = Math.max(0.25, 1 - amount * 0.85 * haze);
          for (let c = 0; c < 3; c++) data[i + c] = (data[i + c] - air) / clear + air;
        }),
      );
    },
  },

  autolevels: {
    label: 'Auto levels',
    group: 'Adjust',
    words: 'auto contrast normalise equalise fix',
    params: [
      range('amount', 'Amount', 0, 100, 100, '%'),
      choice('by', 'Stretch', [
        ['each', 'Each channel'],
        ['together', 'All together'],
      ]),
      range('clip', 'Ignore outer', 0, 5, 0.5, '%', 0.1),
    ],
    make(data, w, h, s) {
      return tablePass(data, w, h, () => {
        const counts = histogram(data);
        const ends = counts.map((c) => endsOf(c, share(s, 'clip')));
        if (s.t('by') === 'together') {
          const low = Math.min(ends[0][0], ends[1][0], ends[2][0]);
          const high = Math.max(ends[0][1], ends[1][1], ends[2][1]);
          for (const e of ends) [e[0], e[1]] = [low, high];
        }
        const amount = share(s, 'amount');
        const make = ([low, high]: [number, number]) => table((v) => mix(v, ((v - low) / (high - low)) * 255, amount));
        return [make(ends[0]), make(ends[1]), make(ends[2])];
      });
    },
  },

  whitebalance: {
    label: 'White balance',
    group: 'Adjust',
    words: 'colour cast neutral grey card',
    params: [
      choice('by', 'Neutral', [
        ['auto', 'Found in the picture'],
        ['colour', 'A colour I pick'],
      ]),
      colour('grey', 'Should be grey', '#C9B79C'),
      range('amount', 'Amount', 0, 100, 100, '%'),
    ],
    shows: (s, key) => key !== 'grey' || s.t('by') === 'colour',
    make(data, w, h, s) {
      return tablePass(data, w, h, () => {
        let [r, g, b] = rgb(s, 'grey');
        if (s.t('by') === 'auto') {
          // Bright, pale pixels say most about the colour of the light.
          const counts = [0, 0, 0];
          let total = 0;
          const stride = Math.max(1, Math.floor(data.length / 4 / 400000)) * 4;
          for (let i = 0; i < data.length; i += stride) {
            const high = Math.max(data[i], data[i + 1], data[i + 2]);
            if (data[i + 3] < 128 || high < 24 || high > 250) continue;
            const pale = 1 - (high - Math.min(data[i], data[i + 1], data[i + 2])) / high;
            const weight = pale * pale * pale * high;
            for (let c = 0; c < 3; c++) counts[c] += data[i + c] * weight;
            total += weight;
          }
          if (total > 0) [r, g, b] = counts.map((v) => v / total);
        }
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const amount = share(s, 'amount');
        const gain = (v: number) => mix(1, Math.min(3, Math.max(0.33, l / Math.max(1, v))), amount);
        return [table((v) => v * gain(r)), table((v) => v * gain(g)), table((v) => v * gain(b))];
      });
    },
  },

  overlay: {
    label: 'Colour overlay',
    group: 'Colour',
    words: 'gradient tint fill colorize wash',
    params: [
      choice('fill', 'Fill', [
        ['two', 'Gradient, 2 colours'],
        ['three', 'Gradient, 3 colours'],
        ['one', 'One colour'],
      ]),
      colour('a', 'Colour', '#4B2BFF'),
      colour('b', 'Colour 2', '#FF7A3D'),
      colour('c', 'Colour 3', '#FFE08A'),
      choice('shape', 'Shape', [
        ['line', 'Straight'],
        ['round', 'From the centre'],
      ]),
      range('angle', 'Angle', 0, 360, 90, '°'),
    ],
    mix: { blend: 'HARD_LIGHT', opacity: 55 },
    shows(s, key) {
      const fill = s.t('fill');
      if (key === 'b' || key === 'shape') return fill !== 'one';
      if (key === 'c') return fill === 'three';
      if (key === 'angle') return fill !== 'one' && s.t('shape') === 'line';
      return true;
    },
    make(data, w, h, s) {
      const fill = s.t('fill');
      const a = rgb(s, 'a');
      const steps = ramp(fill === 'one' ? [a, a] : fill === 'two' ? [a, rgb(s, 'b')] : [a, rgb(s, 'b'), rgb(s, 'c')]);
      const turn = radians(s.n('angle'));
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const reach = (Math.abs(cos) * w + Math.abs(sin) * h) / 2;
      const round = s.t('shape') === 'round';
      const corner = Math.sqrt(w * w + h * h) / 2;
      return eachPixel(w, h, (i, x, y) => {
        const dx = x + 0.5 - w / 2;
        const dy = y + 0.5 - h / 2;
        const t = round ? Math.sqrt(dx * dx + dy * dy) / corner : (dx * cos + dy * sin) / reach / 2 + 0.5;
        const k = Math.round(clamp01(t) * 255) * 3;
        data[i] = steps[k];
        data[i + 1] = steps[k + 1];
        data[i + 2] = steps[k + 2];
      });
    },
  },

  tint: {
    label: 'Tint',
    group: 'Colour',
    words: 'green magenta cast',
    params: [range('amount', 'Green to magenta', -100, 100, 45)],
    make(data, w, h, s) {
      const t = share(s, 'amount');
      const side = table((v) => v * (1 + 0.14 * t));
      const green = table((v) => v * (1 - 0.2 * t));
      return tablePass(data, w, h, () => [side, green, side]);
    },
  },

  balance: {
    label: 'Colour balance',
    group: 'Colour',
    words: 'grade shadows midtones highlights teal orange',
    params: [
      choice('at', 'Tones', [
        ['s', 'Shadows'],
        ['m', 'Midtones'],
        ['h', 'Highlights'],
      ]),
      range('sr', 'Cyan to red', -100, 100, -45),
      range('sg', 'Magenta to green', -100, 100, 5),
      range('sb', 'Yellow to blue', -100, 100, 35),
      range('mr', 'Cyan to red', -100, 100, 10),
      range('mg', 'Magenta to green', -100, 100, 0),
      range('mb', 'Yellow to blue', -100, 100, -10),
      range('hr', 'Cyan to red', -100, 100, 40),
      range('hg', 'Magenta to green', -100, 100, 8),
      range('hb', 'Yellow to blue', -100, 100, -40),
    ],
    shows: (s, key) => key === 'at' || key[0] === s.t('at'),
    make(data, w, h, s) {
      const [low, mid, high] = ['s', 'm', 'h'].map((zone) => ['r', 'g', 'b'].map((c) => s.n(zone + c) * 0.55));
      return eachPixel(w, h, (i) => {
        const l = lumaAt(data, i);
        const t = l / 255;
        const dark = (1 - t) * (1 - t);
        const light = t * t;
        const middle = 1 - dark - light;
        const r = data[i] + low[0] * dark + mid[0] * middle + high[0] * light;
        const g = data[i + 1] + low[1] * dark + mid[1] * middle + high[1] * light;
        const b = data[i + 2] + low[2] * dark + mid[2] * middle + high[2] * light;
        // Keep the brightness: only the colour should move.
        const d = (l - (0.2126 * r + 0.7152 * g + 0.0722 * b)) * 0.8;
        data[i] = r + d;
        data[i + 1] = g + d;
        data[i + 2] = b + d;
      });
    },
  },

  selective: {
    label: 'Selective colour',
    group: 'Colour',
    words: 'hsl hue range replace sky leaves skin',
    params: [
      choice('range', 'Colours', [
        ['blue', 'Blues'],
        ['purple', 'Purples'],
        ['magenta', 'Pinks'],
        ['red', 'Reds'],
        ['orange', 'Oranges'],
        ['yellow', 'Yellows'],
        ['green', 'Greens'],
        ['cyan', 'Cyans'],
      ]),
      range('hue', 'Hue', -180, 180, 0, '°'),
      range('saturation', 'Saturation', -100, 100, 60),
      range('light', 'Lightness', -100, 100, -30),
      range('width', 'Reach', 10, 120, 60, '°'),
    ],
    make(data, w, h, s) {
      const middle = HUES[s.t('range')];
      const reach = s.n('width') / 60;
      const turn = s.n('hue') / 60;
      const sat = share(s, 'saturation');
      const light = share(s, 'light');
      const hsl = new Float64Array(3);
      // The hue is judged on a soft copy: compressed photos keep colour in coarse blocks, and those would show.
      const copy = softCopy(w, h, Math.max(1, (7 * Math.max(w, h)) / 1200), 4, loadColour(data));
      const line = new Float32Array(w * 4);
      let row = -1;
      const recolour = eachPixel(w, h, (i, x, y) => {
        if (y !== row) copy.soft.row((row = y), line);
        const own = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
        // Near an edge the soft copy mixes both sides, so a pixel with a clear colour of its own speaks for itself.
        const self = ease(24, 60, own);
        const o = x * 4;
        const full = line[o + 3] > 0 ? 255 / line[o + 3] : 0;
        const r = mix(line[o] * full, data[i], self);
        const g = mix(line[o + 1] * full, data[i + 1], self);
        const b = mix(line[o + 2] * full, data[i + 2], self);
        toHsl(r, g, b, hsl);
        const away = Math.abs(hsl[0] - middle);
        const d = Math.min(away, 6 - away);
        // Greys have no hue worth following, so they fade out of the choice.
        const k = ease(reach, reach * 0.35, d) * ease(0, 38, Math.max(r, g, b) - Math.min(r, g, b));
        if (k <= 0) return;
        if (turn !== 0) toHsl(data[i], data[i + 1], data[i + 2], hsl);
        if (turn !== 0) putHsl(data, i, hsl[0] + turn * k, hsl[1], hsl[2]);
        const l = lumaAt(data, i);
        const rich = 1 + sat * k * (sat > 0 ? 1.3 : 1);
        for (let c = 0; c < 3; c++) {
          const v = l + (data[i + c] - l) * rich;
          data[i + c] = light > 0 ? v + (255 - v) * light * k * 0.7 : v * (1 + light * k * 0.7);
        }
      });
      return stages(copy.pass, recolour);
    },
  },

  mixer: {
    label: 'Channel mixer',
    group: 'Colour',
    words: 'swap channels rgb matrix',
    params: [
      choice('out', 'Result', [
        ['r', 'Red'],
        ['g', 'Green'],
        ['b', 'Blue'],
      ]),
      range('rr', 'From red', -200, 200, 150, '%'),
      range('rg', 'From green', -200, 200, -35, '%'),
      range('rb', 'From blue', -200, 200, -15, '%'),
      range('gr', 'From red', -200, 200, 15, '%'),
      range('gg', 'From green', -200, 200, 85, '%'),
      range('gb', 'From blue', -200, 200, 0, '%'),
      range('br', 'From red', -200, 200, -25, '%'),
      range('bg', 'From green', -200, 200, 60, '%'),
      range('bb', 'From blue', -200, 200, 65, '%'),
    ],
    shows: (s, key) => key === 'out' || key[0] === s.t('out'),
    make(data, w, h, s) {
      const m = ['rr', 'rg', 'rb', 'gr', 'gg', 'gb', 'br', 'bg', 'bb'].map((key) => share(s, key));
      return eachPixel(w, h, (i) => {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        data[i] = m[0] * r + m[1] * g + m[2] * b;
        data[i + 1] = m[3] * r + m[4] * g + m[5] * b;
        data[i + 2] = m[6] * r + m[7] * g + m[8] * b;
      });
    },
  },

  fade: {
    label: 'Fade',
    group: 'Colour',
    words: 'matte washed lifted blacks pastel',
    params: [range('amount', 'Amount', 0, 100, 50, '%'), colour('ink', 'Blacks become', '#2E3350'), range('mute', 'Mute colours', 0, 100, 30, '%')],
    make(data, w, h, s) {
      const amount = share(s, 'amount');
      const ink = rgb(s, 'ink');
      const keep = 1 - share(s, 'mute');
      const tops = [255, 251, 244];
      return eachPixel(w, h, (i) => {
        const l = lumaAt(data, i);
        for (let c = 0; c < 3; c++) {
          const v = l + (data[i + c] - l) * keep;
          const low = ink[c] * amount * 1.3;
          const high = 255 - (255 - tops[c] + 16) * amount;
          data[i + c] = low + (v / 255) * (high - low);
        }
      });
    },
  },

  splittone: {
    label: 'Split tone',
    group: 'Colour',
    words: 'grade shadows highlights toning',
    params: [colour('dark', 'Shadows', '#5A2D9C'), colour('light', 'Highlights', '#FFC76B'), range('amount', 'Amount', 0, 100, 55, '%'), range('balance', 'Balance', -100, 100, 0)],
    make(data, w, h, s) {
      const amount = share(s, 'amount');
      const middle = 0.5 - share(s, 'balance') * 0.4;
      // Only the direction of each colour is used, not its brightness.
      const lean = (key: string) => {
        const [r, g, b] = rgb(s, key);
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const size = Math.max(1, Math.abs(r - l), Math.abs(g - l), Math.abs(b - l));
        return [r, g, b].map((v) => ((v - l) / size) * 95);
      };
      const dark = lean('dark');
      const light = lean('light');
      return eachPixel(w, h, (i) => {
        const l = lumaAt(data, i) / 255;
        const up = ease(middle - 0.4, middle + 0.4, l);
        const room = Math.min(1, 5 * l * (1 - l) + 0.15) * amount;
        for (let c = 0; c < 3; c++) data[i + c] += (dark[c] * (1 - up) + light[c] * up) * room;
      });
    },
  },
});

