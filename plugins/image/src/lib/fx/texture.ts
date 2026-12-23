// Texture: the surface a picture is printed on, and what time does to it.
import { createRandom } from '../random';
import { oncePass, rowsPass, stages } from '../pass';
import { dab } from './draw';
import { layeredNoise, noiseTable, slowField, smoothNoise, speck } from './grain';
import { choice, colour, effects, range, seed } from './spec';
import { clamp01, eachPixel, ease, mix, rgb, share, TAU } from './tools';

export const TEXTURE = effects({
  paper: {
    label: 'Paper',
    group: 'Texture',
    words: 'watercolour cotton fibre sheet rough',
    params: [range('amount', 'Roughness', 0, 100, 60, '%'), range('size', 'Scale', 20, 400, 100, '%'), colour('tint', 'Sheet', '#F6EEDC'), range('soak', 'Ink fade', 0, 100, 35, '%'), seed()],
    make(data, w, h, s) {
      const amount = share(s, 'amount');
      const zoom = 1 / share(s, 'size') / s.scale;
      const tint = rgb(s, 'tint').map((v) => v / 255);
      const soak = share(s, 'soak');
      const a = noiseTable(s.n('seed') + 13);
      const b = noiseTable(s.n('seed') + 14);
      // Cotton pulp: small lumps with a few long fibres lying across them in two directions.
      const height = (x: number, y: number) => {
        const lumps = layeredNoise(a, x / 5.5, y / 5.5, 3);
        const one = Math.abs(smoothNoise(b, (x + y * 0.6) / 34, (y - x * 0.6) / 5) - 0.5);
        const two = Math.abs(smoothNoise(b, (x - y * 0.8) / 30 + 70, (y + x * 0.8) / 5) - 0.5);
        return lumps * 0.8 + 0.2 * (ease(0.07, 0, one) + ease(0.05, 0, two));
      };
      // The sheet is lit from the side. In a small copy the slope is taken over a wider step, so it stays as visible.
      const reach = Math.max(1.4, zoom * 0.9) / zoom;
      const whole = Math.floor(reach);
      const rest = reach - whole;
      // Each height is worked out once and read again when the light passes over it.
      const kept = Array.from({ length: whole + 2 }, () => ({ y: -1, row: new Float32Array(w + whole + 2) }));
      const heights = (y: number): Float32Array => {
        const line = kept[y % kept.length];
        if (line.y !== y) {
          for (let x = 0; x < line.row.length; x++) line.row[x] = height((x + 0.5) * zoom, (y + 0.5) * zoom);
          line.y = y;
        }
        return line.row;
      };
      return eachPixel(w, h, (i, x, y) => {
        const here = heights(y)[x];
        const near = heights(y + whole);
        const far = heights(y + whole + 1);
        const at = x + whole;
        const slope = mix(mix(near[at], near[at + 1], rest), mix(far[at], far[at + 1], rest), rest) - here;
        const relief = 1 + amount * (slope * 0.75 + (here - 0.45) * 0.18);
        for (let c = 0; c < 3; c++) {
          const ink = 255 - (255 - data[i + c]) * (1 - soak * (0.12 + 0.6 * ease(0.45, 0.75, here)));
          data[i + c] = ink * mix(1, tint[c], 0.35 + 0.65 * amount) * relief;
        }
      });
    },
  },

  canvas: {
    label: 'Canvas',
    group: 'Texture',
    words: 'weave linen fabric textile cloth burlap',
    params: [range('amount', 'Amount', 0, 100, 55, '%'), range('size', 'Thread', 3, 40, 7, ' px'), seed()],
    make(data, w, h, s) {
      const size = Math.max(2, s.px('size'));
      const amount = share(s, 'amount') * Math.min(1, size / 3.2);
      const a = noiseTable(s.n('seed') + 21);
      return eachPixel(w, h, (i, x, y) => {
        const u = (x + 0.5) / size + (smoothNoise(a, x / size / 9, y / size / 5) - 0.5) * 0.4;
        const v = (y + 0.5) / size + (smoothNoise(a, x / size / 5 + 40, y / size / 9) - 0.5) * 0.4;
        const cx = Math.floor(u);
        const cy = Math.floor(v);
        const fx = u - cx - 0.5;
        const fy = v - cy - 0.5;
        const over = ((cx + cy) & 1) === 0;
        // Each thread is a tube that rises where it passes over and sinks at its ends.
        const across = over ? fy : fx;
        const along = over ? fx : fy;
        const thread = (1 - 2.6 * across * across) * (1 - 1.1 * along * along);
        const vary = speck(a, over ? cy : cx, over ? 3 : 7) * 0.26 + speck(a, cx, cy) * 0.12;
        const light = (thread - 0.9 + vary - across * 0.3) * amount;
        const k = 1 + light * 0.8;
        data[i] = data[i] * k + light * 16;
        data[i + 1] = data[i + 1] * k + light * 16;
        data[i + 2] = data[i + 2] * k + light * 16;
      });
    },
  },

  creases: {
    label: 'Folded poster',
    group: 'Texture',
    words: 'creases crumpled worn folds map paper',
    params: [range('amount', 'Wear', 0, 100, 60, '%'), range('across', 'Folds across', 0, 8, 2), range('down', 'Folds down', 0, 8, 3), seed(2)],
    make(data, w, h, s) {
      const amount = share(s, 'amount');
      const across = s.n('across');
      const down = s.n('down');
      const a = noiseTable(s.n('seed') + 31);
      const back = 1 / s.scale;
      const unit = Math.max(w, h) * back;
      /** The light one fold line catches. */
      const shine = (d: number, along: number, id: number): number => {
        if (Math.abs(d) > unit * 0.075) return 0;
        const lean = speck(a, id, 5) < 0.5 ? -1 : 1;
        return lean * (d > 0 ? 1 : -1) * Math.exp(-Math.abs(d) / (unit * 0.022)) * (0.45 + 0.55 * smoothNoise(a, along / (unit * 0.09), id * 3.3));
      };
      /** How far the paper has rubbed through on a fold line: at most 8 px to either side. */
      const rub = (d: number, along: number, id: number): number => {
        if (Math.abs(d) > 8.1) return 0;
        const rough = layeredNoise(a, along / 11 + id * 17, d / 4, 3);
        const width = 0.6 + 7.5 * rough * smoothNoise(a, along / (unit * 0.05) + id * 9, 2.5);
        return ease(width, width * 0.3, Math.abs(d)) * ease(0.3, 0.6, rough + 0.12);
      };
      const bends = slowField(w, unit * 0.012 * s.scale, (x, y) => (smoothNoise(a, ((x + 0.5) * back) / (unit * 0.12), ((y + 0.5) * back) / (unit * 0.12)) - 0.5) * unit * 0.006);
      const dents = slowField(w, unit * 0.004 * s.scale, (x, y) => {
        const u = (x + 0.5) * back;
        const v = (y + 0.5) * back;
        return smoothNoise(a, u / (unit * 0.06), v / (unit * 0.045)) - smoothNoise(a, (u + unit * 0.006) / (unit * 0.06), (v + unit * 0.006) / (unit * 0.045));
      });
      let row = -1;
      return eachPixel(w, h, (i, x, y) => {
        if (y !== row) {
          bends.row((row = y));
          dents.row(y);
        }
        const u = (x + 0.5) * back;
        const v = (y + 0.5) * back;
        const bend = bends.at(x);
        let light = 0;
        let bare = 0;
        if (across > 0) {
          const gap = (w * back) / (across + 1);
          const k = Math.min(across, Math.max(1, Math.round(u / gap)));
          light += shine(u - k * gap + bend, v, k);
          bare = rub(u - k * gap + bend, v, k);
        }
        if (down > 0) {
          const gap = (h * back) / (down + 1);
          const k = Math.min(down, Math.max(1, Math.round(v / gap)));
          light += shine(v - k * gap + bend, u, k + 20);
          bare = Math.max(bare, rub(v - k * gap + bend, u, k + 20));
        }
        // Handling marks: soft dents everywhere and rubbed corners.
        const rim = Math.min(u, v, w * back - u, h * back - v);
        if (rim < unit * 0.012) bare = Math.max(bare, ease(unit * 0.012 * smoothNoise(a, u / 23, v / 23), 0, rim));
        const lift = (light * 34 + dents.at(x) * 90) * amount;
        const k = clamp01(bare * amount * 1.25);
        data[i] = mix(data[i] + lift, 243, k);
        data[i + 1] = mix(data[i + 1] + lift, 240, k);
        data[i + 2] = mix(data[i + 2] + lift, 233, k);
      });
    },
  },

  dust: {
    label: 'Dust and scratches',
    group: 'Texture',
    words: 'film old negative hairs scan dirt specks',
    params: [
      range('dust', 'Dust', 0, 100, 55, '%'),
      range('scratches', 'Scratches', 0, 100, 55, '%'),
      range('hairs', 'Hairs', 0, 100, 50, '%'),
      choice('tone', 'Marks', [
        ['light', 'Light'],
        ['dark', 'Dark'],
        ['both', 'Both'],
      ]),
      seed(3),
    ],
    make(data, w, h, s) {
      const next = createRandom(s.n('seed') + 900);
      const unit = Math.max(w, h);
      const px = unit / 1200;
      const tone = s.t('tone');
      const ink = () => (tone === 'light' || (tone === 'both' && next() < 0.6) ? 250 : 14);
      // Marks are listed first so that every one of them lands in the same place at any size.
      const dots: Array<[number, number, number, number, number]> = [];
      for (let k = Math.round(share(s, 'dust') * 900); k > 0; k--) dots.push([next() * w, next() * h, (0.45 + next() * next() * next() * 4.6) * px, ink(), 0.35 + next() * 0.6]);
      const hairs = Array.from({ length: Math.round(share(s, 'hairs') * 26) }, () => ({ x: next() * w, y: next() * h, a: next() * TAU, bend: (next() - 0.5) * 0.09, curl: (next() - 0.5) * 0.004, long: 30 + next() * 90, ink: ink(), power: 0.45 + next() * 0.45 }));
      const lines = Array.from({ length: Math.round(share(s, 'scratches') * 26) }, () => ({ x: next() * w, from: next() * h - h * 0.3, long: (0.15 + next() * 0.9) * h, lean: (next() - 0.5) * 0.02, wide: (0.35 + next() * 0.7) * px, ink: ink(), power: 0.35 + next() * 0.55, id: Math.floor(next() * 999) }));
      const rough = noiseTable(s.n('seed') + 41);
      return stages(
        rowsPass(lines.length, (k) => {
          const l = lines[k];
          const y1 = Math.min(h, l.from + l.long);
          for (let y = Math.max(0, Math.floor(l.from)); y < y1; y++) {
            const t = y / px;
            const broken = ease(0.32, 0.55, smoothNoise(rough, t / 37, l.id));
            if (broken <= 0) continue;
            const x = l.x + l.lean * (y - l.from) + (smoothNoise(rough, t / 90, l.id + 0.5) - 0.5) * 5 * px;
            const x0 = Math.max(0, Math.floor(x - l.wide - 1));
            for (let q = x0; q <= Math.min(w - 1, x + l.wide + 1); q++) {
              const cover = clamp01(l.wide - Math.abs(q + 0.5 - x) + 0.5) * Math.min(1, l.wide * 2) * l.power * broken;
              const i = (y * w + q) * 4;
              for (let c = 0; c < 3; c++) data[i + c] += (l.ink - data[i + c]) * cover;
            }
          }
        }),
        rowsPass(hairs.length, (k) => {
          const hair = hairs[k];
          let { x, y, a } = hair;
          let bend = hair.bend;
          for (let d = 0; d < hair.long; d += 0.7) {
            x += Math.cos(a) * 0.7 * px;
            y += Math.sin(a) * 0.7 * px;
            a += bend * 0.7;
            bend += hair.curl * 0.7;
            dab(data, w, h, x, y, 0.75 * px, hair.ink, hair.ink, hair.ink, hair.power * 0.6);
          }
        }),
        oncePass(() => {
          for (const [x, y, r, v, power] of dots) dab(data, w, h, x, y, r, v, v, v, power);
        }),
      );
    },
  },
});
