// The shapes a QR code can be drawn in: its modules, and the three corner eyes that scanners look for first.
// Everything is one path per colour, in the same absolute coordinates, so a code stays a handful of vectors.
import { f } from './geometry';

export type ModuleShape = 'square' | 'rounded' | 'tile' | 'dot' | 'diamond' | 'cross' | 'column' | 'row';
/** `modules` draws an eye out of the same shapes as the rest of the code. */
export type EyeFrame = 'modules' | 'square' | 'rounded' | 'circle' | 'leaf' | 'shield';
export type EyeBall = 'modules' | 'square' | 'rounded' | 'circle' | 'diamond' | 'leaf';

type Grid = ReadonlyArray<ReadonlyArray<boolean>>;

/** Runs of dark modules along each row, or along each column. */
function eachRun(modules: Grid, upright: boolean, visit: (line: number, from: number, to: number) => void): void {
  const at = (line: number, i: number) => (upright ? modules[i] && modules[i][line] : modules[line][i]) === true;
  for (let line = 0; line < modules.length; line++) {
    let i = 0;
    while (i < modules.length) {
      if (!at(line, i)) {
        i++;
        continue;
      }
      let end = i;
      while (end < modules.length && at(line, end)) end++;
      visit(line, i, end);
      i = end;
    }
  }
}

/** The outlines of the dark areas as corner points on the grid, clockwise around dark. Areas that only touch at a corner stay apart. */
export function outlines(modules: Grid): Array<Array<[number, number]>> {
  const dark = (row: number, col: number) => row >= 0 && col >= 0 && row < modules.length && modules[row][col] === true;
  const next: Record<string, Array<[number, number]>> = {};
  const add = (x: number, y: number, dx: number, dy: number) => (next[`${x},${y}`] = next[`${x},${y}`] || []).push([dx, dy]);
  for (let row = 0; row < modules.length; row++) {
    for (let col = 0; col < modules[row].length; col++) {
      if (!dark(row, col)) continue;
      if (!dark(row - 1, col)) add(col, row, 1, 0);
      if (!dark(row, col + 1)) add(col + 1, row, 0, 1);
      if (!dark(row + 1, col)) add(col + 1, row + 1, -1, 0);
      if (!dark(row, col - 1)) add(col, row + 1, 0, -1);
    }
  }
  const loops: Array<Array<[number, number]>> = [];
  for (const key of Object.keys(next)) {
    while (next[key].length > 0) {
      const start = key.split(',').map(Number) as [number, number];
      let [x, y] = start;
      let [dx, dy] = next[key].shift() as [number, number];
      const first = [dx, dy];
      const loop: Array<[number, number]> = [];
      for (;;) {
        x += dx;
        y += dy;
        if (x === start[0] && y === start[1] && next[key].length === 0) {
          if (first[0] !== dx || first[1] !== dy) loop.push([x, y]);
          break;
        }
        const ways = next[`${x},${y}`];
        if (!ways || ways.length === 0) break;
        // Two ways on means two areas touch here at a corner. Turning right stays with the area this loop goes around.
        let pick = 0;
        for (let i = 0; i < ways.length; i++) if (ways[i][0] === -dy && ways[i][1] === dx) pick = i;
        const [way] = ways.splice(pick, 1);
        if (way[0] !== dx || way[1] !== dy) loop.push([x, y]);
        [dx, dy] = way;
      }
      if (loop.length > 2) loops.push(loop);
    }
  }
  return loops;
}

/**
 * Every dark module as one path. Squares are merged along each row into runs, so a row of ten dark modules is one
 * rectangle rather than ten, and the whole code becomes a single clean vector.
 */
