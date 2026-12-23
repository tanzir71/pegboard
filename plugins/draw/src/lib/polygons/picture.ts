// What a polygon background needs from a picture: the mean colour under a shape, and where its outlines run.

/** Pixels as a canvas gives them: red, green, blue and alpha from 0 to 255, row by row. */
export interface Pixels {
  w: number;
  h: number;
  data: ArrayLike<number>;
}

/** How a picture covers a frame: filled edge to edge, centred, with what does not fit cut off. */
export interface Cover {
  scale: number;
  dx: number;
  dy: number;
}

export function coverOf(px: Pixels, width: number, height: number): Cover {
  const scale = Math.min(px.w / width, px.h / height);
  return { scale, dx: (px.w - width * scale) / 2, dy: (px.h - height * scale) / 2 };
}

const LINEAR: number[] = [];
for (let i = 0; i < 256; i++) LINEAR.push(i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4);

/**
 * The mean colour of the picture under a polygon of flat [x, y, …] corners, as linear light from 0 to 1, or null where
 * the picture is clear. Corners are in frame units.
 */
export function meanUnder(px: Pixels, cover: Cover, xy: ReadonlyArray<number>): [number, number, number] | null {
  let red = 0;
  let green = 0;
  let blue = 0;
  let solid = 0;
  let count = 0;
  const x0 = xy[0];
  const y0 = xy[1];
  for (let i = 2; i + 3 < xy.length; i += 2) {
    const [ax, ay, bx, by] = [xy[i] - x0, xy[i + 1] - y0, xy[i + 2] - x0, xy[i + 3] - y0];
    // An even spread of samples over this corner of the shape, about one for every other pixel, 100 at most.
    const area = (Math.abs(ax * by - ay * bx) / 2) * cover.scale * cover.scale;
    const n = Math.max(2, Math.min(14, Math.ceil(Math.sqrt(area))));
    for (let r = 0; r < n; r++)
      for (let s = 0; s < n - r; s++) {
        const u = (r + 1 / 3) / n;
        const v = (s + 1 / 3) / n;
        const x = Math.min(px.w - 1, Math.max(0, Math.floor((x0 + ax * u + bx * v) * cover.scale + cover.dx)));
        const y = Math.min(px.h - 1, Math.max(0, Math.floor((y0 + ay * u + by * v) * cover.scale + cover.dy)));
        const at = (y * px.w + x) * 4;
        // Weighed by area, so a sliver of the fan does not count as much as a wide part of it.
        const weight = (area + 0.01) / ((n * (n + 1)) / 2);
        const alpha = (px.data[at + 3] / 255) * weight;
        red += LINEAR[px.data[at]] * alpha;
        green += LINEAR[px.data[at + 1]] * alpha;
        blue += LINEAR[px.data[at + 2]] * alpha;
        solid += alpha;
        count += weight;
      }
  }
  return count === 0 || solid / count < 0.25 ? null : [red / solid, green / solid, blue / solid];
}

export interface EdgeMap {
  w: number;
  h: number;
  /** How strong the outline is at each pixel, from 0 to 1. */
  strength: Float32Array;
  /** The pixels along the middle of each outline, strongest first. */
  ridge: number[];
}

/** Find outlines with the Sobel filter, on brightness, after a light blur that keeps grain and noise out. */
export function edgesOf(px: Pixels): EdgeMap {
  const { w, h, data } = px;
  const grey = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) grey[i] = ((data[4 * i] * 0.299 + data[4 * i + 1] * 0.587 + data[4 * i + 2] * 0.114) * data[4 * i + 3]) / 65025;
  const at = (map: Float32Array, x: number, y: number): number => map[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  const soft = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += at(grey, x + dx, y + dy) * (2 - Math.abs(dx)) * (2 - Math.abs(dy));
      soft[y * w + x] = sum / 16;
    }
  const strength = new Float32Array(w * h);
  const across = new Uint8Array(w * h);
  let most = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const gx = at(soft, x + 1, y - 1) + 2 * at(soft, x + 1, y) + at(soft, x + 1, y + 1) - at(soft, x - 1, y - 1) - 2 * at(soft, x - 1, y) - at(soft, x - 1, y + 1);
      const gy = at(soft, x - 1, y + 1) + 2 * at(soft, x, y + 1) + at(soft, x + 1, y + 1) - at(soft, x - 1, y - 1) - 2 * at(soft, x, y - 1) - at(soft, x + 1, y - 1);
      const s = Math.hypot(gx, gy);
      strength[y * w + x] = s;
      across[y * w + x] = Math.round((Math.atan2(gy, gx) / Math.PI) * 4 + 8) % 4;
      most = Math.max(most, s);
    }
  const ridge: number[] = [];
  if (most > 0.02) {
    const steps = [
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
    ];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const s = strength[i];
        const [dx, dy] = steps[across[i]];
        if (s > most * 0.12 && s >= at(strength, x + dx, y + dy) && s > at(strength, x - dx, y - dy)) ridge.push(i);
      }
    // The square root lifts quiet outlines, which matter to the eye nearly as much as the loudest one.
    for (let i = 0; i < strength.length; i++) strength[i] = Math.sqrt(strength[i] / most);
    ridge.sort((a, b) => strength[b] - strength[a] || a - b);
  } else strength.fill(0);
  return { w, h, strength, ridge };
}
