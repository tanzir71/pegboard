// Blur and focus.
import { EMPTY_PASS, oncePass, rowsPass, stages, type Pass } from '../pass';
import { motionPass, moveAround, roundsFor, smearGrid } from './smear';
import { gaussPass, gridReader, loadColour, softCopy, varyBlur } from './soft';
import { centre, choice, effects, range, type Settings } from './spec';
import { clamp01, eachPixel, ease, lumaAt, mix, radians, share } from './tools';

/**
 * Smear around a point on a copy small enough to be quick, then lay it back where the path is long enough to hide that.
 * `turn` and `grow` are how far the picture moves along the whole path.
 */
function pathBlur(data: Uint8ClampedArray, w: number, h: number, s: Settings, turn: number, grow: number): Pass {
  const cx = share(s, 'cx') * w;
  const cy = share(s, 'cy') * h;
  const far = (x: number, y: number) => Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
  const pull = Math.max(turn, grow);
  const longest = Math.max(far(0, 0), far(w, 0), far(0, h), far(w, h)) * pull;
  if (longest < 1) return EMPTY_PASS;
  const step = Math.max(1, Math.round(Math.max(w, h) / 1500));
  const copy = softCopy(w, h, 0, 4, loadColour(data), step);
  const rounds = roundsFor(longest / step);
  const samples = Math.pow(2, rounds);
  const line = new Float32Array(w * 4);
  return stages(
    copy.pass,
    smearGrid(copy.grid, copy.cols, copy.rows, 4, rounds, -samples / 2, (t) => moveAround(cx / step, cy / step, (turn * t) / samples, Math.pow(1 + grow, t / samples))),
    rowsPass(h, (y) => {
      copy.soft.row(y, line);
      for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
        const t = clamp01((far(x + 0.5, y + 0.5) * pull - 0.7) / (1.5 * step));
        if (t <= 0) continue;
        const f = data[i + 3] / 255;
        const alpha = mix(data[i + 3], line[x * 4 + 3], t);
        if (alpha > 0) for (let c = 0; c < 3; c++) data[i + c] = (mix(data[i + c] * f, line[x * 4 + c], t) * 255) / alpha;
        data[i + 3] = alpha;
      }
    }),
  );
}

/** Sharp at 0, fully blurred at 1, on either side of a line or around a circle. */
function focusMap(s: Settings, w: number, h: number): (x: number, y: number) => number {
  const cx = share(s, 'cx') * w;
  const cy = share(s, 'cy') * h;
  const turn = radians(s.n('angle'));
  const sin = Math.sin(turn);
  const cos = Math.cos(turn);
  const unit = Math.min(w, h);
  const clear = (share(s, 'size') * unit) / 2;
  const fade = Math.max(1, share(s, 'fade') * unit);
  if (s.t('shape') === 'round') return (x, y) => ease(clear, clear + fade, Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)));
  return (x, y) => ease(clear, clear + fade, Math.abs((y - cy) * cos - (x - cx) * sin));
}

