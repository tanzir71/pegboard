// Annotations, sandbox side: reads what a guess needs, keeps the notes on the layers, and draws them on the canvas
// or hands them to Figma's own annotations.
import { insideInstance, pageOf, solidPaint } from '@ofp/sandbox';
import { collectNotes, confirmed, countNotes, formatNotes, headingFlags, labelSpots, noteLabel, noteMarkdown, parseNotes, type Flag, type HeadingNote, type ImageNote, type LandmarkNote, type LayerFact, type LayerNotes, type NoteItem, type NoteKind, type Notes } from '../lib/annotate';
import type { ScopeArg, ScopeInfo } from '../lib/scope';
import { nameWords } from '../lib/targets';
import { INK, addFill, chip, drawingFor, findDrawing, loadInter, placeBeside, stack, text } from '../sandbox/draw';
import { breathe, interactiveReason, isGenerated, newPace, pageBox, pickHolder, resolveScope, type Holder, type Pace } from './common.main';

/** On a layer: its notes. */
const NOTES_KEY = 'pegboard.a11y';
/** On the page: notes of layers that refuse plugin data, by layer id. */
const PAGE_KEY = 'pegboard.a11yPage';
/** On the drawing: the id of the frame it belongs to, and whether it lies over the frame or beside it. */
const OWNER_KEY = 'pegboard.a11yFor';
const MODE_KEY = 'pegboard.a11yMode';
/** On a layer: the native annotation texts this tool wrote, so only those are replaced. */
const NATIVE_KEY = 'pegboard.a11yNative';

export type PlaceMode = 'over' | 'beside' | 'figma';

export interface AnnotateData {
  scope: ScopeInfo;
  frame: { id: string; name: string; width: number; height: number };
  notes: Notes;
  /** What this tool has on the canvas for the frame now. */
  placed: 'over' | 'beside' | null;
  hidden: number;
}

const pickFrame = (scope: ScopeArg): Promise<Holder> => pickHolder(scope, { many: 'Select one frame. Notes are made for a single screen.', single: 'Select a frame, component or section. A single layer has no structure to describe.' });

// ---------- Reading ----------

const BOXES: Partial<Record<SceneNode['type'], true>> = { FRAME: true, COMPONENT: true, COMPONENT_SET: true, INSTANCE: true, SECTION: true, GROUP: true };
const DRAWN: Partial<Record<SceneNode['type'], true>> = { FRAME: true, COMPONENT: true, INSTANCE: true, GROUP: true, VECTOR: true, BOOLEAN_OPERATION: true };
const PICTURE_WORDS = ['logo', 'logotype', 'illustration', 'photo', 'avatar', 'picture', 'image', 'thumbnail'];
/** These usually have labels in them and are still one picture. */
const FIGURE_WORDS = ['chart', 'graph', 'map', 'diagram'];

function readPageNotes(): Record<string, LayerNotes> {
  const out: Record<string, LayerNotes> = {};
  try {
    const data = JSON.parse(figma.currentPage.getPluginData(PAGE_KEY) || '{}') as Record<string, unknown>;
    for (const id of Object.keys(data)) out[id] = parseNotes(JSON.stringify(data[id]));
  } catch (_e) {
    // Damaged data reads as no notes.
  }
  return out;
}

function hasText(node: SceneNode): boolean {
  if (node.type === 'TEXT') return true;
  return 'children' in node && node.children.some((kid) => kid.visible && hasText(kid));
}

function showsImage(node: SceneNode): boolean {
  const fills = 'fills' in node && node.type !== 'TEXT' ? node.fills : [];
  return fills !== figma.mixed && fills.some((p) => p.type === 'IMAGE' && p.visible !== false && p.opacity !== 0);
}

async function styleNames(ids: Iterable<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const id of Array.from(ids)) {
    const style = await figma.getStyleByIdAsync(id).catch(() => null);
    if (style) out.set(id, style.name);
  }
  return out;
}

