// The isometric panel's live picture: the selected layer, or an example, sheared onto the chosen plane, with its side
// faces when extruded, and the box made of three layers. It uses the same matrices and faces as the tool itself, so angle and depth read true.
import { hexToRgb, rgbToHex } from '@ofp/shared';
import { f, type Point } from '../lib/geometry';
import { PLAIN, SHADOW, applyMatrix, boxFaces, cover, extrudeFaces, faceCorners, planeMatrix, roundSides, sideColour, spread, type Box, type Face, type Matrix2, type Plane, type Rounding } from '../lib/iso';

/** The example layer, in the layer's own px. */
export const EXAMPLE = { w: 240, h: 150 };

// Blocks inside the example layer, so it reads as a card and the shear is easy to see.
const DETAILS = [
  [16, 16, 208, 22],
  [16, 54, 100, 80],
  [128, 54, 96, 36],
  [128, 98, 96, 36],
];

interface Shape {
  pts: Point[];
  style: string;
}

export function slabShapes(plane: Plane, angle: number, extrude: boolean, depth: number): Shape[] {
  const m = planeMatrix(plane, angle);
  const quad = (x: number, y: number, w: number, h: number): Point[] => [
    applyMatrix(m, { x, y }),
    applyMatrix(m, { x: x + w, y }),
    applyMatrix(m, { x: x + w, y: y + h }),
    applyMatrix(m, { x, y: y + h }),
  ];
  const shapes: Shape[] = [];
  if (extrude) {
    // The side faces take a darker shade of the layer, by the same factors the tool uses on the canvas.
    for (const face of extrudeFaces(plane, EXAMPLE.w, EXAMPLE.h, Math.max(1, depth), angle)) {
      shapes.push({ pts: faceCorners(face), style: `fill:var(--bg-brand);filter:brightness(${f(face.shade)})` });
    }
  }
  shapes.push({ pts: quad(0, 0, EXAMPLE.w, EXAMPLE.h), style: 'fill:var(--bg-brand)' });
  for (const d of DETAILS) shapes.push({ pts: quad(d[0], d[1], d[2], d[3]), style: 'fill:var(--text-onbrand);fill-opacity:0.35' });
  return shapes;
}

/** Move and scale points so that they fill a box, at no more than `most` times their size. */
function fitted(pts: Point[], width: number, height: number, most: number): { scale: number; dx: number; dy: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const scale = Math.min(most, width / Math.max(1, x1 - x0), height / Math.max(1, y1 - y0));
  return { scale, dx: (width - (x1 - x0) * scale) / 2 - x0 * scale, dy: (height - (y1 - y0) * scale) / 2 - y0 * scale };
}

