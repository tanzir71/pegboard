// Finds a Montro icon by its name, by the name another library uses, or by the job it does.
// The same ranking as Montro's own site and command line. It runs in the panel, so what is typed is sent nowhere.

export interface SearchRow {
  name: string;
  tags: string[];
  /** What the icon is for, in a sentence. */
  use: string;
  /** Its name in other libraries. */
  aliases: string[];
  /** The closest thing other libraries have. */
  nearest: string[];
  category: string;
  /** Made from another icon and a badge or a frame. */
  made: boolean;
}

interface Entry {
  row: SearchRow;
  order: number;
  name: string;
  parts: string[];
  tags: string[];
  aliases: string[];
  nearest: string[];
  use: string[];
  category: string[];
  local: boolean;
}

export type SearchIndex = ReadonlyArray<Entry>;

const STOP = new Set('a an and are as at be by do for from how i icon icons in into is it its me my of on or our over someone something symbol that the their them then this to up use want when which with you your'.split(' '));
const SAME: Record<string, string> = {
  transfer: 'hand', pass: 'hand', give: 'hand', bot: 'agent', robot: 'agent', assistant: 'agent', chip: 'processor', cpu: 'processor', delete: 'trash', bin: 'trash', remove: 'trash',
  cog: 'settings', gear: 'settings', magnifier: 'search', envelope: 'mail', email: 'mail', picture: 'image', photo: 'image', sparkle: 'generate', sparkles: 'generate', money: 'banknote',
};

const fold = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
const stem = (w: string): string => (/^[a-z]{5,}$/.test(w) ? w.replace(/(ing|ers|er|ed|es|s)$/, '') : /^[a-z]{4}$/.test(w) ? w.replace(/s$/, '') : w);
const words = (s: string): string[] => fold(s).split(/[^\p{L}\p{M}\p{N}+]+/u).filter(Boolean);

const isList = (v: unknown): v is unknown[] => Array.isArray(v);
const texts = (v: unknown): string[] => (isList(v) ? v.filter((t): t is string => typeof t === 'string') : []);
/** { lucide: ["gear"], tabler: ["cog"] } as one list. */
const flatNames = (v: unknown): string[] => (typeof v === 'object' && v !== null && !isList(v) ? Object.values(v).reduce<string[]>((out, list) => out.concat(texts(list)), []) : []);

/** Reads Montro's word list: rows of [name, tags, use, aliases, nearest] with empty ends left off. */
export function readWords(json: unknown, home: (name: string) => { category: string; made: boolean } | null): SearchRow[] {
  if (!isList(json)) throw new Error('Montro sent an answer this plugin cannot read.');
  const rows: SearchRow[] = [];
  for (const raw of json) {
    if (!isList(raw) || typeof raw[0] !== 'string') continue;
    const at = home(raw[0]);
    if (at) rows.push({ name: raw[0], tags: texts(raw[1]), use: typeof raw[2] === 'string' ? raw[2] : '', aliases: flatNames(raw[3]), nearest: flatNames(raw[4]), category: at.category, made: at.made });
  }
  return rows;
}

export function prepareSearch(rows: ReadonlyArray<SearchRow>): SearchIndex {
  return rows.map((row, order) => ({
    row,
    order,
    name: fold(row.name),
    parts: words(row.name),
    tags: row.tags.map(fold),
    aliases: row.aliases.map(fold),
    nearest: row.nearest.map(fold),
    use: words(row.use).map(stem),
    category: words(row.category).map(stem),
    local: row.name.indexOf('_') !== -1,
  }));
}

/** How well one typed word fits an icon, from its own name down to a piece of it. */
function wordScore(x: Entry, w: string): number {
  const k = stem(w);
  const alt = SAME[w] || SAME[k];
  if (x.parts.some((p) => p === w || stem(p) === k)) return 60;
  if (x.tags.some((t) => t === w || stem(t) === k)) return 46;
  if (x.use.indexOf(k) !== -1) return 44;
  if (alt && (x.parts.indexOf(alt) !== -1 || x.use.indexOf(alt) !== -1)) return 40;
  if (w.length > 2 && x.parts.some((p) => p.indexOf(w) === 0)) return 34;
  if (w.length > 2 && x.tags.some((t) => t.indexOf(w) === 0)) return 24;
  if (x.aliases.some((a) => a.split('-').indexOf(w) !== -1)) return 22;
  if (x.category.indexOf(k) !== -1) return 14;
  return w.length > 3 && x.name.indexOf(w) !== -1 ? 10 : 0;
}

export interface Matches {
  /** Drawn icons, and made ones asked for by name. Best first. */
  best: string[];
  /** Made icons that fit: the same subjects with a badge or in a frame. */
  made: string[];
}

/** Everything that scores at least this share of the best match is worth showing. */
const KEEP = 0.45;

export function searchMontro(index: SearchIndex, query: string, limit = 240): Matches {
  const q = fold(query.trim()).replace(/icon$/, '').trim();
  const slug = words(q).join('-');
  if (slug === '') return { best: [], made: [] };
  const all = words(q);
  const useful = all.filter((w) => !STOP.has(w));
  const terms = useful.length > 0 ? useful : all;
  const found: Array<{ x: Entry; score: number; exact: boolean }> = [];
  for (const x of index) {
    const { made } = x.row;
    let score = 0;
    let exact = false;
    if (x.name === slug || x.name.replace(/[_-]/g, '') === slug.replace(/-/g, '')) {
      score = 1000;
      exact = true;
    } else if (x.aliases.indexOf(slug) !== -1) {
      score = 820;
      exact = true;
    } else if (x.tags.indexOf(q) !== -1) {
      score = made && !x.local ? 300 : 640;
      exact = !made || x.local;
    } else if (x.nearest.indexOf(slug) !== -1) score = 560;
    else if (x.name.indexOf(slug) === 0) score = 500 - Math.min(80, x.name.length - slug.length);

    let hit = 0;
    let sum = 0;
    for (const w of terms) {
      const b = wordScore(x, w);
      if (b > 0) hit++;
      sum += b;
    }
    if (hit > 0) {
      const share = hit / terms.length;
      if (share < 0.25 && score === 0) continue;
      score += sum * share * (hit === terms.length ? 1.5 : 1);
    }
    if (score === 0) continue;
    if (made && !exact) score *= 0.72;
    if (x.local && !exact) score *= 0.8;
    found.push({ x, score, exact });
  }
  found.sort((a, b) => b.score - a.score || a.x.name.length - b.x.name.length || a.x.order - b.x.order);
  const floor = found.length > 0 ? found[0].score * KEEP : 0;
  const isBest = (f: (typeof found)[number]) => !f.x.row.made || f.exact;
  const pick = (list: typeof found) => list.slice(0, limit).map((f) => f.x.row.name);
  return {
    best: pick(found.filter((f) => isBest(f) && f.score >= floor)),
    // Marked down for being made, so they are measured against a lower bar.
    made: pick(found.filter((f) => !isBest(f) && f.score >= floor * 0.72)),
  };
}
