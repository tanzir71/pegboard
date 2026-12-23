// Notes, sandbox side. A note is kept in the plugin data of the layer it is about, so it moves, copies and goes with
// that layer. The markers and the list on the canvas are drawn from those notes and can be drawn again at any time.
import { focusNodes, insideInstance, pageOf } from '@ofp/sandbox';
import { noteList, noteSignature, pinBoard, placePins, type Pin, type Place } from '../lib/noteSheet';
import { NOTES_KEY, kindOf, numberNotes, parseNotes, rowKey, type Note, type NoteKind, type NoteRow } from '../lib/notes';
import type { SnapNode } from '../lib/snapshot';
import { buildBoxes } from './build.main';
import { placeBeside } from './doc.main';
import { findIn } from './find.main';
import { snapshotNode } from './snapshot.main';

/** On a frame: ids of its markers and its list on the canvas, and what they showed. */
const CANVAS_KEY = 'notesCanvas';
/** On the markers and on the list: the id of the frame they belong to. */
const OWNER_KEY = 'notesFor';
const LIST_GAP = 80;
/** Layers drawn in the panel's picture of the frame. */
const DRAWN_LAYERS = 400;
const MAX_TEXT = 4000;

/** What stands on the canvas besides the notes themselves. */
export interface NotesShow {
  markers: boolean;
  list: boolean;
  /** Also write open notes as Figma's own annotations. */
  native: boolean;
}

export interface NotesRead {
  /** The top-level frame of the selection. Null when nothing is selected: the rows are then the whole page's. */
  frame: { id: string; name: string; width: number; height: number } | null;
  /** The selected layer, which a new note goes on. */
  target: { id: string; name: string; type: string } | null;
  rows: NoteRow[];
  /** Where each layer with a note starts, from the corner of the frame. */
  places: Record<string, Place>;
  /** The selected layer's box in the frame. */
  outline: { x: number; y: number; width: number; height: number } | null;
  drawing: SnapNode | null;
  /** Markers or a list stand on the canvas, and whether they still show what the notes say. */
  drawn: boolean;
  stale: boolean;
  /** This version of Figma lets plugins write annotations. */
  native: boolean;
  pageName: string;
}

interface CanvasLink {
  markers?: string;
  list?: string;
  sign?: string;
  /** Where the markers were put, from the corner of the frame. */
  at?: [number, number];
}

const hasNative = () => typeof (figma as { annotations?: unknown }).annotations !== 'undefined';

async function alive(id: string | undefined): Promise<SceneNode | null> {
  if (!id) return null;
  const node = await figma.getNodeByIdAsync(id);
  return node && !node.removed && node.type !== 'PAGE' && node.type !== 'DOCUMENT' ? (node as SceneNode) : null;
}

/** The outermost layer that is not a section. */
function topOf(node: SceneNode): SceneNode {
  let top = node;
  while (top.parent && top.parent.type !== 'PAGE' && top.parent.type !== 'SECTION' && top.parent.type !== 'DOCUMENT') top = top.parent as SceneNode;
  return top;
}

/** The selected layer. A marker or a list that is selected stands for its frame. */
async function selected(): Promise<SceneNode | null> {
  const node = figma.currentPage.selection[0];
  if (!node) return null;
  let at: BaseNode | null = node;
  while (at && at.type !== 'PAGE' && at.type !== 'DOCUMENT') {
    const owner = await alive((at as SceneNode).getPluginData(OWNER_KEY));
    if (owner) return owner;
    at = at.parent;
  }
  return node;
}

/**
 * The notes that were written on this layer. An instance and the layers in it also answer with the notes of their main
 * component. Those stay with the component, or one note would turn up again in every screen that uses it.
 */
async function notesOf(node: SceneNode): Promise<Note[]> {
  const notes = parseNotes(node.getPluginData(NOTES_KEY));
  if (notes.length === 0) return notes;
  const sources: BaseNode[] = [];
  if (node.type === 'INSTANCE') {
    const main = await node.getMainComponentAsync();
    if (main) sources.push(main);
  }
  // "I1:2;3:4;5:6" is layer 5:6 seen through instance 3:4, seen through instance 1:2.
  const path = node.id.charAt(0) === 'I' ? node.id.slice(1).split(';') : [];
  for (let i = 1; i < path.length; i++) {
    const source = await figma.getNodeByIdAsync((i < path.length - 1 ? 'I' : '') + path.slice(i).join(';'));
    if (source) sources.push(source);
  }
  const theirs: string[] = [];
  for (const source of sources) for (const note of parseNotes(source.getPluginData(NOTES_KEY))) theirs.push(note.id);
  return theirs.length === 0 ? notes : notes.filter((n) => theirs.indexOf(n.id) === -1);
}