/** Every visible layer of a frame that is or could be a note. Positions are measured from the frame's corner. */
async function readFacts(frame: Holder, pace: Pace): Promise<{ facts: LayerFact[]; hidden: number }> {
  const origin = pageBox(frame);
  const pageNotes = readPageNotes();
  const facts: LayerFact[] = [];
  const styled = new Map<LayerFact, string>();
  let hidden = 0;
  interface Step {
    node: SceneNode;
    depth: number;
    inControl: boolean;
    inPicture: boolean;
    /** Names of the two layers above, for the path under a row. */
    trail: string[];
  }
  const stack: Step[] = [];
  const push = (kids: ReadonlyArray<SceneNode>, depth: number, inControl: boolean, inPicture: boolean, trail: string[]) => {
    for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i], depth, inControl, inPicture, trail });
  };
  const above = frame.parent;
  push(frame.children, 1, false, false, above && above.type !== 'PAGE' && above.type !== 'DOCUMENT' ? [above.name, frame.name] : [frame.name]);
  while (stack.length > 0) {
    const { node, depth, inControl, inPicture, trail } = stack.pop() as Step;
    pace.done++;
    await breathe(pace);
    if (isGenerated(node)) continue;
    if (!node.visible) {
      hidden++;
      continue;
    }
    const raw = node.getPluginData(NOTES_KEY);
    const notes = raw ? parseNotes(raw) : pageNotes[node.id] || {};
    const isBox = !!BOXES[node.type];
    const control = inControl || interactiveReason(node) !== null;
    let picture = false;
    let backdrop = false;
    let closed = inPicture;
    if (!inPicture) {
      if (showsImage(node)) {
        picture = true;
        backdrop = 'children' in node && node.children.some((kid) => kid.visible);
        closed = false;
      } else if (DRAWN[node.type]) {
        const tokens = nameWords(node.name);
        const said = tokens.some((t) => FIGURE_WORDS.indexOf(t) !== -1) || (tokens.some((t) => PICTURE_WORDS.indexOf(t) !== -1) && !hasText(node));
        // The parts of a logo are not pictures of their own.
        if (said) picture = closed = true;
      }
      if (picture && (node.width < 8 || node.height < 8)) picture = false;
    }
    const known = !!(notes.landmark || notes.heading || notes.image);
    if (known || picture || (isBox && depth <= 4) || node.type === 'TEXT') {
      const box = pageBox(node);
      const fact: LayerFact = { id: node.id, name: node.name, path: trail.concat(node.name).join(' / '), depth, x: box.x - origin.x, y: box.y - origin.y, width: box.width, height: box.height, notes };
      if (isBox) fact.box = true;
      if (picture) fact.picture = true;
      if (backdrop) fact.backdrop = true;
      if (node.type === 'TEXT') {
        fact.text = node.characters;
        fact.inControl = control || closed;
        // Text in several sizes is judged by its first letters.
        const first = node.characters.length > 0;
        fact.size = node.fontSize !== figma.mixed ? node.fontSize : first ? (node.getRangeFontSize(0, 1) as number) : 0;
        fact.weight = node.fontWeight !== figma.mixed ? node.fontWeight : 400;
        if (node.textStyleId !== figma.mixed && node.textStyleId !== '') styled.set(fact, node.textStyleId);
      }
      facts.push(fact);
    }
    if ('children' in node) push(node.children, depth + 1, control, closed, trail.concat(node.name).slice(-2));
  }
  const names = await styleNames(new Set(styled.values()));
  styled.forEach((id, fact) => {
    fact.styleName = names.get(id);
  });
  return { facts, hidden };
}

async function readNotes(frame: Holder, pace = newPace()): Promise<{ notes: Notes; hidden: number }> {
  const { facts, hidden } = await readFacts(frame, pace);
  const box = pageBox(frame);
  return { notes: collectNotes(facts, box), hidden };
}

// ---------- Saving ----------

export type NoteValue = LandmarkNote | HeadingNote | ImageNote;
export interface NoteChange {
  id: string;
  kind: NoteKind;
  /** Null says "this is not one", so the guess does not come back. */
  note: NoteValue | null;
}

