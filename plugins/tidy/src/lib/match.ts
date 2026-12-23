// Finds frames that are the same design with other content, and says how sure it is. Works on plain snapshots.

export interface Shape {
  id: string;
  name: string;
  type: string;
  /** Place inside the parent, and size. */
  x: number;
  y: number;
  w: number;
  h: number;
  kids: Shape[];
}

/** Frames and groups can stand in for each other. Everything else only matches its own type. */
export const kindOf = (type: string): string => (type === 'FRAME' || type === 'GROUP' || type === 'COMPONENT' ? 'box' : type);

export function countLayers(shape: Shape): number {
  let n = 1;
  for (const kid of shape.kids) n += countLayers(kid);
  return n;
}

/** Gives equal numbers to layers with the same structure: the same types in the same order, all the way down. */
export function structures(): (shape: Shape) => number {
  const known = new Map<string, number>();
  const read = (shape: Shape): number => {
    const key = `${kindOf(shape.type)}(${shape.kids.map(read).join(',')})`;
    let id = known.get(key);
    if (id === undefined) {
      id = known.size;
      known.set(key, id);
    }
    return id;
  };
  return read;
}

/** "Card 3", "Card copy" and "Card copy 12" are all "Card". */
export function baseName(name: string): string {
  const base = name.replace(/(\s+copy)?\s*\d*$/i, '').trim();
  return base === '' ? name.trim() : base;
}

export interface Alignment<A extends Shape = Shape, B extends Shape = Shape> {
  /** Layers that stand for each other, parents before children, the two roots first. */
  pairs: Array<{ a: A; b: B; path: number[] }>;
  /** Layers only the first has. The outermost ones: what is inside them is missing with them. */
  missing: Array<{ a: A; path: number[] }>;
  /** Layers only the second has. */
  extra: B[];
}

const MAX_KIDS = 250;

function likeness(a: Shape, b: Shape): number {
  if (kindOf(a.type) !== kindOf(b.type)) return 0;
  let score = 1;
  if (a.name === b.name) score += 2;
  else if (baseName(a.name) === baseName(b.name)) score += 1.5;
  const w = Math.max(a.w, b.w);
  const h = Math.max(a.h, b.h);
  score += (w > 0 ? Math.min(a.w, b.w) / w : 1) * 0.4 + (h > 0 ? Math.min(a.h, b.h) / h : 1) * 0.4;
  if (a.kids.length === b.kids.length) score += 0.3;
  return score;
}

/** Match two lists of children in order, so that the best matching layers end up together. */
function matchKids(a: ReadonlyArray<Shape>, b: ReadonlyArray<Shape>): Array<[number, number]> {
  if (a.length === b.length && a.every((kid, i) => kindOf(kid.type) === kindOf(b[i].type))) return a.map((_kid, i): [number, number] => [i, i]);
  if (a.length > MAX_KIDS || b.length > MAX_KIDS) {
    const out: Array<[number, number]> = [];
    let j = 0;
    for (let i = 0; i < a.length && j < b.length; i++) if (kindOf(a[i].type) === kindOf(b[j].type)) out.push([i, j++]);
    return out;
  }
  // The classic table for the best common run, weighted by how alike two layers are.
  const best: number[][] = [];
  for (let i = 0; i <= a.length; i++) best.push(new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const like = likeness(a[i], b[j]);
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], like > 0 ? like + best[i + 1][j + 1] : 0);
    }
  }
  const out: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const like = likeness(a[i], b[j]);
    if (like > 0 && best[i][j] === like + best[i + 1][j + 1]) out.push([i++, j++]);
    else if (best[i][j] === best[i + 1][j]) i++;
    else j++;
  }
  return out;
}

