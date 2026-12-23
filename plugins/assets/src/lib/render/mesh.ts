// Solids for the 3D mockups, built from outlines: a flat shape with a normal at every point, given thickness and a
// shaped edge. Everything a device is made of (body, glass, buttons, keys, lenses) is one of these.
import { cross, direction, dot, normalize, point, sub, type Mat4, type Vec3 } from './math';

/** Floats per vertex: position, normal, texture position, material number. */
export const STRIDE = 9;

export interface Mesh {
  vertices: Float32Array;
  indices: Uint32Array;
}

/** A point on a closed shape in the x-y plane, listed anticlockwise, with the direction that points out of the shape. */
export interface Rim {
  x: number;
  y: number;
  nx: number;
  ny: number;
}
export type Outline = Rim[];

/**
 * A rectangle around the origin with rounded corners (top left, top right, bottom right, bottom left).
 * `smooth` above 2 eases the corner into the straight side the way milled cases do; 2 is a plain arc.
 */
export function roundRect(width: number, height: number, radius: number | [number, number, number, number], steps = 10, smooth = 2): Outline {
  const w = width / 2;
  const h = height / 2;
  const max = Math.min(w, h);
  const r = (typeof radius === 'number' ? [radius, radius, radius, radius] : radius).map((v) => Math.min(max, Math.max(1e-4, v)));
  // Anticlockwise from the right-hand end of the top side: top right, top left, bottom left, bottom right.
  const corners = [
    { cx: w - r[1], cy: h - r[1], r: r[1], from: 0 },
    { cx: -w + r[0], cy: h - r[0], r: r[0], from: 90 },
    { cx: -w + r[3], cy: -h + r[3], r: r[3], from: 180 },
    { cx: w - r[2], cy: -h + r[2], r: r[2], from: 270 },
  ];
  const out: Outline = [];
  for (const c of corners) {
    const n = c.r < 1e-3 ? 1 : steps;
    for (let i = 0; i <= n; i++) {
      const a = ((c.from + (90 * i) / n) * Math.PI) / 180;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      // A superellipse quarter: |x|^s + |y|^s = 1, with its own normal.
      const k = Math.pow(Math.pow(Math.abs(cos), smooth) + Math.pow(Math.abs(sin), smooth), -1 / smooth);
      const px = cos * k;
      const py = sin * k;
      const gx = Math.sign(px) * Math.pow(Math.abs(px), smooth - 1);
      const gy = Math.sign(py) * Math.pow(Math.abs(py), smooth - 1);
      const l = Math.hypot(gx, gy) || 1;
      out.push({ x: c.cx + px * c.r, y: c.cy + py * c.r, nx: gx / l, ny: gy / l });
    }
  }
  return out;
}

export function circle(radius: number, steps = 48): Outline {
  const out: Outline = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    out.push({ x: Math.cos(a) * radius, y: Math.sin(a) * radius, nx: Math.cos(a), ny: Math.sin(a) });
  }
  return out;
}

/** The same shape, `by` smaller on every side (or larger when negative). */
export const inset = (o: Outline, by: number): Outline => o.map((p) => ({ x: p.x - p.nx * by, y: p.y - p.ny * by, nx: p.nx, ny: p.ny }));
export const shift = (o: Outline, dx: number, dy: number): Outline => o.map((p) => ({ x: p.x + dx, y: p.y + dy, nx: p.nx, ny: p.ny }));

export type UvMap = (x: number, y: number) => [number, number];

export interface SlabOptions {
  /** Material numbers. front and back fall back to side. */
  side: number;
  front?: number;
  back?: number;
  /** How far the front and back edges are rounded off. */
  roundFront?: number;
  roundBack?: number;
  /** Rows across a rounded edge. */
  steps?: number;
  /** A straight 45 degree cut instead of a curve. */
  bevel?: boolean;
  /** Texture position of the front face. */
  uv?: UvMap;
  noFront?: boolean;
  noBack?: boolean;
  noSide?: boolean;
}

interface Row {
  inset: number;
  z: number;
  /** The normal, split into its outward and its forward part. */
  out: number;
  up: number;
}