function writeNotes(node: SceneNode, notes: LayerNotes): void {
  const json = formatNotes(notes);
  const onPage = readPageNotes();
  try {
    node.setPluginData(NOTES_KEY, json);
    if (!onPage[node.id]) return;
    delete onPage[node.id];
  } catch (_e) {
    // Some layers inside instances refuse plugin data. The page remembers for them.
    onPage[node.id] = notes;
  }
  figma.currentPage.setPluginData(PAGE_KEY, JSON.stringify(onPage));
}

async function change(changes: ReadonlyArray<NoteChange>): Promise<number> {
  let saved = 0;
  for (const c of changes) {
    const node = await figma.getNodeByIdAsync(c.id);
    if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') continue;
    const layer = node as SceneNode;
    const raw = layer.getPluginData(NOTES_KEY);
    const notes = raw ? parseNotes(raw) : readPageNotes()[layer.id] || {};
    writeNotes(layer, { ...notes, [c.kind]: c.note });
    saved++;
  }
  if (saved > 0) figma.commitUndo();
  return saved;
}

// ---------- Drawing ----------

const COLOUR: Record<NoteKind, RGB> = { landmark: INK.blue, heading: INK.plum, image: INK.green };
const allOf = (notes: Notes): NoteItem[] => (notes.landmarks as NoteItem[]).concat(notes.headings, notes.images);
const short = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1).replace(/\s+$/, '')}…` : value);

/** Outlines and labels, drawn into `parent` with the frame's corner at 0, 0. */
function drawOutlines(parent: FrameNode, items: ReadonlyArray<NoteItem>, size: number): void {
  const chips = items.map((item) => chip(short(noteLabel(item), 48), size, INK.paper, COLOUR[item.kind]));
  const spots = labelSpots(items.map((item, i) => ({ x: item.x, y: item.y, width: item.width, height: item.height, label: { width: chips[i].width, height: chips[i].height } })));
  items.forEach((item, i) => {
    const line = figma.createRectangle();
    line.name = `${noteLabel(item)} · ${item.name}`;
    line.resize(Math.max(1, item.width), Math.max(1, item.height));
    line.fills = [];
    line.strokes = [solidPaint(COLOUR[item.kind])];
    line.strokeWeight = Math.max(1, Math.round(size / 8));
    line.strokeAlign = 'OUTSIDE';
    if (item.kind === 'heading') line.dashPattern = [size / 2, size / 3];
    parent.appendChild(line);
    line.x = item.x;
    line.y = item.y;
  });
  // Labels after all outlines, so no line runs through a word.
  chips.forEach((c, i) => {
    parent.appendChild(c);
    c.x = spots[i].x;
    c.y = spots[i].y;
  });
}

function drawList(title: string, notes: Notes, size: number): FrameNode {
  const card = stack('Notes', 'VERTICAL', { gap: size * 1.6, pad: size * 2, fill: INK.paper, radius: size, width: size * 34 });
  addFill(card, text(title, size * 1.6, INK.text, 'Semi Bold'));
  const section = (name: string, kind: NoteKind, items: ReadonlyArray<NoteItem>, line: (item: NoteItem) => string) => {
    if (items.length === 0) return;
    const block = stack(name, 'VERTICAL', { gap: size * 0.7 });
    addFill(card, block);
    addFill(block, text(name, size, COLOUR[kind], 'Semi Bold'));
    for (const item of items) {
      const row = stack(item.name, 'HORIZONTAL', { gap: size * 0.8 });
      addFill(block, row);
      addFill(row, text(line(item), size, INK.text));
      const layer = text(short(item.name, 26), size, INK.quiet);
      row.appendChild(layer);
    }
  };
  section('Landmarks', 'landmark', notes.landmarks, (i) => noteLabel(i));
  section('Headings', 'heading', notes.headings, (i) => (i.kind === 'heading' ? `h${i.level}  ${i.text}` : ''));
  section('Images', 'image', notes.images, (i) => noteLabel(i));
  return card;
}

async function draw(frame: Holder, notes: Notes, mode: 'over' | 'beside'): Promise<FrameNode> {
  const box = pageBox(frame);
  // Labels stay readable when the whole screen is in view: 11 px on a 1440 px page, larger on larger ones.
  const size = Math.max(11, Math.round(box.width / 130));
  // Taken before anything is drawn, so a drawing over the frame is never in the picture.
  const bytes = mode === 'beside' ? await frame.exportAsync({ format: 'PNG', constraint: { type: 'WIDTH', value: Math.min(2048, Math.max(1, Math.round(box.width * 2))) }, useAbsoluteBounds: true }) : null;
  await loadInter();
  const { frame: sheet, isNew } = drawingFor(OWNER_KEY, frame.id, `Notes · ${frame.name}`, 'annotate');
  const before = sheet.getPluginData(MODE_KEY);
  sheet.setPluginData(MODE_KEY, mode);
  const list = mode === 'beside' ? drawList(frame.name, notes, size) : null;
  const gap = size * 3;
  sheet.resizeWithoutConstraints(Math.max(1, box.width + (list ? gap + list.width : 0)), Math.max(1, box.height, list ? list.height : 0));
  if (bytes) {
    const picture = figma.createRectangle();
    picture.name = frame.name;
    picture.resize(Math.max(1, box.width), Math.max(1, box.height));
    picture.fills = [{ type: 'IMAGE', imageHash: figma.createImage(bytes).hash, scaleMode: 'FILL' }];
    sheet.appendChild(picture);
    picture.x = 0;
    picture.y = 0;
  }
  drawOutlines(sheet, allOf(notes), size);
  if (list) {
    sheet.appendChild(list);
    list.x = box.width + gap;
    list.y = 0;
  }
  if (mode === 'over') {
    sheet.x = box.x;
    sheet.y = box.y;
    // In front of the frame, and out of the way of clicks on the design.
    figma.currentPage.appendChild(sheet);
    sheet.locked = true;
  } else if (isNew || before !== 'beside') placeBeside(sheet, topOf(frame));
  return sheet;
}

function topOf(node: SceneNode): SceneNode {
  let n: SceneNode = node;
  while (n.parent && n.parent.type !== 'PAGE' && n.parent.type !== 'DOCUMENT') n = n.parent as SceneNode;
  return n;
}

// ---------- Figma's own annotations ----------

/** What can be written back: reading gives the text both ways, writing takes one of them. */
function writable(a: Annotation): Annotation {
  const out: { -readonly [K in keyof Annotation]: Annotation[K] } = {};
  if (a.labelMarkdown) out.labelMarkdown = a.labelMarkdown;
  else if (a.label) out.label = a.label;
  if (a.properties && a.properties.length > 0) out.properties = a.properties;
  if (a.categoryId) out.categoryId = a.categoryId;
  return out;
}

function ownTexts(node: SceneNode): string[] {
  try {
    const data = JSON.parse(node.getPluginData(NATIVE_KEY) || '[]') as unknown;
    return Array.isArray(data) ? data.filter((t): t is string => typeof t === 'string') : [];
  } catch (_e) {
    return [];
  }
}

/** Put `texts` on a layer in place of the ones this tool wrote before. Annotations made by people stay. */
function setNative(node: SceneNode, texts: ReadonlyArray<string>, categoryId: string | undefined): boolean {
  if (!('annotations' in node)) return false;
  const own = ownTexts(node);
  const others = node.annotations.filter((a) => own.indexOf(a.labelMarkdown || '') === -1 && own.indexOf(a.label || '') === -1).map(writable);
  const mine: Annotation[] = texts.map((t) => (categoryId ? { labelMarkdown: t, categoryId } : { labelMarkdown: t }));
  node.annotations = others.concat(mine);
  // Figma may tidy the Markdown, so what it kept is what will be looked for next time.
  const kept = node.annotations.slice(others.length).map((a) => a.labelMarkdown || a.label || '');
  node.setPluginData(NATIVE_KEY, texts.length > 0 ? JSON.stringify(kept) : '');
  return true;
}

async function clearNative(frame: Holder, pace: Pace): Promise<number> {
  let cleared = 0;
  const stackOf: SceneNode[] = [frame];
  while (stackOf.length > 0) {
    const node = stackOf.pop() as SceneNode;
    pace.done++;
    await breathe(pace);
    if (node.getPluginData(NATIVE_KEY) !== '') {
      try {
        if (setNative(node, [], undefined)) cleared++;
      } catch (_e) {
        // A layer that refuses the change keeps its note. The caller counts what it could write.
      }
    }
    if ('children' in node) for (const kid of node.children) stackOf.push(kid);
  }
  return cleared;
}

async function accessibilityCategory(): Promise<string | undefined> {
  try {
    const all = await figma.annotations.getAnnotationCategoriesAsync();
    const found = all.find((c) => c.label.toLowerCase() === 'accessibility');
    return found ? found.id : undefined;
  } catch (_e) {
    return undefined;
  }
}

export interface FrameHeadings {
  id: string;
  name: string;
  count: number;
  /** True when at least one level is still a guess. */
  guessed: boolean;
  flags: Flag[];
}

/** The frames a report looks at one by one: the ones in scope, and the ones directly inside sections. */
function screensOf(roots: ReadonlyArray<SceneNode>): Holder[] {
  const out: Holder[] = [];
  for (const node of roots) {
    if (!node.visible || isGenerated(node)) continue;
    if (node.type === 'SECTION') out.push(...screensOf(node.children));
    else if (node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'INSTANCE') out.push(node);
  }
  return out;
}

export const annotateHandlers = {
  /** One frame's notes: what is saved on its layers, and a guess for the rest. */
  'annotate.read': async (p: { scope: ScopeArg }): Promise<AnnotateData> => {
    const frame = await pickFrame(p.scope);
    const { notes, hidden } = await readNotes(frame);
    const box = pageBox(frame);
    const drawing = findDrawing(OWNER_KEY, frame.id);
    const placed = drawing ? (drawing.getPluginData(MODE_KEY) === 'beside' ? 'beside' : 'over') : null;
    return { scope: { kind: 'selection', ids: [frame.id], label: frame.name }, frame: { id: frame.id, name: frame.name, width: box.width, height: box.height }, notes, placed, hidden };
  },

  /** The frame as a picture for the panel, twice the panel's width at most. */
  'annotate.picture': async (p: { id: string }): Promise<{ bytes: Uint8Array }> => {
    const frame = await pickFrame([p.id]);
    const box = pageBox(frame);
    // Very tall pages are rendered smaller, so the picture stays under what a canvas can hold.
    const width = Math.max(1, Math.round(Math.min(box.width * 2, 672, (8000 * box.width) / Math.max(1, box.height))));
    return { bytes: await frame.exportAsync({ format: 'PNG', constraint: { type: 'WIDTH', value: width }, useAbsoluteBounds: true }) };
  },

  /** Small pictures of the image layers. Layers that are gone or cannot be rendered are left out. */
  'annotate.thumbs': async (p: { ids: string[] }): Promise<Array<{ id: string; bytes: Uint8Array }>> => {
    const out: Array<{ id: string; bytes: Uint8Array }> = [];
    for (const id of p.ids) {
      const node = await figma.getNodeByIdAsync(id);
      if (!node || node.removed || !('exportAsync' in node) || node.type === 'PAGE') continue;
      const layer = node as SceneNode;
      try {
        const wide = layer.width >= layer.height;
        out.push({ id, bytes: await layer.exportAsync({ format: 'PNG', constraint: { type: wide ? 'WIDTH' : 'HEIGHT', value: 112 } }) });
      } catch (_e) {
        // Nothing visible to render. The row keeps its icon.
      }
    }
    return out;
  },

  /** Keep notes on their layers. */
  'annotate.save': (p: { changes: NoteChange[] }): Promise<number> => change(p.changes),

  /** Give the selected layers a note of one kind, as far as they sit inside the frame and can carry it. */
  'annotate.add': async (p: { frame: string; kind: NoteKind }): Promise<{ added: number; outside: number; unfit: number }> => {
    const res = { added: 0, outside: 0, unfit: 0 };
    const changes: NoteChange[] = [];
    for (const node of figma.currentPage.selection) {
      let up: BaseNode | null = node.parent;
      while (up && up.id !== p.frame && up.type !== 'PAGE') up = up.parent;
      if (!up || up.id !== p.frame) res.outside++;
      else if ((p.kind === 'heading' && node.type !== 'TEXT') || (p.kind === 'landmark' && !BOXES[node.type])) res.unfit++;
      else {
        const note: NoteValue = p.kind === 'heading' ? { level: 2 } : p.kind === 'landmark' ? { role: 'region', label: '' } : { alt: '', decorative: false };
        changes.push({ id: node.id, kind: p.kind, note });
      }
    }
    res.added = await change(changes);
    return res;
  },

  /** Draw the confirmed notes, or write them as Figma annotations. Running it again updates the same drawing. */
  'annotate.place': async (p: { frame: string; mode: PlaceMode }): Promise<{ count: number; skipped: number }> => {
    const frame = await pickFrame([p.frame]);
    if (frame.id !== p.frame) throw new Error('That frame is gone. Read a frame again.');
    const notes = confirmed((await readNotes(frame)).notes);
    const count = countNotes(notes);
    if (count === 0) throw new Error('No confirmed notes yet. Tick the ones that are right.');

    if (p.mode !== 'figma') {
      const sheet = await draw(frame, notes, p.mode);
      if (p.mode === 'beside') {
        figma.currentPage.selection = [sheet];
        figma.viewport.scrollAndZoomIntoView([frame, sheet]);
      }
      figma.commitUndo();
      return { count, skipped: 0 };
    }

    await clearNative(frame, newPace());
    const categoryId = await accessibilityCategory();
    const texts = new Map<string, string[]>();
    for (const item of allOf(notes)) texts.set(item.id, (texts.get(item.id) || []).concat(noteMarkdown(item)));
    let done = 0;
    let skipped = 0;
    for (const id of Array.from(texts.keys())) {
      const node = await figma.getNodeByIdAsync(id);
      const list = texts.get(id) as string[];
      let ok = false;
      try {
        ok = !!node && node.type !== 'PAGE' && node.type !== 'DOCUMENT' && setNative(node as SceneNode, list, categoryId);
      } catch (_e) {
        // Figma takes no annotation on this layer, for example inside an instance.
      }
      if (ok) done += list.length;
      else skipped += list.length;
    }
    figma.commitUndo();
    return { count: done, skipped };
  },

  /** Take the drawing and this tool's Figma annotations away. The notes stay saved on the layers. */
  'annotate.remove': async (p: { frame: string }): Promise<{ removed: number }> => {
    const frame = await pickFrame([p.frame]);
    if (frame.id !== p.frame) throw new Error('That frame is gone. Read a frame again.');
    const drawing = findDrawing(OWNER_KEY, frame.id);
    if (drawing) drawing.remove();
    const removed = (drawing ? 1 : 0) + (await clearNative(frame, newPace()));
    if (removed > 0) figma.commitUndo();
    return { removed };
  },

  /** The heading order of every screen in scope, for the report. */
  'annotate.headings': async (p: { scope: ScopeArg }): Promise<{ scope: ScopeInfo; screens: FrameHeadings[] }> => {
    const { roots, info } = await resolveScope(p.scope);
    const pace = newPace();
    const screens: FrameHeadings[] = [];
    const frames = screensOf(roots.filter((r) => !insideInstance(r) && pageOf(r) === figma.currentPage));
    for (let i = 0; i < frames.length; i++) {
      pace.part = i / frames.length;
      const { notes } = await readNotes(frames[i], pace);
      if (notes.headings.length === 0) continue;
      screens.push({ id: frames[i].id, name: frames[i].name, count: notes.headings.length, guessed: notes.headings.some((h) => h.guess), flags: headingFlags(notes.headings) });
    }
    return { scope: info, screens };
  },
};
