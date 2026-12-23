// Puts a flat picture onto a surface in a photo: a true perspective map through four corners, sampled so small type stays
// readable, with rounded corners, a little blur, and light taken from the photo around it. Works on plain RGBA arrays.

export interface Point {
  x: number;
  y: number;
}

export interface Raster {
  width: number;
  height: number;
  /** RGBA, four bytes a pixel, not premultiplied. */
  data: Uint8ClampedArray;
}

/** Row by row: [x', y', w'] = m · [x, y, 1]. */
export type Homography = [number, number, number, number, number, number, number, number, number];

/** The map that takes four points to four others, or null when three of them lie on a line. */
export function homography(from: ReadonlyArray<Point>, to: ReadonlyArray<Point>): Homography | null {
  const a: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const u = to[i].x;
    const v = to[i].y;
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let best = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(a[r][c]) > Math.abs(a[best][c])) best = r;
    if (Math.abs(a[best][c]) < 1e-10) return null;
    const swap = a[c];
    a[c] = a[best];
    a[best] = swap;
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const k = a[r][c] / a[c][c];
      if (k !== 0) for (let j = c; j < 9; j++) a[r][j] -= k * a[c][j];
    }
  }
  const h = a.map((row, i) => row[8] / row[i]);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function project(m: Homography, p: Point): Point {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  return { x: (m[0] * p.x + m[1] * p.y + m[2]) / w, y: (m[3] * p.x + m[4] * p.y + m[5]) / w };
}

/** Twice the signed area: positive when the corners run clockwise on screen. */
function area2(q: ReadonlyArray<Point>): number {
  let a = 0;
  for (let i = 0; i < q.length; i++) {
    const p = q[i];
    const n = q[(i + 1) % q.length];
    a += p.x * n.y - n.x * p.y;
  }
  return a;
}

/** A surface seen by a camera is always a convex shape with its corners in order. Anything else cannot be mapped. */
export function isSurface(q: ReadonlyArray<Point>): boolean {
  if (q.length !== 4) return false;
  if (area2(q) < 8) return false;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0.5) return false;
  }
  return true;
}

/** The real proportions (width over height) of the flat rectangle behind four corners in a photo. Uses the vanishing points,
 * with the lens axis in the middle of the photo; when the surface faces the camera there are none, and its sides are measured. */
export function surfaceAspect(q: ReadonlyArray<Point>, photoWidth: number, photoHeight: number): number {
  const side = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const measured = (side(q[0], q[1]) + side(q[3], q[2])) / Math.max(1e-6, side(q[0], q[3]) + side(q[1], q[2]));
  const cx = photoWidth / 2;
  const cy = photoHeight / 2;
  const unit = Math.max(photoWidth, photoHeight);
  const h = homography([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], q.map((p) => ({ x: (p.x - cx) / unit, y: (p.y - cy) / unit })));
  if (!h) return measured;
  // The columns of h are the picture's two edges as the camera sees them. They are at right angles in the room.
  const [a1, b1, , a2, b2, , a3, b3] = h;
  if (Math.abs(a3 * b3) < 1e-4) return measured;
  const f2 = -(a1 * b1 + a2 * b2) / (a3 * b3);
  // Focal lengths a camera has: from a very wide lens to a long one.
  if (!(f2 > 0.12) || f2 > 60) return measured;
  const aspect = Math.sqrt((a1 * a1 + a2 * a2 + a3 * a3 * f2) / (b1 * b1 + b2 * b2 + b3 * b3 * f2));
  return isFinite(aspect) && aspect > measured / 4 && aspect < measured * 4 ? aspect : measured;
}