/** Every note in a layer and below it, or on the whole page, numbered. */
async function collect(root: SceneNode | PageNode): Promise<NoteRow[]> {
  const holders: SceneNode[] = [];
  const criteria = { pluginData: { keys: [NOTES_KEY] } };
  if (root.type === 'PAGE') holders.push(...root.findAllWithCriteria(criteria));
  else {
    if (root.getPluginData(NOTES_KEY)) holders.push(root);
    holders.push(...findIn(root, criteria));
  }
  const rows: Array<Omit<NoteRow, 'number'>> = [];
  const seen: string[] = [];
  for (const node of holders) {
    const notes = await notesOf(node);
    if (notes.length === 0) continue;
    const frame = topOf(node);
    const copied = insideInstance(node);
    for (const note of notes) {
      // A component from a library cannot always be asked, so its notes are at least listed only once.
      const key = `${frame.id} ${note.id}`;
      if (copied && seen.indexOf(key) !== -1) continue;
      seen.push(key);
      rows.push({ ...note, nodeId: node.id, layer: node.name, type: node.type, frameId: frame.id, frame: frame.name });
    }
  }
  return numberNotes(rows);
}

function boxIn(frame: SceneNode, node: SceneNode): { x: number; y: number; width: number; height: number } | null {
  const outer = frame.absoluteBoundingBox;
  const inner = node.absoluteBoundingBox;
  if (!outer || !inner) return null;
  return { x: inner.x - outer.x, y: inner.y - outer.y, width: inner.width, height: inner.height };
}

async function placesOf(frame: SceneNode, rows: ReadonlyArray<NoteRow>): Promise<Record<string, Place>> {
  const out: Record<string, Place> = {};
  for (const row of rows) {
    if (out[row.nodeId]) continue;
    const node = await alive(row.nodeId);
    const box = node && boxIn(frame, node);
    if (box) out[row.nodeId] = { x: box.x, y: box.y };
  }
  return out;
}

function linkOf(frame: SceneNode): CanvasLink {
  try {
    return (JSON.parse(frame.getPluginData(CANVAS_KEY) || '{}') as CanvasLink) || {};
  } catch (_e) {
    return {};
  }
}

function offsetOf(frame: SceneNode, markers: SceneNode): [number, number] | undefined {
  const box = boxIn(frame, markers);
  return box ? [Math.round(box.x), Math.round(box.y)] : undefined;
}

/** The markers and the list of this frame. A copied frame still names those of the original, which are not its own. */
async function linked(frame: SceneNode): Promise<{ markers: SceneNode | null; list: SceneNode | null; sign: string; apart: boolean }> {
  const link = linkOf(frame);
  const own = async (id: string | undefined) => {
    const node = await alive(id);
    return node && node.getPluginData(OWNER_KEY) === frame.id ? node : null;
  };
  const markers = await own(link.markers);
  // The markers stand beside the frame, not in it, so they stay behind when only the frame is moved.
  const now = markers && offsetOf(frame, markers);
  const apart = !!now && !!link.at && (Math.abs(now[0] - link.at[0]) > 1 || Math.abs(now[1] - link.at[1]) > 1);
  return { markers, list: await own(link.list), sign: link.sign || '', apart };
}

