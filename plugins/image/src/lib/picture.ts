// Where an image fill puts its picture inside a layer, and the traced SVG redrawn to match.
import { IDENTITY, applyToPoint, invert, multiply, translation, type Matrix } from './geometry';

export interface Size {
  width: number;
  height: number;
}

export interface Area extends Size {
  x: number;
  y: number;
}

export interface Placement {
  scaleMode: string;
  /** For CROP: maps the layer, as a 1 by 1 square, onto the picture, also 1 by 1. */
  imageTransform?: ReadonlyArray<ReadonlyArray<number>>;
  /** For TILE: the size of a tile against the picture's own size. */
  scalingFactor?: number;
  /** For the other modes: quarter turns, clockwise, in degrees. */
  rotation?: number;
}

const scaling = (x: number, y: number): Matrix => [
  [x, 0, 0],
  [0, y, 0],
];

/** Maps the picture's pixels to the layer's own space. For a tiled fill this is the first tile. */
export function pictureMatrix(fill: Placement, picture: Size, layer: Size): Matrix {
  if (fill.scaleMode === 'CROP' && fill.imageTransform) {
    const t = fill.imageTransform;
    const back = invert([
      [t[0][0], t[0][1], t[0][2]],
      [t[1][0], t[1][1], t[1][2]],
    ]);
    if (back) return multiply(scaling(layer.width, layer.height), multiply(back, scaling(1 / picture.width, 1 / picture.height)));
  }
  const turns = (((Math.round((fill.rotation || 0) / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  const { width: w, height: h } = picture;
  const turned: Matrix = [
    IDENTITY,
    [
      [0, -1, h],
      [1, 0, 0],
    ],
    [
      [-1, 0, w],
      [0, -1, h],
    ],
    [
      [0, 1, 0],
      [-1, 0, w],
    ],
  ][turns] as Matrix;
  const across = turns % 2 ? h : w;
  const down = turns % 2 ? w : h;
  if (fill.scaleMode === 'TILE') return multiply(scaling(fill.scalingFactor || 1, fill.scalingFactor || 1), turned);
  const fx = layer.width / across;
  const fy = layer.height / down;
  const scale = fill.scaleMode === 'FIT' ? Math.min(fx, fy) : Math.max(fx, fy);
  return multiply(translation((layer.width - across * scale) / 2, (layer.height - down * scale) / 2), multiply(scaling(scale, scale), turned));
}

/** The upright box around a box that went through a transform. */
export function boundsThrough(m: Matrix, size: Size): Area {
  const corners = [applyToPoint(m, 0, 0), applyToPoint(m, size.width, 0), applyToPoint(m, 0, size.height), applyToPoint(m, size.width, size.height)];
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The part of the picture that shows in the layer. The whole picture when none of it does. */
export function shownArea(m: Matrix, picture: Size, layer: Size): Area {
  const all = boundsThrough(m, picture);
  const x = Math.max(0, all.x);
  const y = Math.max(0, all.y);
  const width = Math.min(layer.width, all.x + all.width) - x;
  const height = Math.min(layer.height, all.y + all.height) - y;
  return width > 0.01 && height > 0.01 ? { x, y, width, height } : all;
}

const tidy = (n: number) => Number(n.toFixed(6));

/** The width and height an SVG says it has, or null. */
export function svgSize(svg: string): Size | null {
  const tag = /^<svg [^>]*>/.exec(svg);
  const width = tag && / width="([\d.]+)"/.exec(tag[0]);
  const height = tag && / height="([\d.]+)"/.exec(tag[0]);
  return width && height && Number(width[1]) > 0 && Number(height[1]) > 0 ? { width: Number(width[1]), height: Number(height[1]) } : null;
}

/** The same drawing moved, scaled or turned inside a page of another size. */
export function redrawn(svg: string, m: Matrix, size: Size): string {
  const [a, c, e] = m[0].map(tidy);
  const [b, d, f] = m[1].map(tidy);
  const width = tidy(size.width);
  const height = tidy(size.height);
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  const body = svg.replace(/^<svg [^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0 ? `${head}${body}</svg>` : `${head}<g transform="matrix(${[a, b, c, d, e, f].join(' ')})">${body}</g></svg>`;
}