/** The picture and its half-size copies, for reading it smaller than it is without shimmer. */
export function halves(source: Raster): Raster[] {
  const out = [source];
  let last = source;
  while (Math.max(last.width, last.height) > 2) {
    const width = Math.max(1, last.width >> 1);
    const height = Math.max(1, last.height >> 1);
    const data = new Uint8ClampedArray(width * height * 4);
    const from = last.data;
    const w = last.width;
    for (let y = 0; y < height; y++) {
      const y0 = Math.min(last.height - 1, y * 2) * w;
      const y1 = Math.min(last.height - 1, y * 2 + 1) * w;
      for (let x = 0; x < width; x++) {
        const x0 = Math.min(w - 1, x * 2);
        const x1 = Math.min(w - 1, x * 2 + 1);
        const a = (y0 + x0) * 4;
        const b = (y0 + x1) * 4;
        const c = (y1 + x0) * 4;
        const d = (y1 + x1) * 4;
        const o = (y * width + x) * 4;
        for (let k = 0; k < 4; k++) data[o + k] = (from[a + k] + from[b + k] + from[c + k] + from[d + k] + 2) >> 2;
      }
    }
    last = { width, height, data };
    out.push(last);
  }
  return out;
}

/** Adds one bilinear read of a level at (u, v), both 0 to 1, to `sum`. */
function read(level: Raster, u: number, v: number, weight: number, sum: Float64Array): void {
  const x = Math.min(level.width - 1, Math.max(0, u * level.width - 0.5));
  const y = Math.min(level.height - 1, Math.max(0, v * level.height - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(level.width - 1, x0 + 1);
  const y1 = Math.min(level.height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const d = level.data;
  const a = (y0 * level.width + x0) * 4;
  const b = (y0 * level.width + x1) * 4;
  const c = (y1 * level.width + x0) * 4;
  const e = (y1 * level.width + x1) * 4;
  const wa = (1 - fx) * (1 - fy) * weight;
  const wb = fx * (1 - fy) * weight;
  const wc = (1 - fx) * fy * weight;
  const we = fx * fy * weight;
  sum[0] += d[a] * wa + d[b] * wb + d[c] * wc + d[e] * we;
  sum[1] += d[a + 1] * wa + d[b + 1] * wb + d[c + 1] * wc + d[e + 1] * we;
  sum[2] += d[a + 2] * wa + d[b + 2] * wb + d[c + 2] * wc + d[e + 2] * we;
}

/** The darkest and lightest tone of each channel around a surface, 0 to 255. */
export interface Tones {
  low: [number, number, number];
  high: [number, number, number];
}

export interface WarpOptions {
  /** The surface in photo pixels, from its top left corner clockwise. */
  quad: ReadonlyArray<Point>;
  /** The part of the picture that shows, in shares of its size. */
  crop: { x: number; y: number; width: number; height: number };
  /** Real proportions of the surface, so rounded corners stay round. */
  aspect: number;
  /** Corner radius as a share of the short side, 0 to 0.5. */
  corner: number;
  tones: Tones | null;
}

export interface WarpArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The whole pixels a surface touches, with `border` more on every side, cut to the photo. */
export function surfaceArea(quad: ReadonlyArray<Point>, photoWidth: number, photoHeight: number, border: number): WarpArea {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const x = Math.max(0, Math.floor(Math.min(...xs) - border));
  const y = Math.max(0, Math.floor(Math.min(...ys) - border));
  const right = Math.min(photoWidth, Math.ceil(Math.max(...xs) + border));
  const bottom = Math.min(photoHeight, Math.ceil(Math.max(...ys) + border));
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}

/** Draws rows `from` to `to` of the area. Rows can be drawn a few at a time, so a large photo never freezes the panel. */
export function warpRows(levels: ReadonlyArray<Raster>, out: Raster, area: WarpArea, options: WarpOptions, from: number, to: number): void {
  const { quad, crop, tones } = options;
  const back = homography(quad, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
  if (!back) return;
  const [a, b, c, d, e, f, g, h, i] = back;
  const full = levels[0];
  const sw = crop.width * full.width;
  const sh = crop.height * full.height;
  // The surface in units of its own short side, for corners that stay round.
  const rw = Math.max(1, options.aspect);
  const rh = Math.max(1, 1 / options.aspect);
  const radius = Math.min(0.5, Math.max(0, options.corner));
  const sum = new Float64Array(3);
  const gain = [1, 1, 1];
  const lift = [0, 0, 0];
  if (tones) {
    for (let k = 0; k < 3; k++) {
      gain[k] = (tones.high[k] - tones.low[k]) / 255;
      lift[k] = tones.low[k];
    }
  }
  for (let row = from; row < to; row++) {
    const py = area.y + row + 0.5;
    for (let col = 0; col < area.width; col++) {
      const px = area.x + col + 0.5;
      const o = (row * area.width + col) * 4;
      const w = g * px + h * py + i;
      if (Math.abs(w) < 1e-9) continue;
      const u = (a * px + b * py + c) / w;
      const v = (d * px + e * py + f) / w;
      if (u < -0.2 || u > 1.2 || v < -0.2 || v > 1.2) continue;
      // How far the picture moves for one step right and one step down in the photo.
      const ux = (a - u * g) / w;
      const uy = (b - u * h) / w;
      const vx = (d - v * g) / w;
      const vy = (e - v * h) / w;

      // Distance to the rounded edge, measured on the surface and turned into photo pixels.
      const qx = Math.abs(u - 0.5) * rw - rw / 2 + radius;
      const qy = Math.abs(v - 0.5) * rh - rh / 2 + radius;
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const long = Math.hypot(ox, oy);
      const dist = long + Math.min(Math.max(qx, qy), 0) - radius;
      let nx: number;
      let ny: number;
      if (long > 1e-9) {
        nx = ox / long;
        ny = oy / long;
      } else if (qx > qy) {
        nx = 1;
        ny = 0;
      } else {
        nx = 0;
        ny = 1;
      }
      nx *= (u < 0.5 ? -1 : 1) * rw;
      ny *= (v < 0.5 ? -1 : 1) * rh;
      const slope = Math.hypot(nx * ux + ny * vx, nx * uy + ny * vy);
      const cover = Math.min(1, Math.max(0, 0.5 - dist / Math.max(1e-9, slope)));
      if (cover <= 0) continue;

      // Several reads along the direction in which the picture is squeezed most, each from a copy of the right size.
      const lx = Math.hypot(ux * sw, vx * sh);
      const ly = Math.hypot(uy * sw, vy * sh);
      const longX = lx >= ly;
      const major = Math.max(lx, ly, 1e-6);
      const minor = Math.max(Math.min(lx, ly), major / 12, 1e-6);
      const taps = Math.min(12, Math.max(1, Math.ceil(major / Math.max(1, minor) - 0.01)));
      const lod = Math.min(levels.length - 1, Math.max(0, Math.log2(Math.max(1, major / taps)) - 0.25));
      const l0 = Math.floor(lod);
      const l1 = Math.min(levels.length - 1, l0 + 1);
      const mix = lod - l0;
      const du = longX ? ux : uy;
      const dv = longX ? vx : vy;
      sum[0] = 0;
      sum[1] = 0;
      sum[2] = 0;
      for (let t = 0; t < taps; t++) {
        const s = (t + 0.5) / taps - 0.5;
        const uu = crop.x + Math.min(1, Math.max(0, u + du * s)) * crop.width;
        const vv = crop.y + Math.min(1, Math.max(0, v + dv * s)) * crop.height;
        read(levels[l0], uu, vv, (1 - mix) / taps, sum);
        if (mix > 0) read(levels[l1], uu, vv, mix / taps, sum);
      }
      out.data[o] = lift[0] + sum[0] * gain[0];
      out.data[o + 1] = lift[1] + sum[1] * gain[1];
      out.data[o + 2] = lift[2] + sum[2] * gain[2];
      out.data[o + 3] = cover * 255;
    }
  }
}

/** Softens a picture and its edge: three passes of a running mean, which is close to a lens blur. Works on part of a pixel too. */
export function soften(image: Raster, radius: number): void {
  if (radius <= 0.05) return;
  const { width, height, data } = image;
  const n = width * height;
  let from = new Float32Array(n * 4);
  let to = new Float32Array(n * 4);
  for (let p = 0; p < n; p++) {
    const alpha = data[p * 4 + 3] / 255;
    from[p * 4] = data[p * 4] * alpha;
    from[p * 4 + 1] = data[p * 4 + 1] * alpha;
    from[p * 4 + 2] = data[p * 4 + 2] * alpha;
    from[p * 4 + 3] = data[p * 4 + 3];
  }
  // Three boxes of half-width r have the spread of a Gaussian of about r.
  const whole = Math.floor(radius);
  const part = radius - whole;
  const total = whole * 2 + 1 + part * 2;
  const pass = (count: number, length: number, step: number, jump: number) => {
    for (let line = 0; line < count; line++) {
      const start = line * jump;
      for (let k = 0; k < 4; k++) {
        const at = (i: number) => from[(start + Math.min(length - 1, Math.max(0, i)) * step) * 4 + k];
        let run = 0;
        for (let i = -whole; i <= whole; i++) run += at(i);
        for (let i = 0; i < length; i++) {
          to[(start + i * step) * 4 + k] = (run + part * (at(i - whole - 1) + at(i + whole + 1))) / total;
          run += at(i + whole + 1) - at(i - whole);
        }
      }
    }
    const swap = from;
    from = to;
    to = swap;
  };
  for (let i = 0; i < 3; i++) {
    pass(height, width, 1, width);
    pass(width, height, width, 1);
  }
  for (let p = 0; p < n; p++) {
    const alpha = from[p * 4 + 3];
    const k = alpha > 0.01 ? 255 / alpha : 0;
    data[p * 4] = from[p * 4] * k;
    data[p * 4 + 1] = from[p * 4 + 1] * k;
    data[p * 4 + 2] = from[p * 4 + 2] * k;
    data[p * 4 + 3] = alpha;
  }
}

/** Reads the photo in a band around the surface: what counts as black and as white there, channel by channel. */
export function tonesAround(photo: Raster, quad: ReadonlyArray<Point>, strength: number): Tones | null {
  const k = Math.min(1, Math.max(0, strength));
  if (k === 0) return null;
  const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
  const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
  const counts = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let total = 0;
  for (let ring = 0; ring < 10; ring++) {
    const grow = 1.08 + ring * 0.09;
    for (let s = 0; s < 4; s++) {
      const p = quad[s];
      const n = quad[(s + 1) % 4];
      for (let i = 0; i < 48; i++) {
        const t = i / 48;
        const x = Math.round(cx + (p.x + (n.x - p.x) * t - cx) * grow);
        const y = Math.round(cy + (p.y + (n.y - p.y) * t - cy) * grow);
        if (x < 0 || y < 0 || x >= photo.width || y >= photo.height) continue;
        const o = (y * photo.width + x) * 4;
        for (let c = 0; c < 3; c++) counts[c][photo.data[o + c]]++;
        total++;
      }
    }
  }
  if (total < 40) return null;
  const at = (list: Uint32Array, share: number) => {
    let left = share * total;
    for (let v = 0; v < 256; v++) {
      left -= list[v];
      if (left < 0) return v;
    }
    return 255;
  };
  const low: [number, number, number] = [0, 0, 0];
  const high: [number, number, number] = [255, 255, 255];
  for (let c = 0; c < 3; c++) {
    // A screen gives its own light: it never drops to the darkness of a dim room, and its black is only a little lifted.
    low[c] = Math.min(64, at(counts[c], 0.03)) * k;
    high[c] = 255 - (255 - Math.max(150, at(counts[c], 0.97))) * k;
  }
  return { low, high };
}

/** Which part of a picture covers a surface of the given proportions: as wide as it can be and from the top. */
export function coverCrop(pictureAspect: number, surface: number): WarpOptions['crop'] {
  if (pictureAspect > surface) return { x: (1 - surface / pictureAspect) / 2, y: 0, width: surface / pictureAspect, height: 1 };
  return { x: 0, y: 0, width: 1, height: pictureAspect / surface };
}

/** Four corners to start from on a photo nobody has set yet: a rectangle in the middle, in the picture's own proportions. */
export function firstCorners(photoAspect: number, pictureAspect: number): Point[] {
  const w = Math.min(0.5, (0.5 * pictureAspect) / photoAspect);
  const h = (w * photoAspect) / pictureAspect;
  return [
    { x: 0.5 - w / 2, y: 0.5 - h / 2 },
    { x: 0.5 + w / 2, y: 0.5 - h / 2 },
    { x: 0.5 + w / 2, y: 0.5 + h / 2 },
    { x: 0.5 - w / 2, y: 0.5 + h / 2 },
  ];
}
