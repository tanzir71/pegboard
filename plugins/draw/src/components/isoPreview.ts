// The isometric panel's live picture: an example layer sheared onto the chosen plane, with its side faces when
// extruded. It uses the same matrices and faces as the tool itself, so angle and depth read true.
import { f, type Point } from '../lib/geometry';
import { applyMatrix, extrudeFaces, faceCorners, planeMatrix, type Plane } from '../lib/iso';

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

/** The shapes fitted into a box. It is drawn at half size, or smaller when a deep extrusion needs the room. */
export function slabPreview(plane: Plane, angle: number, extrude: boolean, depth: number, width = 312, height = 144): string {
  const shapes = slabShapes(plane, angle, extrude, depth);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of shapes) {
    for (const p of s.pts) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  }
  const scale = Math.min(0.5, width / (x1 - x0), height / (y1 - y0));
  const dx = (width - (x1 - x0) * scale) / 2 - x0 * scale;
  const dy = (height - (y1 - y0) * scale) / 2 - y0 * scale;
  const polygons = shapes.map((s) => `<polygon points="${s.pts.map((p) => `${f(p.x * scale + dx)},${f(p.y * scale + dy)}`).join(' ')}" style="${s.style}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${polygons.join('')}</svg>`;
}