/** Draws the markers and the list again, or takes them away. */
async function redraw(frame: SceneNode, show: NotesShow): Promise<void> {
  const rows = await collect(frame);
  const old = await linked(frame);
  const pins: Pin[] = placePins(rows, await placesOf(frame, rows));
  const box = frame.absoluteBoundingBox;
  const parent = frame.parent as (BaseNode & ChildrenMixin) | null;
  const made: SceneNode[] = [];
  let markers: SceneNode | null = null;
  let list: SceneNode | null = null;
  if (box && parent) {
    try {
      if (show.markers && pins.length > 0) {
        const holder = await buildBoxes(pinBoard(pins, box));
        made.push(holder);
        parent.appendChild(holder);
        holder.x = frame.x;
        holder.y = frame.y;
        // A group has no surface of its own, so the frame under it can still be clicked.
        const group = figma.group(holder.children.slice(), parent);
        made.push(group);
        if (!holder.removed) holder.remove();
        group.name = 'Note markers';
        group.expanded = false;
        group.setPluginData(OWNER_KEY, frame.id);
        markers = group;
      }
      if (show.list && rows.length > 0) {
        const sheet = await buildBoxes(noteList(rows, frame.name));
        made.push(sheet);
        // A list that was moved stays where it was put.
        const home = old.list && old.list.parent && 'insertChild' in old.list.parent ? (old.list.parent as BaseNode & ChildrenMixin) : parent;
        home.appendChild(sheet);
        const spot = old.list || (parent.type === 'PAGE' ? placeBeside(frame, sheet.width, sheet.height, [sheet, ...made]) : { x: Math.round(frame.x + box.width + LIST_GAP), y: Math.round(frame.y) });
        sheet.x = spot.x;
        sheet.y = spot.y;
        sheet.setPluginData(OWNER_KEY, frame.id);
        list = sheet;
      }
    } catch (err) {
      for (const node of made) if (!node.removed) node.remove();
      throw err;
    }
  }
  if (old.markers) old.markers.remove();
  if (old.list) old.list.remove();
  const link: CanvasLink = { sign: noteSignature(pins, rows) };
  if (markers) {
    link.markers = markers.id;
    link.at = offsetOf(frame, markers);
  }
  if (list) link.list = list.id;
  frame.setPluginData(CANVAS_KEY, markers || list ? JSON.stringify(link) : '');
  if (hasNative()) await annotate(rows, show.native);
}

const NATIVE_COLOURS: Record<NoteKind, AnnotationCategoryColor> = { interaction: 'violet', content: 'orange', accessibility: 'teal', development: 'blue', question: 'pink' };

/** Figma gives an annotation back with its label written twice, and only takes one of the two. */
function plain(a: Annotation): Annotation {
  const out: { label?: string; labelMarkdown?: string; properties?: Annotation['properties']; categoryId?: string } = {};
  if (a.labelMarkdown) out.labelMarkdown = a.labelMarkdown;
  else if (a.label) out.label = a.label;
  if (a.properties && a.properties.length > 0) out.properties = a.properties;
  if (a.categoryId) out.categoryId = a.categoryId;
  return out;
}

/** Brings Figma's annotations in line with the notes. Annotations that did not come from a note are left alone. */
async function annotate(rows: ReadonlyArray<NoteRow>, on: boolean): Promise<void> {
  if (!on && !rows.some((r) => r.native !== undefined)) return;
  const categories = on ? (await figma.annotations.getAnnotationCategoriesAsync()).slice() : [];
  const categoryFor = async (kind: NoteKind): Promise<string> => {
    const label = kindOf(kind).label;
    let found = categories.filter((c) => c.label.toLowerCase() === label.toLowerCase())[0];
    if (!found) {
      found = await figma.annotations.addAnnotationCategoryAsync({ label, color: NATIVE_COLOURS[kind] });
      categories.push(found);
    }
    return found.id;
  };
  const ids: string[] = [];
  for (const row of rows) if (ids.indexOf(row.nodeId) === -1) ids.push(row.nodeId);
  for (const id of ids) {
    const node = await alive(id);
    if (!node || !('annotations' in node)) continue;
    const notes = await notesOf(node);
    const written = notes.map((n) => n.native).filter((t): t is string => t !== undefined);
    const keep = node.annotations.filter((a) => written.indexOf(a.label || '') === -1).map(plain);
    const added: Annotation[] = [];
    for (const note of notes) {
      delete note.native;
      if (!on || note.done) continue;
      added.push({ label: note.text, categoryId: await categoryFor(note.kind) });
      note.native = note.text;
    }
    if (added.length === 0 && written.length === 0) continue;
    try {
      node.annotations = keep.concat(added);
      node.setPluginData(NOTES_KEY, JSON.stringify(notes));
    } catch (_e) {
      // Some layers take no annotations. The note itself is still there.
    }
  }
}

/** Take a note's own annotation off its layer. */
function dropNative(node: SceneNode, note: Note): void {
  if (note.native === undefined || !('annotations' in node)) return;
  try {
    node.annotations = node.annotations.filter((a) => (a.label || '') !== note.native).map(plain);
  } catch (_e) {
    // Left as it is.
  }
}

function write(node: SceneNode, notes: Note[]): void {
  try {
    node.setPluginData(NOTES_KEY, notes.length > 0 ? JSON.stringify(notes) : '');
  } catch (_e) {
    throw new Error('Figma does not let a plugin keep a note on this layer. Select the frame or instance around it.');
  }
}