export function modulesPath(modules: Grid, moduleSize: number, offset: number, shape: ModuleShape): string {
  const parts: string[] = [];
  const m = moduleSize;
  // Every edge is written as an absolute coordinate worked out from its index, so neighbouring runs share the exact
  // same numbers and no hairline can open between them.
  const edge = (index: number) => f(offset + index * m);

  if (shape === 'square') {
    eachRun(modules, false, (row, from, to) => parts.push(`M${edge(from)} ${edge(row)}H${edge(to)}V${edge(row + 1)}H${edge(from)}z`));
    return parts.join('');
  }
  if (shape === 'column' || shape === 'row') {
    const upright = shape === 'column';
    // A bar as wide as 84% of a module, with round ends.
    const r = m * 0.42;
    eachRun(modules, upright, (line, from, to) => {
      const mid = offset + (line + 0.5) * m;
      const a = offset + from * m + (m / 2 - r);
      const b = offset + to * m - (m / 2 - r);
      if (upright) parts.push(`M${f(mid - r)} ${f(a + r)}A${f(r)} ${f(r)} 0 0 1 ${f(mid + r)} ${f(a + r)}V${f(b - r)}A${f(r)} ${f(r)} 0 0 1 ${f(mid - r)} ${f(b - r)}z`);
      else parts.push(`M${f(a + r)} ${f(mid - r)}H${f(b - r)}A${f(r)} ${f(r)} 0 0 1 ${f(b - r)} ${f(mid + r)}H${f(a + r)}A${f(r)} ${f(r)} 0 0 1 ${f(a + r)} ${f(mid - r)}z`);
    });
    return parts.join('');
  }
  if (shape === 'rounded') {
    // Joined modules with every corner of the joined shape rounded, so neighbours flow into each other.
    const r = m / 2;
    for (const loop of outlines(modules)) {
      const n = loop.length;
      let d = '';
      for (let i = 0; i < n; i++) {
        const [px, py] = loop[(i + n - 1) % n];
        const [x, y] = loop[i];
        const [qx, qy] = loop[(i + 1) % n];
        const inX = Math.sign(x - px);
        const inY = Math.sign(y - py);
        const outX = Math.sign(qx - x);
        const outY = Math.sign(qy - y);
        const cx = offset + x * m;
        const cy = offset + y * m;
        const outer = inX * outY - inY * outX > 0;
        d += `${i === 0 ? 'M' : 'L'}${f(cx - inX * r)} ${f(cy - inY * r)}A${f(r)} ${f(r)} 0 0 ${outer ? 1 : 0} ${f(cx + outX * r)} ${f(cy + outY * r)}`;
      }
      parts.push(`${d}z`);
    }
    return parts.join('');
  }
  for (let row = 0; row < modules.length; row++) {
    for (let col = 0; col < modules[row].length; col++) {
      if (!modules[row][col]) continue;
      const cx = offset + (col + 0.5) * m;
      const cy = offset + (row + 0.5) * m;
      if (shape === 'dot') {
        const r = m * 0.45;
        parts.push(`M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(r * 2)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-r * 2)} 0z`);
      } else if (shape === 'diamond') {
        // Slightly larger than its cell, so enough of the cell is dark for a scanner.
        const r = m * 0.58;
        parts.push(`M${f(cx)} ${f(cy - r)}L${f(cx + r)} ${f(cy)}L${f(cx)} ${f(cy + r)}L${f(cx - r)} ${f(cy)}z`);
      } else if (shape === 'cross') {
        const r = m * 0.47;
        const a = m * 0.2;
        parts.push(`M${f(cx - a)} ${f(cy - r)}H${f(cx + a)}V${f(cy - a)}H${f(cx + r)}V${f(cy + a)}H${f(cx + a)}V${f(cy + r)}H${f(cx - a)}V${f(cy + a)}H${f(cx - r)}V${f(cy - a)}H${f(cx - a)}z`);
      } else {
        parts.push(roundBox(cx - m * 0.44, cy - m * 0.44, m * 0.88, [m * 0.24, m * 0.24, m * 0.24, m * 0.24]));
      }
    }
  }
  return parts.join('');
}

