// Screen: characters, tubes, tapes and digital faults.
import { createRandom } from '../random';
import { rowsPass, stages } from '../pass';
import { drawGlyphs } from './glyphs';
import { noiseTable, smoothNoise, speck } from './grain';
import { sampleTo } from './sample';
import { loadColour, softCopy } from './soft';
import { choice, colour, effects, range, seed } from './spec';
import { clamp01, eachPixel, ease, lumaAt, mix, original, rgb, share } from './tools';
import { addLight } from './light';

export const SCREEN = effects({
  ascii: {
    label: 'Characters',
    group: 'Screen',
    words: 'ascii text letters terminal matrix code',
    params: [
      range('size', 'Size', 5, 80, 14, ' px'),
      choice('set', 'Characters', [
        ['symbols', 'Symbols'],
        ['letters', 'Letters'],
        ['numbers', 'Numbers'],
        ['binary', '0 and 1'],
        ['blocks', 'Blocks'],
      ]),
      choice('from', 'Colour', [
        ['ink', 'One ink'],
        ['picture', 'From the picture'],
      ]),
      colour('ink', 'Text', '#1B2A41'),
      colour('paper', 'Background', '#F6F4EE'),
      range('contrast', 'Contrast', 50, 300, 130, '%'),
      range('bold', 'Weight', 40, 200, 100, '%'),
    ],
    shows: (s, key) => (key !== 'ink' || s.t('from') === 'ink') && (key !== 'bold' || s.t('set') !== 'blocks'),
    make(data, w, h, s) {
      const high = Math.max(3, s.px('size'));
      const wide = high * 0.6;
      const cw = Math.ceil(wide);
      const ch = Math.ceil(high);
      const sheet = drawGlyphs(s.t('set'), cw, ch, share(s, 'bold') * 0.95);
      const cols = Math.ceil(w / wide);
      const ink = rgb(s, 'ink');
      const paper = rgb(s, 'paper');
      const own = s.t('from') === 'picture';
      const light = 0.2126 * paper[0] + 0.7152 * paper[1] + 0.0722 * paper[2];
      // On a dark background the bright parts of the picture get the heavy characters.
      const glowing = own ? light < 128 : 0.2126 * ink[0] + 0.7152 * ink[1] + 0.0722 * ink[2] > light;
      const contrast = share(s, 'contrast');
      const rows = Math.ceil(h / high);
      return rowsPass(rows, (row) => {
        const top = Math.floor(row * high);
        const y0 = Math.min(h, top);
        const y1 = Math.min(h, Math.floor((row + 1) * high));
        const mean = [0, 0, 0];
        for (let col = 0; col < cols; col++) {
          const left = Math.floor(col * wide);
          const x1 = Math.min(w, Math.floor((col + 1) * wide));
          let n = 0;
          mean[0] = mean[1] = mean[2] = 0;
          for (let y = y0; y < y1; y++) {
            for (let x = left, i = (y * w + left) * 4; x < x1; x++, i += 4) {
              const a = data[i + 3];
              mean[0] += data[i] * a;
              mean[1] += data[i + 1] * a;
              mean[2] += data[i + 2] * a;
              n += a;
            }
          }
          if (n === 0) continue;
          for (let c = 0; c < 3; c++) mean[c] /= n;
          const l = (0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2]) / 255;
          const amount = ease(0.5 - 0.65 / contrast, 0.5 + 0.65 / contrast, glowing ? l : 1 - l);
          const glyph = sheet.pick[Math.round(amount * 255)] * cw * ch;
          if (own) {
            // Characters cover little, so their colour is pushed away from the background.
            const push = glowing ? 1.35 : 0.72;
            for (let c = 0; c < 3; c++) mean[c] = Math.min(255, mean[c] * push + (glowing ? 14 : 0));
          }
          const mark = own ? mean : ink;
          for (let y = y0; y < y1; y++) {
            for (let x = left, i = (y * w + left) * 4; x < x1; x++, i += 4) {
              const k = sheet.ink[glyph + (y - top) * cw + x - left];
              data[i] = mix(paper[0], mark[0], k);
              data[i + 1] = mix(paper[1], mark[1], k);
              data[i + 2] = mix(paper[2], mark[2], k);
            }
          }
        }
      });
    },
  },

  crt: {
    label: 'CRT screen',
    group: 'Screen',
    words: 'tube television monitor arcade scanlines curved phosphor',
    params: [range('size', 'Line spacing', 3, 40, 6, ' px'), range('lines', 'Lines', 0, 100, 55, '%'), range('mask', 'Colour stripes', 0, 100, 40, '%'), range('curve', 'Curvature', 0, 100, 40, '%'), range('glow', 'Glow', 0, 100, 45, '%'), colour('case', 'Around it', '#08090B')],
    make(data, w, h, s) {
      const src = original(data);
      const size = Math.max(2, s.px('size'));
      const curve = share(s, 'curve') * 0.28;
      const around = rgb(s, 'case');
      const lines = share(s, 'lines');
      // Stripes thinner than a pixel cannot be told apart, so they fade out in a small copy.
      const mask = share(s, 'mask') * clamp01(size / 3 - 0.4);
      const halo = softCopy(w, h, Math.max(1, size * 1.6), 4, loadColour(data));
      const wide = new Float32Array(w * 4);
      const glow = share(s, 'glow') * 0.6;
      const at = new Float32Array(4);
      const corner = Math.min(w, h) * 0.05 * (curve > 0 ? 1 : 0);
      let row = -1;
      return stages(
        src.pass,
        halo.pass,
        eachPixel(w, h, (i, x, y) => {
          if (y !== row) halo.soft.row((row = y), wide);
          const u = ((x + 0.5) / w) * 2 - 1;
          const v = ((y + 0.5) / h) * 2 - 1;
          const sx = u * (1 + curve * v * v) * (1 + curve * 0.12);
          const sy = v * (1 + curve * u * u) * (1 + curve * 0.12);
          const px = ((sx + 1) / 2) * w;
          const py = ((sy + 1) / 2) * h;
          // Distance inside the rounded glass, for a soft edge.
          const ex = Math.max(0, Math.abs(sx * w) / 2 - w / 2 + corner);
          const ey = Math.max(0, Math.abs(sy * h) / 2 - h / 2 + corner);
          const inside = corner > 0 ? clamp01(corner - Math.sqrt(ex * ex + ey * ey) + 0.5) : 1;
          sampleTo(src.get(), w, h, px, py, 'clamp', at, 0);
          const l = (0.2126 * at[0] + 0.7152 * at[1] + 0.0722 * at[2]) / 255;
          const phase = py / size;
          const d = Math.abs(phase - Math.floor(phase) - 0.5) * 2;
          // Bright lines swell and nearly close the gap between them.
          const beam = 1 - lines * ease(0.25 + 0.5 * l, 1.15, d);
          const stripe = Math.floor(((px / size) * 3) % 3);
          const dim = 1 - 0.11 * curve * 10 * (u * u + v * v) * 0.5;
          for (let c = 0; c < 3; c++) {
            const lit = mix(1, c === stripe ? 1.45 : 0.72, mask);
            data[i + c] = mix(around[c], addLight(at[c] * beam * lit * 1.12 * dim, wide[x * 4 + c] * glow * 0.55), inside);
          }
        }),
      );
    },
  },

  vhs: {
    label: 'VHS tape',
    group: 'Screen',
    words: 'video cassette tracking analog retro noise',
    params: [range('amount', 'Wear', 0, 100, 55, '%'), range('bleed', 'Colour bleed', 0, 120, 26, ' px'), range('jitter', 'Line jitter', 0, 60, 5, ' px'), seed(7)],
    make(data, w, h, s) {
      const amount = share(s, 'amount');
      const bleed = Math.max(0, s.px('bleed'));
      const jitter = s.px('jitter');
      const seedOf = s.n('seed');
      const a = noiseTable(seedOf + 1);
      const b = noiseTable(seedOf + 2);
      const next = createRandom(seedOf + 77);
      const back = 1 / s.scale;
      const count = Math.max(1, Math.round(bleed));
      const line = new Float32Array((w + count * 2 + 4) * 3);
      const alpha = new Uint8ClampedArray(w);
      const pad = count + 2;
      // Where the tape is creased: a few bands of noise, always one near the bottom where the heads switch.
      const bands = Array.from({ length: 2 }, () => ({ at: next(), tall: 0.008 + next() * 0.02 }));
      return rowsPass(h, (y) => {
        const start = y * w * 4;
        const v = (y + 0.5) / h;
        const fullY = (y + 0.5) * back;
        const switching = ease(0.955, 0.975, v) * amount;
        let crease = 0;
        for (const band of bands) crease = Math.max(crease, 1 - Math.abs(v - band.at) / band.tall);
        crease = Math.max(0, crease) * amount;
        const wobble = (smoothNoise(a, 3.3, fullY / 34) - 0.5) * 2 * jitter + (speck(a, 9, Math.floor(fullY / 3)) - 0.5) * jitter * 0.9 * amount;
        const skew = wobble + switching * w * 0.05 * (0.6 + smoothNoise(b, 1.7, fullY / 5)) + crease * w * 0.02;
        // Tape keeps brightness fairly sharp but colour only in long smears, late to the right.
        for (let x = -pad; x < w + pad; x++) {
          const from = x + skew;
          const x0 = Math.floor(from);
          const t = from - x0;
          const p = start + Math.min(w - 1, Math.max(0, x0)) * 4;
          const q = start + Math.min(w - 1, Math.max(0, x0 + 1)) * 4;
          const r = mix(data[p], data[q], t);
          const g = mix(data[p + 1], data[q + 1], t);
          const bl = mix(data[p + 2], data[q + 2], t);
          const o = (x + pad) * 3;
          line[o] = 0.299 * r + 0.587 * g + 0.114 * bl;
          line[o + 1] = r - line[o];
          line[o + 2] = bl - line[o];
        }
        for (let x = 0; x < w; x++) alpha[x] = data[start + x * 4 + 3];
        let cr = 0;
        let cb = 0;
        for (let k = -count; k < 0; k++) {
          cr += line[(Math.max(-pad, k) + pad) * 3 + 1];
          cb += line[(Math.max(-pad, k) + pad) * 3 + 2];
        }
        const ring = Math.max(1, Math.round(2 * s.scale));
        for (let x = 0; x < w; x++) {
          const o = (x + pad) * 3;
          cr += line[o + 1] - line[o - count * 3 + 1];
          cb += line[o + 2] - line[o - count * 3 + 2];
          // The recorder sharpens too much: a pale ghost follows every edge.
          const behind = line[Math.max(0, x + pad - ring) * 3];
          let l = line[o] + (line[o] - behind) * 0.55 * amount;
          const u = (x + 0.5) * back;
          const hiss = (speck(b, Math.floor(u / 2.4), Math.floor(fullY / 1.6)) - 0.5) * 46 * amount;
          l += hiss * Math.min(1, s.scale * 1.8);
          const dash = Math.max(crease, switching * 0.8);
          if (dash > 0 && smoothNoise(a, u / 46, Math.floor(fullY / 3) * 1.7) > 1 - 0.5 * dash) l = mix(l, 235, 0.75);
          const r = l + (cr / count) * 1.12;
          const bl = l + (cb / count) * 1.12;
          const g = (l - 0.299 * r - 0.114 * bl) / 0.587;
          const i = start + x * 4;
          const lift = 12 * amount;
          data[i] = lift + r * (1 - 0.06 * amount);
          data[i + 1] = lift + g * (1 - 0.08 * amount);
          data[i + 2] = lift * 1.7 + bl * (1 - 0.06 * amount);
          data[i + 3] = alpha[x];
        }
      });
    },
  },

  glitch: {
    label: 'Glitch',
    group: 'Screen',
    words: 'datamosh slices corrupt error broken channel offset',
    params: [range('amount', 'Slices', 0, 100, 45, '%'), range('shift', 'Shift', 0, 400, 80, ' px'), range('split', 'Colour split', 0, 80, 12, ' px'), range('blocks', 'Blocks', 0, 100, 35, '%'), seed(11)],
    make(data, w, h, s) {
      const src = original(data);
      const next = createRandom(s.n('seed') + 401);
      const amount = share(s, 'amount');
      const shift = s.px('shift');
      const split = s.px('split');
      // Slices are laid out once, from top to bottom, as shares of the height.
      const slices: Array<{ to: number; by: number; apart: number }> = [];
      for (let at = 0; at < 1; ) {
        const hit = next() < amount * 0.75;
        const tall = hit ? 0.004 + next() * next() * 0.09 : 0.01 + next() * 0.12 * (1.2 - amount);
        at += tall;
        slices.push({ to: at, by: hit ? (next() - 0.5) * 2 * shift : 0, apart: hit ? 1 + next() * 1.6 : 0.45 });
      }
      const blocks = Array.from({ length: Math.round(share(s, 'blocks') * 34) }, () => ({ x: next(), y: next(), w: 0.02 + next() * next() * 0.24, h: 0.006 + next() * 0.035, dx: (next() - 0.5) * 0.5, dy: (next() - 0.5) * 0.3, tint: Math.floor(next() * 5) }));
      const clamp = (v: number) => Math.min(w - 1, Math.max(0, Math.round(v)));
      return stages(
        src.pass,
        rowsPass(h, (y) => {
          const from = src.get();
          const v = (y + 0.5) / h;
          const slice = slices.find((z) => v < z.to) || slices[slices.length - 1];
          const start = y * w * 4;
          const apart = split * slice.apart;
          for (let x = 0; x < w; x++) {
            const i = start + x * 4;
            const g = start + clamp(x - slice.by) * 4;
            data[i] = from[start + clamp(x - slice.by - apart) * 4];
            data[i + 1] = from[g + 1];
            data[i + 2] = from[start + clamp(x - slice.by + apart) * 4 + 2];
            data[i + 3] = from[g + 3];
          }
          for (const b of blocks) {
            if (v < b.y || v > b.y + b.h) continue;
            const sy = Math.min(h - 1, Math.max(0, y + Math.round(b.dy * h)));
            const x1 = Math.min(w, Math.round((b.x + b.w) * w));
            for (let x = Math.round(b.x * w); x < x1; x++) {
              const i = start + x * 4;
              const p = (sy * w + clamp(x + b.dx * w)) * 4;
              if (from[p + 3] === 0) continue;
              for (let c = 0; c < 3; c++) data[i + c] = b.tint === 3 ? 255 - from[p + c] : b.tint < 3 && c !== b.tint ? from[p + c] * 0.35 : from[p + c];
              data[i + 3] = from[p + 3];
            }
          }
        }),
      );
    },
  },

  pixelsort: {
    label: 'Pixel sort',
    group: 'Screen',
    words: 'glitch drip melt streaks sorting',
    params: [
      choice('to', 'Direction', [
        ['down', 'Down'],
        ['up', 'Up'],
        ['right', 'Right'],
        ['left', 'Left'],
      ]),
      range('low', 'From tone', 0, 100, 22, '%'),
      range('high', 'To tone', 0, 100, 78, '%'),
      range('length', 'Longest run', 10, 1200, 260, ' px'),
      seed(),
    ],
    make(data, w, h, s) {
      const to = s.t('to');
      const flat = to === 'right' || to === 'left';
      const back = to === 'left' || to === 'up';
      const count = flat ? w : h;
      const lines = flat ? h : w;
      const ahead = flat ? 4 : w * 4;
      const aside = flat ? w * 4 : 4;
      const low = s.n('low') * 2.55;
      const high = s.n('high') * 2.55;
      const longest = Math.max(2, s.px('length'));
      const table = noiseTable(s.n('seed') + 19);
      const held = new Uint8ClampedArray(count * 4);
      const tone = new Uint8Array(count);
      const starts = new Int32Array(257);
      return rowsPass(lines, (k) => {
        const begin = k * aside;
        for (let n = 0, p = begin; n < count; n++, p += ahead) {
          held[n * 4] = data[p];
          held[n * 4 + 1] = data[p + 1];
          held[n * 4 + 2] = data[p + 2];
          held[n * 4 + 3] = data[p + 3];
          tone[n] = lumaAt(data, p);
        }
        for (let n = 0, run = 0; n < count; run++) {
          if (tone[n] < low || tone[n] > high || held[n * 4 + 3] === 0) {
            n++;
            continue;
          }
          const stop = Math.min(count, n + Math.max(2, Math.round(longest * (0.25 + 0.75 * speck(table, k, run)))));
          let end = n;
          starts.fill(0);
          while (end < stop && tone[end] >= low && tone[end] <= high && held[end * 4 + 3] > 0) starts[tone[end++] + 1]++;
          for (let v = 0; v < 256; v++) starts[v + 1] += starts[v];
          for (let m = n; m < end; m++) {
            const place = starts[tone[m]]++;
            const p = begin + (back ? n + place : end - 1 - place) * ahead;
            data[p] = held[m * 4];
            data[p + 1] = held[m * 4 + 1];
            data[p + 2] = held[m * 4 + 2];
            data[p + 3] = held[m * 4 + 3];
          }
          n = end;
        }
      });
    },
  },
});

