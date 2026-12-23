// Distort: effects that take pixels from somewhere else in the picture.
import { rowsPass, stages, type Pass } from '../pass';
import { cellFinder, type Cell } from './cells';
import { layeredNoise, noiseTable, smoothNoise, speck } from './grain';
import { warpPass } from './sample';
import { gaussPass } from './soft';
import { centre, choice, effects, range, seed, type Settings } from './spec';
import { ease, radians, share, TAU } from './tools';
import { createRandom } from '../random';

const middle = (s: Settings, w: number, h: number): [number, number] => [share(s, 'cx') * w, share(s, 'cy') * h];
/** A radius in percent of half the longer side. */
const reachOf = (s: Settings, w: number, h: number) => Math.max(1, (share(s, 'radius') * Math.max(w, h)) / 2);

/** Fades the left end of the picture into the right one, so that it can be bent into a ring. Returns the width that repeats. */
function joinEnds(data: Uint8ClampedArray, w: number, h: number): { width: number; pass: Pass } {
  const m = Math.floor(w * 0.14);
  const width = w - m;
  return {
    width,
    pass: rowsPass(h, (y) => {
      for (let x = 0, i = y * w * 4; x < m; x++, i += 4) for (let c = 0; c < 4; c++) data[i + c] += (data[i + width * 4 + c] - data[i + c]) * (1 - ease(0, m, x));
    }),
  };
}