export function align<A extends Shape, B extends Shape>(a: A, b: B): Alignment<A, B> {
  const out: Alignment<A, B> = { pairs: [], missing: [], extra: [] };
  const visit = (x: A, y: B, path: number[]): void => {
    out.pairs.push({ a: x, b: y, path });
    const matched = matchKids(x.kids, y.kids);
    const usedA = new Set<number>();
    const usedB = new Set<number>();
    for (const [i, j] of matched) {
      usedA.add(i);
      usedB.add(j);
      visit(x.kids[i] as A, y.kids[j] as B, path.concat(i));
    }
    x.kids.forEach((kid, i) => {
      if (!usedA.has(i)) out.missing.push({ a: kid as A, path: path.concat(i) });
    });
    y.kids.forEach((kid, j) => {
      if (!usedB.has(j)) out.extra.push(kid as B);
    });
  };
  visit(a, b, []);
  return out;
}

const ratio = (a: number, b: number): number => {
  const most = Math.max(a, b);
  return most > 0 ? Math.min(a, b) / most : 1;
};

/** How likely two layers are the same design, 0 to 1: their structure, size, layer names and layout. */
export function sureness(a: Shape, b: Shape, alignment: Alignment = align(a, b)): number {
  if (kindOf(a.type) !== kindOf(b.type)) return 0;
  const { pairs, missing, extra } = alignment;
  let unmatched = 0;
  for (const m of missing) unmatched += countLayers(m.a);
  for (const e of extra) unmatched += countLayers(e);
  const structure = (2 * pairs.length) / (2 * pairs.length + unmatched);
  let named = 0;
  let placed = 0;
  for (const pair of pairs) {
    if (baseName(pair.a.name) === baseName(pair.b.name)) named++;
  }
  const inner = pairs.slice(1);
  for (const pair of inner) {
    const dx = Math.abs(pair.a.x - pair.b.x) / Math.max(a.w, b.w, 1);
    const dy = Math.abs(pair.a.y - pair.b.y) / Math.max(a.h, b.h, 1);
    placed += 1 - Math.min(1, (dx + dy) * 2);
  }
  const size = (ratio(a.w, b.w) + ratio(a.h, b.h)) / 2;
  return structure * 0.4 + size * 0.25 + (named / pairs.length) * 0.2 + (inner.length > 0 ? placed / inner.length : size) * 0.15;
}

export interface Candidate {
  shape: Shape;
  /** Ids of the layers around it, the outermost first. */
  parents: string[];
}

export interface FoundSet {
  /** The most complete one, the first when they are equal. */
  main: Shape;
  members: Array<{ shape: Shape; sure: number }>;
  layers: number;
  /** Main layer of a set these sit inside of, when they do. */
  within: string | null;
}

const JOIN = 0.66;
/** With one or two layers there is little to go by, so more of it has to agree. */
const JOIN_SMALL = 0.8;
const FUZZY = 0.72;
const MAX_CLUSTERS = 60;