/** The edge of a slab from the front face to the back face, as strips. A new strip starts a hard edge. */
function edgeRows(z0: number, z1: number, options: SlabOptions): Row[][] {
  const half = (z1 - z0) / 2;
  const rf = Math.min(half, Math.max(0, options.roundFront ?? 0));
  const rb = Math.min(half, Math.max(0, options.roundBack ?? 0));
  const steps = Math.max(1, options.steps ?? 5);
  if (options.bevel) {
    const k = Math.SQRT1_2;
    const strips: Row[][] = [];
    if (rf > 0) strips.push([{ inset: rf, z: z1, out: k, up: k }, { inset: 0, z: z1 - rf, out: k, up: k }]);
    strips.push([{ inset: 0, z: z1 - rf, out: 1, up: 0 }, { inset: 0, z: z0 + rb, out: 1, up: 0 }]);
    if (rb > 0) strips.push([{ inset: 0, z: z0 + rb, out: k, up: -k }, { inset: rb, z: z0, out: k, up: -k }]);
    return strips;
  }
  const rows: Row[] = [];
  if (rf > 0) {
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * (Math.PI / 2);
      rows.push({ inset: rf * (1 - Math.sin(a)), z: z1 - rf * (1 - Math.cos(a)), out: Math.sin(a), up: Math.cos(a) });
    }
  } else rows.push({ inset: 0, z: z1, out: 1, up: 0 });
  if (rb > 0) {
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * (Math.PI / 2);
      rows.push({ inset: rb * (1 - Math.cos(a)), z: z0 + rb * (1 - Math.sin(a)), out: Math.cos(a), up: -Math.sin(a) });
    }
  } else rows.push({ inset: 0, z: z0, out: 1, up: 0 });
  return [rows];
}

export class MeshBuilder {
  private data: number[] = [];
  private index: number[] = [];
  private count = 0;

  vertex(m: Mat4 | null, p: Vec3, n: Vec3, u: number, v: number, material: number): number {
    const q = m ? point(m, p) : p;
    const d = m ? normalize(direction(m, n)) : n;
    this.data.push(q[0], q[1], q[2], d[0], d[1], d[2], u, v, material);
    return this.count++;
  }

  triangle(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  /** A flat face over an outline, fanned out from the middle. The shape must be visible whole from its centre. */
  face(m: Mat4 | null, outline: Outline, z: number, material: number, options: { flip?: boolean; uv?: UvMap; centre?: [number, number] } = {}): void {
    const nz = options.flip ? -1 : 1;
    const at = (x: number, y: number) => (options.uv ? options.uv(x, y) : ([0, 0] as [number, number]));
    let [cx, cy] = options.centre || [0, 0];
    if (!options.centre) {
      for (const p of outline) {
        cx += p.x / outline.length;
        cy += p.y / outline.length;
      }
    }
    const [cu, cv] = at(cx, cy);
    const middle = this.vertex(m, [cx, cy, z], [0, 0, nz], cu, cv, material);
    const ring = outline.map((p) => {
      const [u, v] = at(p.x, p.y);
      return this.vertex(m, [p.x, p.y, z], [0, 0, nz], u, v, material);
    });
    for (let i = 0; i < ring.length; i++) {
      const next = ring[(i + 1) % ring.length];
      if (options.flip) this.triangle(middle, next, ring[i]);
      else this.triangle(middle, ring[i], next);
    }
  }

  /** A solid between z0 (back) and z1 (front) with the given outline. */
  slab(m: Mat4 | null, outline: Outline, z0: number, z1: number, options: SlabOptions): void {
    const strips = edgeRows(z0, z1, options);
    const n = outline.length;
    if (!options.noSide) {
      // Distance along the rim, so a material can draw across it (page edges, for example).
      const along: number[] = [0];
      for (let i = 1; i <= n; i++) along.push(along[i - 1] + Math.hypot(outline[i % n].x - outline[i - 1].x, outline[i % n].y - outline[i - 1].y));
      for (const rows of strips) {
        const ids = rows.map((row) => {
          const line: number[] = [];
          for (let i = 0; i <= n; i++) {
            const p = outline[i % n];
            line.push(this.vertex(m, [p.x - p.nx * row.inset, p.y - p.ny * row.inset, row.z], [p.nx * row.out, p.ny * row.out, row.up], along[i], row.z, options.side));
          }
          return line;
        });
        for (let r = 0; r + 1 < ids.length; r++) {
          for (let i = 0; i < n; i++) {
            this.triangle(ids[r][i], ids[r + 1][i], ids[r + 1][i + 1]);
            this.triangle(ids[r][i], ids[r + 1][i + 1], ids[r][i + 1]);
          }
        }
      }
    }
    const first = strips[0][0];
    const last = strips[strips.length - 1];
    if (!options.noFront) this.face(m, inset(outline, first.inset), z1, options.front ?? options.side, { uv: options.uv });
    if (!options.noBack) this.face(m, inset(outline, last[last.length - 1].inset), z0, options.back ?? options.side, { flip: true });
  }

  /** A band with a rounded-rectangle section that follows a path in the y-z plane, for straps. Width may change along it. */
  sweep(m: Mat4 | null, path: ReadonlyArray<{ y: number; z: number; width: number; thick: number }>, material: number): void {
    const rings: number[][] = [];
    const n = path.length;
    for (let i = 0; i < n; i++) {
      const before = path[Math.max(0, i - 1)];
      const after = path[Math.min(n - 1, i + 1)];
      const l = Math.hypot(after.y - before.y, after.z - before.z) || 1;
      const ty = (after.y - before.y) / l;
      const tz = (after.z - before.z) / l;
      const { width, thick, y, z } = path[i];
      const section = roundRect(width, thick, thick * 0.42, 5);
      const ring: number[] = [];
      for (let k = 0; k <= section.length; k++) {
        const p = section[k % section.length];
        // Section x runs across the band, section y along the normal of the path.
        ring.push(this.vertex(m, [p.x, y - tz * p.y, z + ty * p.y], [p.nx, -tz * p.ny, ty * p.ny], k, i, material));
      }
      rings.push(ring);
    }
    const flat = (ring: number[], sign: number, i: number) => {
      const a = path[i];
      const b = path[i === 0 ? 1 : n - 2];
      const l = Math.hypot(b.y - a.y, b.z - a.z) || 1;
      const normal: Vec3 = [0, (a.y - b.y) / l, (a.z - b.z) / l];
      const middle = this.vertex(m, [0, a.y, a.z], normal, 0, 0, material);
      for (let k = 0; k + 1 < ring.length; k++) {
        if (sign > 0) this.triangle(middle, ring[k], ring[k + 1]);
        else this.triangle(middle, ring[k + 1], ring[k]);
      }
    };
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let k = 0; k + 1 < rings[i].length; k++) {
        this.triangle(rings[i][k], rings[i + 1][k + 1], rings[i][k + 1]);
        this.triangle(rings[i][k], rings[i + 1][k], rings[i + 1][k + 1]);
      }
    }
    if (n > 1) {
      flat(rings[0], 1, 0);
      flat(rings[n - 1], -1, n - 1);
    }
  }

  build(): Mesh {
    return { vertices: new Float32Array(this.data), indices: new Uint32Array(this.index) };
  }
}