async function layer(id: string): Promise<SceneNode> {
  const node = await alive(id);
  if (!node) throw new Error('This layer no longer exists.');
  return node;
}

export const notesHandlers = {
  /** The notes of the selected frame, or of the page. Called on open and on every selection change. */
  'notes.read': async (): Promise<NotesRead> => {
    const node = await selected();
    const empty = { native: hasNative(), pageName: figma.currentPage.name };
    if (!node || node.type === 'SECTION') return { frame: null, target: null, rows: await collect(figma.currentPage), places: {}, outline: null, drawing: null, drawn: false, stale: false, ...empty };
    const frame = topOf(node);
    const rows = await collect(frame);
    const places = await placesOf(frame, rows);
    const old = await linked(frame);
    const drawn = old.markers !== null || old.list !== null;
    const shot = await snapshotNode(frame, { maxLayers: DRAWN_LAYERS });
    return {
      frame: { id: frame.id, name: frame.name, width: shot.root.width, height: shot.root.height },
      target: { id: node.id, name: node.name, type: node.type },
      rows,
      places,
      outline: node === frame ? null : boxIn(frame, node),
      drawing: shot.root,
      drawn,
      stale: drawn && (old.apart || old.sign !== noteSignature(placePins(rows, places), rows)),
      ...empty,
    };
  },

  /** Add a note to a layer, or change the one with this id. */
  'notes.save': async (params: { nodeId: string; id: string | null; kind: NoteKind; text: string; done: boolean; show: NotesShow }): Promise<{ number: number }> => {
    const text = params.text.trim().slice(0, MAX_TEXT);
    if (!text) throw new Error('Write the note first.');
    const node = await layer(params.nodeId);
    const frame = topOf(node);
    const notes = await notesOf(node);
    let id = params.id;
    const existing = notes.filter((n) => n.id === id)[0];
    if (existing) {
      existing.text = text;
      existing.kind = params.kind;
      existing.done = params.done;
    } else {
      const last = (await collect(frame)).reduce((max, r) => Math.max(max, r.order), 0);
      id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      notes.push({ id, kind: params.kind, text, done: params.done, order: last + 1 });
    }
    write(node, notes);
    await redraw(frame, params.show);
    figma.commitUndo();
    const row = (await collect(frame)).filter((r) => r.id === id && r.nodeId === node.id)[0];
    return { number: row ? row.number : 0 };
  },

  'notes.remove': async (params: { nodeId: string; id: string; show: NotesShow }): Promise<{ removed: boolean }> => {
    const node = await layer(params.nodeId);
    const notes = await notesOf(node);
    const note = notes.filter((n) => n.id === params.id)[0];
    if (!note) return { removed: false };
    dropNative(node, note);
    write(node, notes.filter((n) => n !== note));
    await redraw(topOf(node), params.show);
    figma.commitUndo();
    return { removed: true };
  },

  /** Number the notes of a frame in this order. A key is what `rowKey` makes of a row. */
  'notes.order': async (params: { frameId: string; keys: string[]; show: NotesShow }): Promise<{ count: number }> => {
    const frame = await layer(params.frameId);
    const rows = await collect(frame);
    const done: string[] = [];
    for (const row of rows) {
      if (done.indexOf(row.nodeId) !== -1) continue;
      done.push(row.nodeId);
      const node = await layer(row.nodeId);
      const notes = await notesOf(node);
      for (const note of notes) {
        const at = params.keys.indexOf(rowKey({ nodeId: node.id, id: note.id }));
        note.order = at === -1 ? params.keys.length + note.order : at + 1;
      }
      write(node, notes);
    }
    await redraw(frame, params.show);
    figma.commitUndo();
    return { count: rows.length };
  },

  /** Draw, move or take away what stands on the canvas for a frame. */
  'notes.show': async (params: { frameId: string; show: NotesShow }): Promise<{ drawn: boolean }> => {
    const frame = await layer(params.frameId);
    await redraw(frame, params.show);
    figma.commitUndo();
    const now = await linked(frame);
    return { drawn: now.markers !== null || now.list !== null };
  },

  'notes.focus': async (params: { nodeId: string }): Promise<{ found: boolean }> => {
    const node = await alive(params.nodeId);
    if (node && pageOf(node) !== figma.currentPage) return { found: (await focusNodes([node.id])) > 0 };
    // Selecting without moving the view: the layer is on screen already when its frame is being annotated.
    if (node) figma.currentPage.selection = [node];
    return { found: node !== null };
  },
};