/** A square with its own radius at each corner: top left, top right, bottom right, bottom left. `hole` runs it the other way around. */
function roundBox(x: number, y: number, s: number, radii: [number, number, number, number], hole = false): string {
  const [tl, tr, br, bl] = radii;
  const arc = (r: number, sweep: number, px: number, py: number) => (r > 0 ? `A${f(r)} ${f(r)} 0 0 ${sweep} ${f(px)} ${f(py)}` : '');
  if (hole) {
    return `M${f(x + tl)} ${f(y)}${arc(tl, 0, x, y + tl)}V${f(y + s - bl)}${arc(bl, 0, x + bl, y + s)}H${f(x + s - br)}${arc(br, 0, x + s, y + s - br)}V${f(y + tr)}${arc(tr, 0, x + s - tr, y)}z`;
  }
  return `M${f(x + tl)} ${f(y)}H${f(x + s - tr)}${arc(tr, 1, x + s, y + tr)}V${f(y + s - br)}${arc(br, 1, x + s - br, y + s)}H${f(x + bl)}${arc(bl, 1, x, y + s - bl)}V${f(y + tl)}${arc(tl, 1, x + tl, y)}z`;
}

/** Which corner of the code an eye sits in. Shapes with a point aim it at the middle of the code. */
export type EyeCorner = 'top-left' | 'top-right' | 'bottom-left';

/** The four radii of a box, turned so that the odd one out points at the middle of the code. */
function aimed(corner: EyeCorner, round: number, point: number): [number, number, number, number] {
  if (corner === 'top-left') return [round, round, point, round];
  if (corner === 'top-right') return [round, round, round, point];
  return [round, point, round, round];
}

function radiiOf(shape: EyeFrame | EyeBall, corner: EyeCorner, s: number): [number, number, number, number] {
  const all = (r: number): [number, number, number, number] => [r, r, r, r];
  if (shape === 'circle') return all(s / 2);
  if (shape === 'rounded') return all(s * 0.28);
  // A leaf is round at two opposite corners, a shield at all but the one that points inward.
  if (shape === 'leaf') return corner === 'top-left' ? [0, s * 0.42, 0, s * 0.42] : [s * 0.42, 0, s * 0.42, 0];
  if (shape === 'shield') return aimed(corner, s * 0.42, 0);
  return all(0);
}

/** The 7 by 7 ring of an eye. x and y are its top left corner. */
export function eyeFramePath(shape: Exclude<EyeFrame, 'modules'>, x: number, y: number, m: number, corner: EyeCorner): string {
  const outer = radiiOf(shape, corner, m * 7);
  const inner = outer.map((r) => Math.max(0, r - m)) as [number, number, number, number];
  return roundBox(x, y, m * 7, outer) + roundBox(x + m, y + m, m * 5, inner, true);
}

/** The 3 by 3 centre of an eye. x and y are the top left corner of the whole eye. */
export function eyeBallPath(shape: Exclude<EyeBall, 'modules'>, x: number, y: number, m: number, corner: EyeCorner): string {
  if (shape === 'diamond') {
    const c = 3.5 * m;
    const r = 1.95 * m;
    return `M${f(x + c)} ${f(y + c - r)}L${f(x + c + r)} ${f(y + c)}L${f(x + c)} ${f(y + c + r)}L${f(x + c - r)} ${f(y + c)}z`;
  }
  return roundBox(x + 2 * m, y + 2 * m, m * 3, radiiOf(shape, corner, m * 3));
}

/** Where the three eyes sit in a code of `count` modules: row, column and corner. */
export function eyePlaces(count: number): Array<{ row: number; col: number; corner: EyeCorner }> {
  return [
    { row: 0, col: 0, corner: 'top-left' },
    { row: 0, col: count - 7, corner: 'top-right' },
    { row: count - 7, col: 0, corner: 'bottom-left' },
  ];
}