export const DISTORT = effects({
  ripple: {
    label: 'Ripple',
    group: 'Distort',
    words: 'water drop rings concentric',
    params: [range('amount', 'Height', 0, 60, 9, ' px'), range('length', 'Between rings', 8, 300, 64, ' px'), range('shine', 'Shine', 0, 100, 35, '%'), ...centre()],
    make(data, w, h, s) {
      const [cx, cy] = middle(s, w, h);
      const amount = s.px('amount');
      const length = Math.max(2, s.px('length'));
      const shine = share(s, 'shine') * 60 * Math.min(1, s.n('amount') / 6);
      return warpPass(data, w, h, (x, y, at) => {
        const dx = x - cx;
        const dy = y - cy;
        const r = Math.sqrt(dx * dx + dy * dy) || 1;
        const phase = (r / length) * TAU;
        const push = (Math.sin(phase) * amount) / r;
        at[0] = x + dx * push;
        at[1] = y + dy * push;
        at[2] = Math.cos(phase) * shine * (0.6 - 0.4 * (dx + dy) / r);
      });
    },
  },

  wave: {
    label: 'Wave',
    group: 'Distort',
    words: 'sine wobble flag zigzag',
    params: [
      range('amount', 'Height', 0, 200, 22, ' px'),
      range('length', 'Length', 8, 1000, 190, ' px'),
      choice('shape', 'Shape', [
        ['sine', 'Smooth'],
        ['triangle', 'Zigzag'],
        ['square', 'Steps'],
      ]),
      range('angle', 'Angle', 0, 180, 90, '°'),
      range('phase', 'Shift', 0, 100, 0, '%'),
    ],
    make(data, w, h, s) {
      const amount = s.px('amount');
      const length = Math.max(2, s.px('length'));
      const turn = radians(s.n('angle'));
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const shape = s.t('shape');
      const start = share(s, 'phase');
      return warpPass(data, w, h, (x, y, at) => {
        const t = (x * cos + y * sin) / length + start;
        const f = t - Math.floor(t);
        const push = amount * (shape === 'sine' ? Math.sin(t * TAU) : shape === 'triangle' ? 1 - 4 * Math.abs(f - 0.5) : f < 0.5 ? 1 : -1);
        at[0] = x - sin * push;
        at[1] = y + cos * push;
      });
    },
  },

  twirl: {
    label: 'Twirl',
    group: 'Distort',
    words: 'swirl vortex spiral whirl',
    params: [range('angle', 'Turn', -720, 720, 160, '°'), range('radius', 'Radius', 5, 150, 80, '%'), ...centre()],
    make(data, w, h, s) {
      const [cx, cy] = middle(s, w, h);
      const reach = reachOf(s, w, h);
      const turn = radians(s.n('angle'));
      return warpPass(data, w, h, (x, y, at) => {
        const dx = x - cx;
        const dy = y - cy;
        const t = Math.sqrt(dx * dx + dy * dy) / reach;
        if (t >= 1) {
          at[0] = x;
          at[1] = y;
          return;
        }
        const a = -turn * (1 - t) * (1 - t);
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        at[0] = cx + dx * cos - dy * sin;
        at[1] = cy + dx * sin + dy * cos;
      });
    },
  },

  bulge: {
    label: 'Bulge and pinch',
    group: 'Distort',
    words: 'magnify punch squeeze sphere warp',
    params: [range('amount', 'Pinch to bulge', -100, 100, 80), range('radius', 'Radius', 5, 150, 90, '%'), ...centre()],
    make(data, w, h, s) {
      const [cx, cy] = middle(s, w, h);
      const reach = reachOf(s, w, h);
      const amount = share(s, 'amount');
      return warpPass(data, w, h, (x, y, at) => {
        const dx = x - cx;
        const dy = y - cy;
        const t = Math.sqrt(dx * dx + dy * dy) / reach;
        // How much closer to the middle to look: most at the middle, not at all at the rim.
        const dome = t < 1 ? (1 - t * t) * (1 - t * t) : 0;
        const k = amount > 0 ? 1 - 0.78 * amount * dome : 1 / (1 + 0.7 * amount * dome);
        at[0] = cx + dx * k;
        at[1] = cy + dy * k;
      });
    },
  },

  fisheye: {
    label: 'Fisheye',
    group: 'Distort',
    words: 'lens correction barrel pincushion wide angle',
    params: [range('amount', 'Straighten to bend', -100, 100, 60), range('zoom', 'Zoom', 50, 200, 100, '%')],
    make(data, w, h, s) {
      const amount = share(s, 'amount');
      const k = amount > 0 ? amount * 2.2 : amount * 0.32;
      const half = Math.sqrt(w * w + h * h) / 2;
      const inner = Math.min(w, h) / 2 / half;
      // Fits the bent picture to the frame, so no empty corners show.
      const fit = (amount > 0 ? 1 / (1 + k) : 1 / (1 + k * inner * inner)) / share(s, 'zoom');
      return warpPass(data, w, h, (x, y, at) => {
        const dx = (x - w / 2) / half;
        const dy = (y - h / 2) / half;
        const f = (1 + k * (dx * dx + dy * dy)) * fit * half;
        at[0] = w / 2 + dx * f;
        at[1] = h / 2 + dy * f;
      }, 'mirror', amount > 0.3);
    },
  },

  fluted: {
    label: 'Fluted glass',
    group: 'Distort',
    words: 'reeded ribbed stripes refraction bathroom',
    params: [
      range('size', 'Rib', 6, 240, 42, ' px'),
      range('amount', 'Bend', 0, 100, 55, '%'),
      range('shine', 'Shine', 0, 100, 35, '%'),
      range('angle', 'Angle', -90, 90, 0, '°'),
      choice('shape', 'Ribs', [
        ['round', 'Round'],
        ['prism', 'Sharp'],
      ]),
    ],
    make(data, w, h, s) {
      const size = Math.max(2, s.px('size'));
      const amount = share(s, 'amount') * 2.4;
      const shine = share(s, 'shine') * 70;
      const turn = radians(s.n('angle'));
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const round = s.t('shape') === 'round';
      return stages(
        amount > 0 ? gaussPass(data, w, h, Math.max(0.2, size * 0.035 * Math.min(1, amount))) : { units: 0, step: () => undefined },
        warpPass(data, w, h, (x, y, at) => {
          const across = (x * cos + y * sin) / size;
          const u = (across - Math.floor(across) - 0.5) * 2;
          const push = (u * size * amount * (round ? 0.35 + 0.65 * u * u : 0.75)) / 2;
          at[0] = x + cos * push;
          at[1] = y + sin * push;
          at[2] = shine * (round ? Math.pow(Math.max(0, 1 - Math.abs(u + 0.62) * 3.2), 2) - 0.75 * Math.pow(Math.abs(u), 7) : -u * 0.35);
        }, 'mirror', true),
      );
    },
  },

  frosted: {
    label: 'Frosted glass',
    group: 'Distort',
    words: 'ice scatter diffuse privacy grain',
    params: [range('amount', 'Scatter', 0, 80, 16, ' px'), range('size', 'Grain', 1, 24, 2, ' px'), range('soft', 'Softness', 0, 100, 45, '%'), seed()],
    make(data, w, h, s) {
      const amount = s.px('amount');
      const size = Math.max(1, s.px('size'));
      const a = noiseTable(s.n('seed'));
      const b = noiseTable(s.n('seed') + 57);
      const sigma = amount * share(s, 'soft') * 0.6;
      return stages(
        sigma > 0.25 ? gaussPass(data, w, h, sigma) : { units: 0, step: () => undefined },
        warpPass(data, w, h, (x, y, at) => {
          const u = x / size;
          const v = y / size;
          at[0] = x + (smoothNoise(a, u, v) - 0.5) * 2 * amount;
          at[1] = y + (smoothNoise(b, u, v) - 0.5) * 2 * amount;
        }),
      );
    },
  },

  glassblocks: {
    label: 'Glass blocks',
    group: 'Distort',
    words: 'cubes bricks lens squares refraction',
    params: [range('size', 'Block', 12, 400, 84, ' px'), range('amount', 'Bend', 0, 100, 60, '%'), range('shine', 'Shine', 0, 100, 55, '%')],
    make(data, w, h, s) {
      const size = Math.max(4, s.px('size'));
      const amount = share(s, 'amount');
      const shine = share(s, 'shine') * 110;
      const px = 2 / size;
      return warpPass(data, w, h, (x, y, at) => {
        const cx = (Math.floor(x / size) + 0.5) * size;
        const cy = (Math.floor(y / size) + 0.5) * size;
        const u = ((x - cx) / size) * 2;
        const v = ((y - cy) / size) * 2;
        const far = Math.max(Math.abs(u), Math.abs(v));
        // A flat middle that shrinks the view, and a slanted rim that flips it.
        const rim = ease(0.74, 0.8, far);
        const k = 1 + amount * (0.9 - 2.6 * rim);
        at[0] = cx + (x - cx) * k;
        at[1] = cy + (y - cy) * k;
        const facing = Math.abs(u) > Math.abs(v) ? -Math.sign(u) : -Math.sign(v);
        at[2] = shine * (rim * facing * 0.42 - 0.7 * ease(1 - 1.4 * px, 1, far));
      }, 'mirror', true);
    },
  },

  shatter: {
    label: 'Shattered glass',
    group: 'Distort',
    words: 'broken shards cracks pieces',
    params: [range('size', 'Shard', 20, 500, 150, ' px'), range('amount', 'Shift', 0, 100, 40, '%'), range('shine', 'Cracks', 0, 100, 60, '%'), seed(3)],
    make(data, w, h, s) {
      const size = Math.max(4, s.px('size'));
      const find = cellFinder(s.n('seed'), 1);
      const turn = noiseTable(s.n('seed') + 9);
      const amount = share(s, 'amount');
      const shine = share(s, 'shine');
      const cell: Cell = { cx: 0, cy: 0, x: 0, y: 0, edge: 0 };
      const line = Math.max(0.7, s.scale * 1.6) / size;
      return warpPass(data, w, h, (x, y, at) => {
        find(x / size, y / size, cell);
        const pick = speck(turn, cell.cx, cell.cy);
        const other = speck(turn, cell.cx + 91, cell.cy + 37);
        const a = (pick - 0.5) * amount * 0.7;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        const dx = x - cell.x * size;
        const dy = y - cell.y * size;
        at[0] = cell.x * size + dx * cos - dy * sin + (other - 0.5) * size * amount;
        at[1] = cell.y * size + dx * sin + dy * cos + (pick - 0.5) * size * amount;
        const crack = ease(line * 1.6, line * 0.4, cell.edge);
        const bevel = ease(0.06, 0, cell.edge);
        at[2] = shine * ((other - 0.5) * 46 + bevel * 34 + crack * 130);
      });
    },
  },

  kaleidoscope: {
    label: 'Kaleidoscope',
    group: 'Distort',
    words: 'symmetry mandala pattern segments mirror',
    params: [range('count', 'Mirrors', 2, 24, 6), range('angle', 'Turn', 0, 360, 20, '°'), range('zoom', 'Zoom', 30, 300, 110, '%'), range('cx', 'From across', 0, 100, 32, '%'), range('cy', 'From down', 0, 100, 45, '%')],
    make(data, w, h, s) {
      const [cx, cy] = middle(s, w, h);
      const wedge = TAU / (s.n('count') * 2);
      const turn = radians(s.n('angle'));
      const zoom = 1 / share(s, 'zoom');
      return warpPass(data, w, h, (x, y, at) => {
        const dx = x - w / 2;
        const dy = y - h / 2;
        const r = Math.sqrt(dx * dx + dy * dy) * zoom;
        let a = Math.atan2(dy, dx) / (wedge * 2);
        a = Math.abs(a - Math.round(a)) * 2 * wedge + turn;
        at[0] = cx + Math.cos(a) * r;
        at[1] = cy + Math.sin(a) * r;
      }, 'mirror', zoom > 1.3);
    },
  },

  mirror: {
    label: 'Mirror',
    group: 'Distort',
    words: 'reflect symmetry flip half',
    params: [
      choice('keep', 'Keep', [
        ['left', 'Left half'],
        ['right', 'Right half'],
        ['top', 'Top half'],
        ['bottom', 'Bottom half'],
        ['corner', 'Top left quarter'],
      ]),
      range('line', 'Mirror at', 10, 90, 50, '%'),
    ],
    make(data, w, h, s) {
      const keep = s.t('keep');
      const line = share(s, 'line');
      return warpPass(data, w, h, (x, y, at) => {
        const mx = line * w;
        const my = line * h;
        at[0] = keep === 'left' || keep === 'corner' ? mx - Math.abs(x - mx) : keep === 'right' ? mx + Math.abs(x - mx) : x;
        at[1] = keep === 'top' || keep === 'corner' ? my - Math.abs(y - my) : keep === 'bottom' ? my + Math.abs(y - my) : y;
      });
    },
  },

  polar: {
    label: 'Polar',
    group: 'Distort',
    words: 'little planet tunnel circle ring coordinates',
    params: [
      choice('way', 'Shape', [
        ['planet', 'Little planet'],
        ['tunnel', 'Tunnel'],
        ['strip', 'Circle to strip'],
      ]),
      range('zoom', 'Zoom', 30, 300, 100, '%'),
      range('angle', 'Turn', 0, 360, 0, '°'),
    ],
    make(data, w, h, s) {
      const way = s.t('way');
      const zoom = share(s, 'zoom');
      const turn = s.n('angle') / 360;
      if (way === 'strip') {
        const reach = Math.min(w, h) / 2 / zoom;
        return warpPass(data, w, h, (x, y, at) => {
          const a = (x / w + turn) * TAU - Math.PI / 2;
          const r = (1 - y / h) * reach;
          at[0] = w / 2 + Math.cos(a) * r;
          at[1] = h / 2 + Math.sin(a) * r;
        }, 'mirror', true);
      }
      const ends = joinEnds(data, w, h);
      const reach = (Math.sqrt(w * w + h * h) / 2) * zoom;
      return stages(
        ends.pass,
        warpPass(data, w, h, (x, y, at) => {
          const dx = x - w / 2;
          const dy = y - h / 2;
          let a = Math.atan2(dx, -dy) / TAU + 0.5 + turn;
          a -= Math.floor(a);
          // The square root gives the ground more room than a straight mapping, which would squeeze it into a dot.
          const t = Math.min(1, Math.sqrt(dx * dx + dy * dy) / reach);
          at[0] = 0.5 + a * ends.width;
          at[1] = way === 'planet' ? (1 - Math.pow(t, 0.8)) * h : Math.pow(t, 0.8) * h;
        }, 'mirror', true),
      );
    },
  },

  liquid: {
    label: 'Liquid',
    group: 'Distort',
    words: 'displacement noise melt marble warp turbulence',
    params: [range('amount', 'Push', 0, 400, 90, ' px'), range('size', 'Size', 20, 1000, 260, ' px'), range('detail', 'Detail', 1, 5, 2), seed(2)],
    make(data, w, h, s) {
      const amount = s.px('amount') * 2;
      const size = Math.max(4, s.px('size'));
      const detail = s.n('detail');
      const a = noiseTable(s.n('seed'));
      const b = noiseTable(s.n('seed') + 61);
      return warpPass(data, w, h, (x, y, at) => {
        const u = x / size;
        const v = y / size;
        at[0] = x + (layeredNoise(a, u, v, detail) - 0.5) * amount;
        at[1] = y + (layeredNoise(b, u, v, detail) - 0.5) * amount;
      });
    },
  },

  slitscan: {
    label: 'Slit scan',
    group: 'Distort',
    words: 'strips slices shift cut paper',
    params: [
      range('size', 'Strip', 2, 300, 48, ' px'),
      range('amount', 'Shift', 0, 600, 260, ' px'),
      choice('shape', 'Order', [
        ['arch', 'Arch'],
        ['ramp', 'Stairs'],
        ['swing', 'Back and forth'],
        ['random', 'Random'],
      ]),
      choice('way', 'Strips', [
        ['down', 'Upright'],
        ['across', 'Lying'],
      ]),
      seed(),
    ],
    shows: (s, key) => key !== 'seed' || s.t('shape') === 'random',
    make(data, w, h, s) {
      const down = s.t('way') === 'down';
      const long = down ? w : h;
      const size = Math.max(1, s.px('size'));
      const count = Math.max(1, Math.ceil(long / size));
      const amount = s.px('amount');
      const shape = s.t('shape');
      const next = createRandom(s.n('seed') + 5);
      const push = Array.from({ length: count + 1 }, (_v, k) => {
        const t = (k + 0.5) / count;
        return amount * (shape === 'arch' ? Math.sin(t * Math.PI) - 0.5 : shape === 'ramp' ? t - 0.5 : shape === 'swing' ? (k % 2 ? 0.25 : -0.25) : next() - 0.5);
      });
      return warpPass(data, w, h, (x, y, at) => {
        const by = push[Math.floor((down ? x : y) / size)];
        at[0] = down ? x : x + by;
        at[1] = down ? y + by : y;
      });
    },
  },

  stretch: {
    label: 'Edge stretch',
    group: 'Distort',
    words: 'pixel stretch streak drag smear',
    params: [
      choice('to', 'Towards', [
        ['right', 'Right'],
        ['left', 'Left'],
        ['down', 'Bottom'],
        ['up', 'Top'],
      ]),
      range('start', 'Starts at', 0, 100, 52, '%'),
      range('amount', 'Stretch', 0, 100, 100, '%'),
      range('bend', 'Bend', -100, 100, 0),
    ],
    make(data, w, h, s) {
      const to = s.t('to');
      const flat = to === 'right' || to === 'left';
      const back = to === 'left' || to === 'up';
      const long = flat ? w : h;
      const start = share(s, 'start') * long;
      const keep = 1 - share(s, 'amount');
      const bend = share(s, 'bend');
      return warpPass(data, w, h, (x, y, at) => {
        const p = flat ? x : y;
        const past = back ? start - p : p - start;
        if (past <= 0) {
          at[0] = x;
          at[1] = y;
          return;
        }
        const along = start + (back ? -past : past) * keep;
        const side = (bend * past * past) / long;
        at[0] = flat ? along : x + side;
        at[1] = flat ? y + side : along;
      });
    },
  },
});