/** Sets of two or more similar layers, the ones that save most work first. */
export function findSets(candidates: ReadonlyArray<Candidate>): FoundSet[] {
  const structureOf = structures();
  interface Cluster {
    lead: Candidate;
    size: number;
    all: Candidate[];
  }
  const buckets = new Map<number, Cluster[]>();
  for (const candidate of candidates) {
    const key = structureOf(candidate.shape);
    const size = countLayers(candidate.shape);
    let clusters = buckets.get(key);
    if (!clusters) {
      clusters = [];
      buckets.set(key, clusters);
    }
    let home: Cluster | null = null;
    let most = size <= 2 ? JOIN_SMALL : JOIN;
    for (const cluster of clusters) {
      const sure = sureness(cluster.lead.shape, candidate.shape);
      if (sure >= most) {
        most = sure;
        home = cluster;
      }
    }
    if (home) home.all.push(candidate);
    else if (clusters.length < MAX_CLUSTERS) clusters.push({ lead: candidate, size, all: [candidate] });
  }

  // A card with one line more or less is still that card: small differences in structure join the larger group.
  const every: Cluster[] = [];
  buckets.forEach((clusters) => {
    for (const cluster of clusters) if (cluster.size > 2) every.push(cluster);
  });
  every.sort((a, b) => b.all.length - a.all.length || b.size - a.size);
  const gone = new Set<Cluster>();
  let budget = 60000;
  for (let i = 0; i < every.length && budget > 0; i++) {
    const big = every[i];
    if (gone.has(big)) continue;
    for (let j = i + 1; j < every.length && budget > 0; j++) {
      const small = every[j];
      budget--;
      if (gone.has(small) || Math.abs(small.size - big.size) > Math.max(2, big.size * 0.3)) continue;
      const a = big.lead.shape;
      const b = small.lead.shape;
      if (ratio(a.w, b.w) < 0.6 || ratio(a.h, b.h) < 0.6) continue;
      // A layer and something inside it can never become the same component.
      if (big.lead.parents.indexOf(b.id) !== -1 || small.lead.parents.indexOf(a.id) !== -1) continue;
      budget -= 20;
      if (sureness(a, b) < FUZZY) continue;
      big.all = big.all.concat(small.all);
      gone.add(small);
    }
  }

  const sets: Array<FoundSet & { all: Candidate[] }> = [];
  const add = (cluster: Cluster): void => {
    // Nothing can be replaced inside a layer that is replaced itself, so the outer one of two stays.
    const ids = new Set<string>(cluster.all.map((c) => c.shape.id));
    const all = cluster.all.filter((c) => !c.parents.some((id) => ids.has(id)));
    if (all.length < 2) return;
    let main = all[0];
    for (const c of all) if (countLayers(c.shape) > countLayers(main.shape)) main = c;
    sets.push({ main: main.shape, members: all.map((c) => ({ shape: c.shape, sure: c === main ? 1 : sureness(main.shape, c.shape) })), layers: countLayers(main.shape), within: null, all });
  };
  for (const cluster of every) if (!gone.has(cluster)) add(cluster);
  buckets.forEach((clusters) => {
    for (const cluster of clusters) if (cluster.size <= 2 && cluster.size > 1) add(cluster);
  });
  sets.sort((a, b) => b.members.length * b.layers - a.members.length * a.layers);

  // A part that occurs once in every card comes along with the card. A part that occurs more often is a find of its own.
  const owner = new Map<string, number>();
  sets.forEach((set, i) => {
    for (const member of set.members) owner.set(member.shape.id, i);
  });
  return sets
    .filter((set, i) => {
      const holders: Record<number, Set<string>> = {};
      for (const c of set.all) {
        for (const id of c.parents) {
          const at = owner.get(id);
          if (at === undefined || at === i) continue;
          (holders[at] || (holders[at] = new Set<string>())).add(id);
        }
      }
      for (const key of Object.keys(holders)) {
        const outer = sets[Number(key)];
        const inside = set.all.filter((c) => c.parents.some((id) => holders[Number(key)].has(id))).length;
        if (inside < set.all.length) continue;
        if (set.all.length <= outer.members.length && holders[Number(key)].size === set.all.length) return false;
        set.within = outer.main.name;
      }
      return true;
    })
    .map((set) => ({ main: set.main, members: set.members, layers: set.layers, within: set.within }));
}

const PLAIN = /^(frame|group|rectangle|component|instance|section|auto layout)$/i;

/** A name for the component: the one its members share, unless that is a name nobody chose. */
export function suggestName(names: ReadonlyArray<string>, fallback: string): string {
  const counts: Record<string, number> = {};
  for (const name of names) {
    // "Card / Teams" and "Card / Pricing" share "Card".
    const base = baseName(name);
    counts[base] = (counts[base] || 0) + 1;
  }
  const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || '';
  if (best !== '' && !PLAIN.test(best) && counts[best] > names.length / 2) return best;
  const heads = names.map((name) => name.split('/')[0].trim());
  if (heads[0] && heads.every((head) => head === heads[0]) && !PLAIN.test(baseName(heads[0]))) return heads[0];
  return best !== '' && !PLAIN.test(best) ? best : fallback;
}