/** The points of a mesh that stick out furthest in a few hundred directions: enough to frame it in a picture exactly. */
export function hull(mesh: Mesh, directions = 260): Vec3[] {
  const { vertices } = mesh;
  const count = vertices.length / STRIDE;
  if (count === 0) return [];
  const picked = new Set<number>();
  const golden = Math.PI * (3 - Math.sqrt(5));
  // The six axes come first: what stands on the ground must touch it exactly.
  const axes: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (let d = -axes.length; d < directions; d++) {
    const axis = d < 0 ? axes[d + axes.length] : null;
    const y = axis ? axis[1] : 1 - (2 * (d + 0.5)) / directions;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const dx = axis ? axis[0] : Math.cos(golden * d) * r;
    const dz = axis ? axis[2] : Math.sin(golden * d) * r;
    let best = 0;
    let far = -Infinity;
    for (let i = 0; i < count; i++) {
      const o = i * STRIDE;
      const v = vertices[o] * dx + vertices[o + 1] * y + vertices[o + 2] * dz;
      if (v > far) {
        far = v;
        best = i;
      }
    }
    picked.add(best);
  }
  return Array.from(picked, (i) => [vertices[i * STRIDE], vertices[i * STRIDE + 1], vertices[i * STRIDE + 2]] as Vec3);
}

/** How many triangles face against their own normals. A sound mesh has none; the tests hold every device to that. */
export function flippedTriangles(mesh: Mesh): number {
  const { vertices: v, indices } = mesh;
  const at = (i: number, o: number): Vec3 => [v[i * STRIDE + o], v[i * STRIDE + o + 1], v[i * STRIDE + o + 2]];
  let flipped = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
    const face = cross(sub(at(b, 0), at(a, 0)), sub(at(c, 0), at(a, 0)));
    // Slivers have no direction worth checking.
    if (dot(face, face) < 1e-12) continue;
    const mean: Vec3 = [at(a, 3)[0] + at(b, 3)[0] + at(c, 3)[0], at(a, 3)[1] + at(b, 3)[1] + at(c, 3)[1], at(a, 3)[2] + at(b, 3)[2] + at(c, 3)[2]];
    if (dot(normalize(face), normalize(mean)) < -0.05) flipped++;
  }
  return flipped;
}
