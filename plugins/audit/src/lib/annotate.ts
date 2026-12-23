// Accessibility notes without Figma: a first guess at landmarks, headings and pictures, the checks on them,
// how they are stored on a layer, and how they read as Markdown and as HTML.
import { escapeHtml, num } from '@ofp/shared';
import { readingOrder } from './order';
import { nameWords } from './targets';

export type Landmark = 'banner' | 'navigation' | 'main' | 'complementary' | 'contentinfo' | 'search' | 'form' | 'region';
export type NoteKind = 'landmark' | 'heading' | 'image';

export interface LandmarkInfo {
  value: Landmark;
  label: string;
  /** The element that has this role without being told. */
  tag: string;
  hint: string;
}

export const LANDMARKS: ReadonlyArray<LandmarkInfo> = [
  { value: 'banner', label: 'Banner', tag: 'header', hint: 'The page header, once per page' },
  { value: 'navigation', label: 'Navigation', tag: 'nav', hint: 'A set of links' },
  { value: 'main', label: 'Main', tag: 'main', hint: 'What the page is about, once per page' },
  { value: 'complementary', label: 'Complementary', tag: 'aside', hint: 'Related, and makes sense on its own' },
  { value: 'contentinfo', label: 'Content info', tag: 'footer', hint: 'The page footer, once per page' },
  { value: 'search', label: 'Search', tag: 'search', hint: 'The search box and its filters' },
  { value: 'form', label: 'Form', tag: 'form', hint: 'Needs a name' },
  { value: 'region', label: 'Region', tag: 'section', hint: 'Anything else worth jumping to. Needs a name' },
];
export const landmarkInfo = (role: Landmark): LandmarkInfo => LANDMARKS.find((l) => l.value === role) as LandmarkInfo;

export interface LandmarkNote {
  role: Landmark;
  label: string;
}
export interface HeadingNote {
  level: number;
}
export interface ImageNote {
  alt: string;
  decorative: boolean;
}