const svgOpen = (width: number, height: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;

/** The shapes fitted into a box. It is drawn at half size, or smaller when a deep extrusion needs the room. */
export function slabPreview(plane: Plane, angle: number, extrude: boolean, depth: number, width = 312, height = 144): string {
  const shapes = slabShapes(plane, angle, extrude, depth);
  const pts = shapes.reduce<Point[]>((all, s) => all.concat(s.pts), []);
  const { scale, dx, dy } = fitted(pts, width, height, 0.5);
  const polygons = shapes.map((s) => `<polygon points="${s.pts.map((p) => `${f(p.x * scale + dx)},${f(p.y * scale + dy)}`).join(' ')}" style="${s.style}"/>`);
  return `${svgOpen(width, height)}${polygons.join('')}</svg>`;
}

/** One of the person's own layers, as the preview needs it. */
export interface ShownLayer {
  w: number;
  h: number;
  /** Address of its picture, or '' when there is none. */
  uri: string;
  fill: string | null;
  /** How the layer is turned in the picture. */
  lean?: Matrix2 | null;
  round?: Rounding | null;
}

const precise = (v: number) => Math.round(v * 1e5) / 1e5;

/** The picture of a turned layer, turned back and covering a face. */
function upright(layer: ShownLayer, lean: Matrix2, face: Face): string {
  const box = spread(lean, layer.w, layer.h);
  const fit = cover(layer, face);
  const det = (lean[0][0] * lean[1][1] - lean[0][1] * lean[1][0]) / fit.scale;
  const back = [lean[1][1] / det, -lean[1][0] / det, -lean[0][1] / det, lean[0][0] / det, fit.x, fit.y].map(precise).join(' ');
  // An inner drawing cuts off what runs over the face.
  return `<svg width="${f(face.w)}" height="${f(face.h)}"><g transform="matrix(${back})"><image x="${f(box.x)}" y="${f(box.y)}" width="${f(box.w)}" height="${f(box.h)}" href="${layer.uri}" preserveAspectRatio="none"/></g></svg>`;
}

/** A rectangle lying on a face, with a layer's picture covering it. */
function skin(face: Face, layer: ShownLayer, plain: string, shadow = 0): string {
  const m = face.matrix;
  const at = `matrix(${[m[0][0], m[1][0], m[0][1], m[1][1], face.origin.x, face.origin.y].map(precise).join(' ')})`;
  const box = `width="${f(face.w)}" height="${f(face.h)}"`;
  const picture = layer.uri && layer.lean ? upright(layer, layer.lean, face) : layer.uri ? `<image ${box} href="${layer.uri}" preserveAspectRatio="xMidYMid slice"/>` : `<rect ${box} fill="${layer.fill || plain}"/>`;
  return `<g transform="${at}">${picture}${shadow > 0 ? `<rect ${box} fill="#000000" fill-opacity="${f(shadow)}"/>` : ''}</g>`;
}

function scene(pts: Point[], drawing: string, width: number, height: number): string {
  // Small layers are enlarged a little, so they can be seen, but not so far that they look like something else.
  const { scale, dx, dy } = fitted(pts, width, height, 2);
  return `${svgOpen(width, height)}<g transform="translate(${f(dx)} ${f(dy)}) scale(${Math.round(scale * 1e5) / 1e5})">${drawing}</g></svg>`;
}

/** The selected layer itself on the plane, with side faces in the colours they will have. */
export function layerPreview(layer: ShownLayer, plane: Plane, angle: number, extrude: boolean, depth: number, sides: string | null, width: number, height: number): string {
  const front: Face = { name: 'Layer', w: layer.w, h: layer.h, matrix: planeMatrix(plane, angle), origin: { x: 0, y: 0 }, shade: 1 };
  const colour = hexToRgb(layer.fill || '') || PLAIN;
  const deep = Math.max(1, depth);
  const paintOf = (side: { shade: number }) => rgbToHex(sideColour(side, colour, sides ? hexToRgb(sides) : null));
  let pts = faceCorners(front);
  let drawing = '';
  if (extrude && layer.round) {
    for (const side of roundSides(plane, layer.w, layer.h, layer.round, deep, angle)) {
      pts = pts.concat(side.hull);
      drawing += `<path d="${side.d}" fill="${paintOf(side)}"/>`;
    }
  } else if (extrude) {
    for (const face of extrudeFaces(plane, layer.w, layer.h, deep, angle)) {
      pts = pts.concat(faceCorners(face));
      drawing += skin(face, { w: layer.w, h: layer.h, uri: '', fill: paintOf(face) }, '');
    }
  }
  return scene(pts, drawing + skin(front, layer, rgbToHex(PLAIN)), width, height);
}

/** A layer with round corners gets square ones on a box, so its own colour goes under them. An ellipse stays as it is. */
function boxSkin(face: Face, layer: ShownLayer, shadow: number): string {
  const ellipse = !!layer.round && layer.round.every(([x, y]) => Math.abs(x - layer.w / 2) < 0.01 && Math.abs(y - layer.h / 2) < 0.01);
  const under = layer.uri && layer.fill && layer.round && !ellipse ? skin(face, { ...layer, uri: '' }, '') : '';
  return under + skin(face, layer, rgbToHex(PLAIN), shadow);
}

/** Three layers on a box: top, left and right. */
export function boxPreview(layers: ReadonlyArray<ShownLayer>, box: Box, angle: number, shadow: boolean, width: number, height: number): string {
  const faces = boxFaces(box, angle);
  const pts = faces.reduce<Point[]>((all, face) => all.concat(faceCorners(face)), []);
  return scene(pts, faces.map((face, i) => boxSkin(face, layers[i], shadow ? SHADOW[face.name] : 0)).join(''), width, height);
}

/** The box before anything is selected: three plain faces in the panel's own colours. */
export function plainBox(angle: number, width: number, height: number): string {
  const faces = boxFaces({ w: 150, d: 150, h: 150 }, angle);
  const pts = faces.reduce<Point[]>((all, face) => all.concat(faceCorners(face)), []);
  const { scale, dx, dy } = fitted(pts, width, height, 1);
  const polygons = faces.map(
    (face) =>
      `<polygon points="${faceCorners(face)
        .map((p) => `${f(p.x * scale + dx)},${f(p.y * scale + dy)}`)
        .join(' ')}" style="fill:var(--bg-brand);filter:brightness(${f(1 - SHADOW[face.name])})"/>`,
  );
  return `${svgOpen(width, height)}${polygons.join('')}</svg>`;
}