/** Out-of-focus light: each point becomes a disc or a hexagon, and bright points outweigh what is around them. */
function lensPass(data: Uint8ClampedArray, w: number, h: number, radius: number, hexagon: boolean, boost: number): Pass {
  if (radius < 0.6) return EMPTY_PASS;
  const step = Math.max(1, Math.ceil(radius / 9));
  const r = radius / step;
  const channels = 5;
  // Squared values stand in for light, which is what a lens adds up.
  const copy = softCopy(
    w,
    h,
    0,
    channels,
    (i, sum, to) => {
      const l = lumaAt(data, i) / 255;
      const alpha = data[i + 3] / 255;
      const l2 = l * l;
      const weight = alpha * (1 + boost * 24 * l2 * l2 * l2 * l2);
      const k = weight / 65025;
      sum[to] += data[i] * data[i] * k;
      sum[to + 1] += data[i + 1] * data[i + 1] * k;
      sum[to + 2] += data[i + 2] * data[i + 2] * k;
      sum[to + 3] += weight;
      sum[to + 4] += alpha;
    },
    step,
  );
  const { cols, rows } = copy;
  const reach = Math.ceil(r);
  const half: number[] = [];
  for (let dy = -reach; dy <= reach; dy++) half.push(hexagon ? (Math.abs(dy) > r * 0.9 ? -1 : r - Math.abs(dy) / Math.sqrt(3)) : Math.sqrt(Math.max(-1, r * r - dy * dy)) || -1);
  const area = half.reduce((sum, v) => sum + (v >= 0 ? 2 * v + 1 : 0), 0);
  const pad = reach + 2;
  const span = (cols + pad * 2 + 1) * channels;
  // Totals from the left edge for each row in reach, so any run of cells costs two reads.
  const totals = half.map(() => new Float64Array(span));
  const loaded = half.map(() => -1);
  let out: Float32Array | null = null;
  const result = () => out || (out = new Float32Array(cols * rows * 4));
  const totalsOf = (y: number) => {
    const slot = y % totals.length;
    const t = totals[slot];
    if (loaded[slot] === y) return t;
    loaded[slot] = y;
    const g = copy.grid();
    for (let i = 0; i < cols + pad * 2; i++) {
      const x = Math.min(cols - 1, Math.max(0, i - pad));
      const from = (y * cols + x) * channels;
      for (let c = 0; c < channels; c++) t[(i + 1) * channels + c] = t[i * channels + c] + g[from + c];
    }
    return t;
  };
  const reader = gridReader(result, cols, rows, 4, step, w);
  const line = new Float32Array(w * 4);
  const blend = clamp01((radius - 0.6) / 1.2);
  return stages(
    copy.pass,
    rowsPass(rows, (y) => {
      const sums = new Float64Array(cols * channels);
      half.forEach((size, k) => {
        if (size < 0) return;
        const t = totalsOf(Math.min(rows - 1, Math.max(0, y + k - reach)));
        const whole = Math.floor(size);
        const part = size - whole;
        const keep = 1 - part;
        const a = (pad - whole) * channels;
        const b = (pad + whole + 1) * channels;
        for (let i = 0; i < cols * channels; i++) sums[i] += keep * (t[i + b] - t[i + a]) + part * (t[i + b + channels] - t[i + a - channels]);
      });
      const o = result();
      for (let x = 0; x < cols; x++) {
        const at = x * channels;
        const to = (y * cols + x) * 4;
        const weight = sums[at + 3];
        const alpha = Math.min(1, sums[at + 4] / area);
        for (let c = 0; c < 3; c++) o[to + c] = weight > 0 ? Math.sqrt(sums[at + c] / weight) * 255 * alpha : 0;
        o[to + 3] = alpha * 255;
      }
    }),
    rowsPass(h, (y) => {
      reader.row(y, line);
      for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
        const f = data[i + 3] / 255;
        const alpha = mix(data[i + 3], line[x * 4 + 3], blend);
        if (alpha > 0) for (let c = 0; c < 3; c++) data[i + c] = (mix(data[i + c] * f, line[x * 4 + c], blend) * 255) / alpha;
        data[i + 3] = alpha;
      }
    }),
  );
}

/**
 * Smooths flat areas and keeps edges, by averaging only with neighbours of a similar brightness. Uses a coarse grid with
 * brightness as its third side (S. Paris and F. Durand, 2006), so a wide radius costs less, not more.
 */
export function surfacePass(data: Uint8ClampedArray, w: number, h: number, radius: number, reach: number, amount = 1): Pass {
  const cell = Math.max(Math.max(w, h) / 700, 3, radius);
  const tone = Math.max(8, reach);
  const cols = Math.ceil(w / cell) + 3;
  const rows = Math.ceil(h / cell) + 3;
  const deep = Math.ceil(255 / tone) + 3;
  const size = cols * rows * deep * 4;
  let grid = new Float32Array(0);
  let spare = new Float32Array(0);
  const blur = (stride: number) =>
    rowsPass(rows, (row) => {
      const from = row * cols * deep * 4;
      const end = from + cols * deep * 4;
      for (let i = from; i < end; i++) {
        const before = i - stride;
        const after = i + stride;
        spare[i] = grid[i] * 0.5 + (before >= 0 ? grid[before] * 0.25 : 0) + (after < size ? grid[after] * 0.25 : 0);
      }
      if (row === rows - 1) [grid, spare] = [spare, grid];
    });
  return stages(
    oncePass(() => {
      grid = new Float32Array(size);
      spare = new Float32Array(size);
    }),
    eachPixel(w, h, (i, x, y) => {
      const alpha = data[i + 3];
      if (alpha === 0) return;
      const gx = Math.round(x / cell) + 1;
      const gy = Math.round(y / cell) + 1;
      const gz = Math.round(lumaAt(data, i) / tone) + 1;
      const at = ((gy * cols + gx) * deep + gz) * 4;
      const k = alpha / 255;
      grid[at] += data[i] * k;
      grid[at + 1] += data[i + 1] * k;
      grid[at + 2] += data[i + 2] * k;
      grid[at + 3] += k;
    }),
    blur(4),
    blur(deep * 4),
    blur(cols * deep * 4),
    eachPixel(w, h, (i, x, y) => {
      const u = x / cell + 1;
      const v = y / cell + 1;
      const z = lumaAt(data, i) / tone + 1;
      const x0 = Math.floor(u);
      const y0 = Math.floor(v);
      const z0 = Math.floor(z);
      const fx = u - x0;
      const fy = v - y0;
      const fz = z - z0;
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let k = 0; k < 8; k++) {
        const weight = (k & 1 ? fx : 1 - fx) * (k & 2 ? fy : 1 - fy) * (k & 4 ? fz : 1 - fz);
        if (weight === 0) continue;
        const at = (((y0 + ((k >> 1) & 1)) * cols + x0 + (k & 1)) * deep + z0 + (k >> 2)) * 4;
        r += grid[at] * weight;
        g += grid[at + 1] * weight;
        b += grid[at + 2] * weight;
        n += grid[at + 3] * weight;
      }
      if (n <= 0) return;
      data[i] += (r / n - data[i]) * amount;
      data[i + 1] += (g / n - data[i + 1]) * amount;
      data[i + 2] += (b / n - data[i + 2]) * amount;
    }),
    oncePass(() => (grid = spare = new Float32Array(0))),
  );
}