/** What a layer remembers. A missing kind means nobody has decided; null means "this is not one". */
export interface LayerNotes {
  landmark?: LandmarkNote | null;
  heading?: HeadingNote | null;
  image?: ImageNote | null;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Read back what a layer stored. Anything damaged counts as undecided. */
export function parseNotes(raw: string): LayerNotes {
  const out: LayerNotes = {};
  if (!raw) return out;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (_e) {
    return out;
  }
  if (!data || typeof data !== 'object') return out;
  const bag = data as Record<string, Record<string, unknown> | null | undefined>;
  if (bag.landmark === null) out.landmark = null;
  else if (bag.landmark && LANDMARKS.some((l) => l.value === (bag.landmark as Record<string, unknown>).role)) out.landmark = { role: bag.landmark.role as Landmark, label: str(bag.landmark.label) };
  if (bag.heading === null) out.heading = null;
  else if (bag.heading && typeof bag.heading.level === 'number' && bag.heading.level >= 1 && bag.heading.level <= 6) out.heading = { level: Math.round(bag.heading.level) };
  if (bag.image === null) out.image = null;
  else if (bag.image && typeof bag.image === 'object') out.image = { alt: str(bag.image.alt), decorative: bag.image.decorative === true };
  return out;
}

export function formatNotes(notes: LayerNotes): string {
  return notes.landmark === undefined && notes.heading === undefined && notes.image === undefined ? '' : JSON.stringify(notes);
}

// ---------- What the sandbox reads ----------

/** The facts about one visible layer that a guess needs. Positions are relative to the frame. */
export interface LayerFact {
  id: string;
  name: string;
  path: string;
  /** 1 for a direct child of the frame. */
  depth: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** A frame, group, component or instance that can be a landmark. */
  box?: boolean;
  /** Set for text layers. */
  text?: string;
  size?: number;
  weight?: number;
  styleName?: string;
  /** Text inside a button, link or field. */
  inControl?: boolean;
  /** Shows a picture: an image fill, or a drawing with no text in it. */
  picture?: boolean;
  /** The picture has other content on top of it. */
  backdrop?: boolean;
  notes: LayerNotes;
}

interface Base {
  id: string;
  name: string;
  path: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Not confirmed by a person yet. */
  guess: boolean;
  /** What the guess rests on: "Named header", "32 px, the largest text". */
  why: string;
}
export type LandmarkItem = Base & LandmarkNote & { kind: 'landmark' };
export type HeadingItem = Base & HeadingNote & { kind: 'heading'; text: string };
export type ImageItem = Base & ImageNote & { kind: 'image' };
export type NoteItem = LandmarkItem | HeadingItem | ImageItem;

export interface Notes {
  landmarks: LandmarkItem[];
  headings: HeadingItem[];
  images: ImageItem[];
}

const base = (f: LayerFact, guess: boolean, why: string): Base => ({ id: f.id, name: f.name, path: f.path, x: f.x, y: f.y, width: f.width, height: f.height, guess, why });

// ---------- Landmarks ----------

// Phrases before words, and the more telling role first: "search form" is a search, "nav bar" is navigation.
const ROLE_NAMES: ReadonlyArray<[Landmark, ReadonlyArray<string>]> = [
  ['search', ['search bar', 'search form', 'search box', 'search']],
  ['navigation', ['nav bar', 'navbar', 'nav', 'navigation', 'menu bar', 'main menu', 'side menu', 'tab bar', 'breadcrumb', 'breadcrumbs', 'pagination']],
  ['banner', ['header', 'masthead', 'top bar', 'topbar', 'app bar', 'title bar']],
  ['contentinfo', ['footer']],
  ['complementary', ['aside', 'sidebar', 'side bar', 'side panel', 'related']],
  ['main', ['main', 'main content', 'page content', 'body', 'content']],
  ['form', ['form', 'sign in', 'sign up', 'log in', 'login', 'register', 'checkout form']],
  ['region', ['section', 'hero']],
];
// A word that makes it one control or picture rather than an area: "Search icon", "Menu button".
const NOT_AN_AREA = ['icon', 'button', 'btn', 'link', 'item', 'label', 'title', 'text', 'logo', 'image', 'field', 'input', 'cell'];

function roleFromName(name: string): { role: Landmark; term: string } | null {
  const tokens = nameWords(name);
  if (tokens.some((t) => NOT_AN_AREA.indexOf(t) !== -1)) return null;
  const flat = ` ${tokens.join(' ')} `;
  for (const [role, terms] of ROLE_NAMES) for (const term of terms) if (flat.indexOf(` ${term} `) !== -1) return { role, term };
  return null;
}

/** Landmarks sit near the top of the tree. Deeper than this a "header" is a card's header. */
const LANDMARK_DEPTH = 4;
const ONCE: ReadonlyArray<Landmark> = ['banner', 'main', 'contentinfo', 'search'];

function guessLandmarks(facts: ReadonlyArray<LayerFact>, frame: { width: number; height: number }, headings: ReadonlyArray<HeadingItem>): LandmarkItem[] {
  const out: LandmarkItem[] = [];
  const taken = new Set<Landmark>();
  const boxes = facts.filter((f) => f.box);
  for (const f of boxes) {
    if (!f.notes.landmark) continue;
    out.push({ ...base(f, false, ''), kind: 'landmark', role: f.notes.landmark.role, label: f.notes.landmark.label });
    taken.add(f.notes.landmark.role);
  }
  const open = boxes.filter((f) => f.notes.landmark === undefined && f.depth <= LANDMARK_DEPTH);
  const used = new Set<string>();
  const add = (f: LayerFact, role: Landmark, why: string) => {
    used.add(f.id);
    taken.add(role);
    // A region or a form has to be named. Its first heading is the usual name.
    const inside = role === 'region' || role === 'form' ? headings.find((h) => h.x >= f.x - 1 && h.y >= f.y - 1 && h.x + h.width <= f.x + f.width + 1 && h.y + h.height <= f.y + f.height + 1) : undefined;
    out.push({ ...base(f, true, why), kind: 'landmark', role, label: inside ? inside.text : '' });
  };
  const wide = (f: LayerFact) => f.width >= frame.width * 0.75;

  for (const f of open) {
    const named = roleFromName(f.name);
    if (!named) continue;
    if (ONCE.indexOf(named.role) !== -1 && taken.has(named.role)) continue;
    // The header of a card is not the header of the page.
    if ((named.role === 'banner' || named.role === 'contentinfo') && !(f.depth <= 2 && wide(f))) continue;
    if (named.role === 'main' && f.height < frame.height * 0.3) continue;
    // Regions are for the large parts of a page. More of them than that and nobody uses them.
    if (named.role === 'region' && !(f.depth <= 3 && f.height >= 80 && wide(f))) continue;
    add(f, named.role, `Named ${named.term}`);
  }

  // Nothing named: the place on the screen still says something about the outermost layers.
  const outer = open.filter((f) => f.depth === 1 && !used.has(f.id));
  if (!taken.has('banner')) {
    const top = outer.find((f) => wide(f) && f.y <= frame.height * 0.02 && f.height <= Math.max(120, frame.height * 0.14) && f.height < frame.height * 0.3);
    if (top) add(top, 'banner', 'A wide strip at the top');
  }
  if (!taken.has('contentinfo')) {
    const bottom = outer.find((f) => !used.has(f.id) && wide(f) && f.y + f.height >= frame.height * 0.98 && f.y > frame.height * 0.6 && f.height < frame.height * 0.3);
    if (bottom) add(bottom, 'contentinfo', 'A wide strip at the bottom');
  }
  if (!taken.has('main')) {
    let largest: LayerFact | null = null;
    for (const f of outer) if (!used.has(f.id) && (!largest || f.width * f.height > largest.width * largest.height)) largest = f;
    if (largest && largest.width * largest.height >= frame.width * frame.height * 0.3) add(largest, 'main', 'The largest area');
  }
  return readingOrder(out);
}

// ---------- Headings ----------

/** The level a style or layer name spells out: "H2", "Heading/3", "Heading 1 / Bold". */
export function levelFromName(name: string): number | null {
  const m = /(?:^|[^a-z])(?:h|heading|title|headline)[\s/_.-]*([1-6])(?![0-9])/i.exec(name);
  return m ? Number(m[1]) : null;
}

const HEADING_WORDS = ['heading', 'title', 'headline', 'display'];

/** The size most of the running text has, by number of characters. Bold text is a title or a label, so it only counts when there is nothing else. */
export function bodySize(facts: ReadonlyArray<Pick<LayerFact, 'text' | 'size' | 'weight'>>): number {
  const plain = facts.filter((f) => f.text && f.size && (f.weight || 400) < 600);
  const sums = new Map<number, number>();
  for (const f of plain.length > 0 ? plain : facts) if (f.text && f.size) sums.set(f.size, (sums.get(f.size) || 0) + f.text.length);
  let best = 16;
  let most = 0;
  sums.forEach((n, size) => {
    if (n > most || (n === most && size < best)) {
      best = size;
      most = n;
    }
  });
  return best;
}

function guessHeadings(facts: ReadonlyArray<LayerFact>): HeadingItem[] {
  const texts = facts.filter((f) => f.text !== undefined && f.text.trim() !== '');
  const out: HeadingItem[] = [];
  const item = (f: LayerFact, level: number, guess: boolean, why: string): HeadingItem => ({ ...base(f, guess, why), kind: 'heading', text: (f.text || '').replace(/\s+/g, ' ').trim(), level });
  const body = bodySize(texts);
  const bySize: LayerFact[] = [];
  /** Headings whose level is known, from a person or a name. The guesses fit in between them. */
  const known: Array<{ size: number; weight: number; level: number }> = [];
  const know = (f: LayerFact, level: number) => known.push({ size: f.size || 0, weight: f.weight || 400, level });
  for (const f of texts) {
    if (f.notes.heading) {
      out.push(item(f, f.notes.heading.level, false, ''));
      know(f, f.notes.heading.level);
      continue;
    }
    if (f.notes.heading === null || f.inControl) continue;
    const named = levelFromName(f.styleName || '') || levelFromName(f.name);
    if (named) {
      out.push(item(f, named, true, levelFromName(f.styleName || '') ? `Text style ${f.styleName}` : `Named ${f.name}`));
      know(f, named);
      continue;
    }
    // Prices, percentages and dates are set large without being headings.
    const text = f.text || '';
    const letters = text.replace(/[^A-Za-z\u00C0-\uFFFF]/g, '').length;
    if (letters < 3 || letters < text.replace(/\s/g, '').length / 2 || text.length > 120) continue;
    const size = f.size || 0;
    // An introduction is set larger than the body too. It reads as a sentence and is not bold.
    if ((f.weight || 400) < 600 && size < body * 2 && (text.length > 60 || (/[.!?…]\s*$/.test(text) && text.trim().split(/\s+/).length > 5))) continue;
    const says = HEADING_WORDS.some((w) => nameWords(f.styleName || '').indexOf(w) !== -1 || nameWords(f.name).indexOf(w) !== -1);
    if (size >= body * 1.2 || (says && size >= body)) bySize.push(f);
  }
  const sizes = Array.from(new Set(bySize.map((f) => f.size || 0))).sort((a, b) => b - a);
  const ordered = readingOrder(bySize);
  // Only one text can be the h1. When several share the largest size, the first one on the page is, and the rest follow below it.
  const largest = ordered.filter((f) => f.size === sizes[0]);
  const hasOne = out.some((h) => h.level === 1);
  const shift = hasOne || largest.length > 1 ? 1 : 0;
  const levelOf = (f: LayerFact): number => {
    const size = f.size || 0;
    const twin = known.find((k) => k.size === size && k.weight === (f.weight || 400) && k.level > 1);
    if (twin) return twin.level;
    const larger = known.filter((k) => k.size > size).sort((x, y) => x.size - y.size || x.level - y.level)[0];
    if (larger) return larger.level + 1 + sizes.filter((s) => s > size && s < larger.size).length;
    return !hasOne && f === largest[0] ? 1 : sizes.indexOf(size) + 1 + shift;
  };
  const top = Math.max(sizes[0] || 0, ...known.map((k) => k.size));
  for (const f of ordered) out.push(item(f, Math.min(6, levelOf(f)), true, f.size === top ? `${num(top, 1)} px, the largest text` : `${num(f.size || 0, 1)} px, body is ${num(body, 1)}`));
  return readingOrder(out);
}

// ---------- Pictures ----------

const DECOR_NAMES = ['background', 'bg', 'backdrop', 'cover', 'pattern', 'texture', 'decoration', 'decorative', 'ornament', 'divider', 'blob', 'noise', 'gradient', 'shape'];

function readImages(facts: ReadonlyArray<LayerFact>): ImageItem[] {
  const out: ImageItem[] = [];
  for (const f of facts) {
    if (f.notes.image) out.push({ ...base(f, false, ''), kind: 'image', alt: f.notes.image.alt, decorative: f.notes.image.decorative });
    else if (f.picture && f.notes.image === undefined) {
      const decor = nameWords(f.name).find((w) => DECOR_NAMES.indexOf(w) !== -1);
      // What a picture shows cannot be guessed from its layer. That it is a backdrop often can.
      out.push({ ...base(f, true, f.backdrop ? 'Sits behind other content' : decor ? `Named ${decor}` : ''), kind: 'image', alt: '', decorative: !!f.backdrop || !!decor });
    }
  }
  return readingOrder(out);
}

/** Everything saved on the layers, with a guess for what nobody has decided yet. All lists are in reading order. */
export function collectNotes(facts: ReadonlyArray<LayerFact>, frame: { width: number; height: number }): Notes {
  const headings = guessHeadings(facts);
  return { landmarks: guessLandmarks(facts, frame, headings), headings, images: readImages(facts) };
}

/** What a person confirmed. Only this is drawn, copied and handed over. */
export function confirmed(notes: Notes): Notes {
  const keep = <T extends Base>(list: T[]) => list.filter((i) => !i.guess);
  return { landmarks: keep(notes.landmarks), headings: keep(notes.headings), images: keep(notes.images) };
}
export const countNotes = (notes: Notes): number => notes.landmarks.length + notes.headings.length + notes.images.length;

// ---------- Checks ----------

export interface Flag {
  /** The layer it is about, or null for the whole frame. */
  id: string | null;
  text: string;
}

/** Skipped levels, more than one h1, and no h1 at all. Expects reading order. */
export function headingFlags(headings: ReadonlyArray<Pick<HeadingItem, 'id' | 'level'>>): Flag[] {
  const out: Flag[] = [];
  if (headings.length === 0) return out;
  const ones = headings.filter((h) => h.level === 1);
  if (ones.length === 0) out.push({ id: null, text: 'No h1. The page has no title for a screen reader.' });
  for (const h of ones.slice(1)) out.push({ id: h.id, text: 'Second h1' });
  let last = 0;
  for (const h of headings) {
    if (last > 0 && h.level > last + 1) out.push({ id: h.id, text: `Skips h${last + 1}` });
    last = h.level;
  }
  return out;
}

export function landmarkFlags(landmarks: ReadonlyArray<Pick<LandmarkItem, 'id' | 'role' | 'label'>>): Flag[] {
  const out: Flag[] = [];
  if (landmarks.length === 0) return out;
  if (!landmarks.some((l) => l.role === 'main')) out.push({ id: null, text: 'No main landmark. There is nothing to skip to.' });
  for (const role of ['banner', 'main', 'contentinfo'] as Landmark[]) for (const l of landmarks.filter((x) => x.role === role).slice(1)) out.push({ id: l.id, text: `Second ${landmarkInfo(role).label.toLowerCase()}` });
  for (const l of landmarks) {
    if (l.label.trim() !== '') continue;
    if (l.role === 'region' || l.role === 'form') out.push({ id: l.id, text: 'Needs a name' });
    else if (['navigation', 'complementary', 'search'].indexOf(l.role) !== -1 && landmarks.filter((x) => x.role === l.role).length > 1) out.push({ id: l.id, text: 'Name it, there are several' });
  }
  return out;
}

export type AltState = 'missing' | 'weak' | 'decorative' | 'described';

/** Whether a picture's text is there, and whether it says anything. */
export function altState(image: Pick<ImageItem, 'alt' | 'decorative'>): { state: AltState; text: string } {
  if (image.decorative) return { state: 'decorative', text: 'Decorative' };
  const alt = image.alt.trim();
  if (alt === '') return { state: 'missing', text: 'Missing' };
  if (/\.(png|jpe?g|gif|webp|svg|avif)$/i.test(alt) || /^(img|dsc|image|photo|picture|screenshot)[\s_-]*\d*$/i.test(alt)) return { state: 'weak', text: 'Reads as a file name' };
  if (/^(an? )?(image|picture|photo|graphic|icon) of\b/i.test(alt)) return { state: 'weak', text: 'Drop "image of"' };
  if (alt.length > 150) return { state: 'weak', text: 'Long for alt text' };
  return { state: 'described', text: 'Described' };
}

const ALT_ORDER: ReadonlyArray<AltState> = ['missing', 'weak', 'described', 'decorative'];

/** Pictures with no text first, then the ones to look at again. Reading order inside each. */
export function sortImages<T extends Pick<ImageItem, 'alt' | 'decorative' | 'guess'>>(images: ReadonlyArray<T>): T[] {
  const rank = (i: T) => ALT_ORDER.indexOf(altState(i).state) * 2 + (i.guess ? 0 : 1);
  return images
    .map((image, at) => ({ image, at }))
    .sort((a, b) => rank(a.image) - rank(b.image) || a.at - b.at)
    .map((x) => x.image);
}

// ---------- Output ----------

/** The short label on the canvas: "nav, Primary", "h2", "alt: Team at a desk". */
export function noteLabel(item: NoteItem): string {
  if (item.kind === 'landmark') return `${landmarkInfo(item.role).label}${item.label.trim() ? `: ${item.label.trim()}` : ''}`;
  if (item.kind === 'heading') return `h${item.level}`;
  return item.decorative ? 'Decorative, empty alt' : `Alt: ${item.alt.trim() || 'missing'}`;
}

/** The same note as Figma's own annotation shows it, in Markdown. */
export function noteMarkdown(item: NoteItem): string {
  if (item.kind === 'landmark') return `**Landmark** ${landmarkInfo(item.role).label}${item.label.trim() ? `, named “${item.label.trim()}”` : ''}`;
  if (item.kind === 'heading') return `**Heading** level ${item.level}`;
  return item.decorative ? '**Image** decorative, `alt=""`' : `**Image** alt text: ${item.alt.trim() || 'missing'}`;
}

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

/** The notes as a document for a ticket or a readme. */
export function notesToMarkdown(title: string, notes: Notes): string {
  const lines: string[] = [`# Accessibility notes: ${title}`];
  if (notes.landmarks.length > 0) {
    lines.push('', '## Landmarks', '', '| Layer | Landmark | Name |', '| --- | --- | --- |');
    for (const l of notes.landmarks) lines.push(`| ${cell(l.name)} | ${landmarkInfo(l.role).label} | ${cell(l.label) || '-'} |`);
  }
  if (notes.headings.length > 0) {
    lines.push('', '## Headings', '');
    // Indented by level below the highest one in use, never deeper than one step at a time, or Markdown would read it as code.
    const top = Math.min(...notes.headings.map((h) => h.level));
    let depth = 0;
    notes.headings.forEach((h, i) => {
      depth = i === 0 ? 0 : Math.min(h.level - top, depth + 1);
      lines.push(`${'  '.repeat(depth)}- h${h.level}: ${cell(h.text)}`);
    });
  }
  if (notes.images.length > 0) {
    lines.push('', '## Images', '', '| Layer | Alt text |', '| --- | --- |');
    for (const i of notes.images) lines.push(`| ${cell(i.name)} | ${i.decorative ? 'Decorative, empty alt' : cell(i.alt) || 'Missing'} |`);
  }
  const flags = headingFlags(notes.headings).concat(landmarkFlags(notes.landmarks));
  if (flags.length > 0) {
    const nameOf = new Map<string, string>();
    for (const n of (notes.landmarks as NoteItem[]).concat(notes.headings)) nameOf.set(n.id, n.kind === 'heading' ? n.text : n.name);
    lines.push('', '## To look at', '');
    for (const f of flags) lines.push(`- ${f.id ? `${cell(nameOf.get(f.id) || '')}: ${f.text}` : f.text}`);
  }
  return `${lines.join('\n')}\n`;
}

/** The notes as opening tags with their attributes, one per layer. */
export function notesToHtml(notes: Notes): string {
  const lines: string[] = [];
  const comment = (name: string) => `<!-- ${name.replace(/--+/g, '-')} -->`;
  for (const l of notes.landmarks) {
    const info = landmarkInfo(l.role);
    const label = l.label.trim() ? ` aria-label="${escapeHtml(l.label.trim())}"` : '';
    // <search> is new enough that the role is still worth writing out.
    lines.push(comment(l.name), l.role === 'search' ? `<form role="search"${label}>` : `<${info.tag}${label}>`);
  }
  for (const h of notes.headings) lines.push(`<h${h.level}>${escapeHtml(h.text)}</h${h.level}>`);
  for (const i of notes.images) lines.push(comment(i.name), `<img alt="${i.decorative ? '' : escapeHtml(i.alt.trim())}">`);
  return `${lines.join('\n')}\n`;
}

// ---------- Labels on the canvas ----------

export interface Labelled {
  x: number;
  y: number;
  width: number;
  height: number;
  label: { width: number; height: number };
}

/**
 * Where each label goes: above the top-left corner of its layer, or the next free corner when another label is there.
 * A page header and the navigation inside it often share a corner.
 */
export function labelSpots(items: ReadonlyArray<Labelled>): Array<{ x: number; y: number }> {
  const placed: Array<{ x: number; y: number; width: number; height: number }> = [];
  const hits = (x: number, y: number, w: number, h: number) => placed.some((p) => x < p.x + p.width && p.x < x + w && y < p.y + p.height && p.y < y + h);
  return items.map((it) => {
    const { width: w, height: h } = it.label;
    const right = it.x + it.width - w;
    const options = [
      { x: it.x, y: it.y - h },
      { x: it.x, y: it.y },
      { x: right, y: it.y - h },
      { x: right, y: it.y },
      { x: it.x, y: it.y + it.height },
      { x: it.x, y: it.y + it.height - h },
    ];
    const spot = options.find((o) => !hits(o.x, o.y, w, h)) || options[0];
    placed.push({ x: spot.x, y: spot.y, width: w, height: h });
    return spot;
  });
}