export const BLUR = effects({
  gaussian: {
    label: 'Gaussian blur',
    group: 'Blur',
    words: 'soft smooth',
    params: [range('radius', 'Radius', 0, 200, 14, ' px')],
    make: (data, w, h, s) => (s.px('radius') < 0.3 ? EMPTY_PASS : gaussPass(data, w, h, s.px('radius') / 2)),
  },

  motion: {
    label: 'Motion blur',
    group: 'Blur',
    words: 'speed movement directional pan',
    params: [range('distance', 'Distance', 0, 300, 48, ' px'), range('angle', 'Angle', -90, 90, 0, '°')],
    make: (data, w, h, s) => motionPass(data, w, h, s.px('distance'), radians(s.n('angle'))),
  },

  zoom: {
    label: 'Zoom blur',
    group: 'Blur',
    words: 'radial speed rush explosion',
    params: [range('amount', 'Amount', 0, 100, 22, '%'), ...centre()],
    make: (data, w, h, s) => pathBlur(data, w, h, s, 0, share(s, 'amount') * 0.8),
  },

  spin: {
    label: 'Spin blur',
    group: 'Blur',
    words: 'radial rotate circular wheel',
    params: [range('degrees', 'Turn', 0, 90, 12, '°'), ...centre()],
    make: (data, w, h, s) => pathBlur(data, w, h, s, radians(s.n('degrees')), 0),
  },

  tiltshift: {
    label: 'Tilt-shift',
    group: 'Blur',
    words: 'miniature focus depth of field selective',
    params: [
      range('radius', 'Blur', 0, 120, 26, ' px'),
      choice('shape', 'Sharp area', [
        ['band', 'Band'],
        ['round', 'Circle'],
      ]),
      range('cy', 'Down', 0, 100, 60, '%'),
      range('cx', 'Across', 0, 100, 40, '%'),
      range('size', 'Size', 0, 100, 18, '%'),
      range('fade', 'Fade', 1, 100, 34, '%'),
      range('angle', 'Angle', -90, 90, 0, '°'),
    ],
    shows: (s, key) => key !== (s.t('shape') === 'round' ? 'angle' : 'cx') || (key === 'cx' && s.n('angle') !== 0),
    make: (data, w, h, s) => (s.px('radius') < 0.5 ? EMPTY_PASS : varyBlur(data, w, h, s.px('radius') / 2, focusMap(s, w, h))),
  },

  lens: {
    label: 'Lens blur',
    group: 'Blur',
    words: 'bokeh out of focus depth disc highlights',
    params: [
      range('radius', 'Radius', 0, 120, 14, ' px'),
      choice('shape', 'Opening', [
        ['disc', 'Round'],
        ['hexagon', 'Six blades'],
      ]),
      range('boost', 'Bright points', 0, 100, 60, '%'),
    ],
    make: (data, w, h, s) => lensPass(data, w, h, s.px('radius'), s.t('shape') === 'hexagon', share(s, 'boost')),
  },

  progressive: {
    label: 'Progressive blur',
    group: 'Blur',
    words: 'gradient fade direction header',
    params: [
      range('radius', 'Radius', 0, 200, 48, ' px'),
      choice('to', 'Towards', [
        ['down', 'Bottom'],
        ['up', 'Top'],
        ['right', 'Right'],
        ['left', 'Left'],
      ]),
      range('start', 'Starts at', 0, 100, 35, '%'),
      range('end', 'Full at', 0, 100, 100, '%'),
    ],
    make(data, w, h, s) {
      const to = s.t('to');
      const a = share(s, 'start');
      const b = Math.max(a + 0.01, share(s, 'end'));
      const at = (x: number, y: number) => (to === 'down' ? y / h : to === 'up' ? 1 - y / h : to === 'right' ? x / w : 1 - x / w);
      return s.px('radius') < 0.5
        ? EMPTY_PASS
        : varyBlur(data, w, h, s.px('radius') / 2, (x, y) => {
            const t = clamp01((at(x, y) - a) / (b - a));
            return t * t * (1.6 - 0.6 * t);
          });
    },
  },

  surface: {
    label: 'Surface blur',
    group: 'Blur',
    words: 'edge keeping bilateral skin smooth denoise',
    params: [range('radius', 'Radius', 1, 100, 14, ' px'), range('reach', 'Tones', 4, 100, 34), range('amount', 'Amount', 0, 100, 100, '%')],
    make: (data, w, h, s) => surfacePass(data, w, h, s.px('radius'), s.n('reach'), share(s, 'amount')),
  },
});

