// Notes, pure side: what a note is, how it is kept on a layer, numbering, and the two exports.
// Runs in the sandbox too, so it keeps to ES2017.
import { toCsv } from '@ofp/shared';

export type NoteKind = 'interaction' | 'content' | 'accessibility' | 'development' | 'question';

/** One note as it is kept on its layer. */
export interface Note {
  id: string;
  kind: NoteKind;
  text: string;
  done: boolean;
  /** Its place among the notes of the same frame. The number on the canvas comes from this. */
  order: number;
  /** The text last written to Figma's own annotations for this note, so it can be found again. */
  native?: string;
}

/** Plugin data key on a layer: a JSON list of notes. */
export const NOTES_KEY = 'notes';

export const NOTE_KINDS: ReadonlyArray<{ value: NoteKind; label: string; hex: string }> = [
  { value: 'interaction', label: 'Interaction', hex: '#7B4DDB' },
  { value: 'content', label: 'Content', hex: '#B45309' },
  { value: 'accessibility', label: 'Accessibility', hex: '#0B7A75' },
  { value: 'development', label: 'Development', hex: '#1769D2' },
  { value: 'question', label: 'Question', hex: '#C62A52' },
];

export const kindOf = (kind: NoteKind) => NOTE_KINDS.filter((k) => k.value === kind)[0] || NOTE_KINDS[3];

/** The notes in a layer's plugin data. Anything damaged is read as no notes. */
export function parseNotes(json: string): Note[] {
  if (!json) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (_e) {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: Note[] = [];
  for (const entry of raw as Array<Partial<Note> | null>) {
    if (!entry || typeof entry.id !== 'string' || typeof entry.text !== 'string') continue;
    const note: Note = {
      id: entry.id,
      kind: NOTE_KINDS.some((k) => k.value === entry.kind) ? (entry.kind as NoteKind) : 'development',
      text: entry.text,
      done: entry.done === true,
      order: typeof entry.order === 'number' && isFinite(entry.order) ? entry.order : 0,
    };
    if (typeof entry.native === 'string') note.native = entry.native;
    out.push(note);
  }
  return out;
}

/** What a picture shows, when a note or an annotation says so: "Alt: a map of the old town". */
export function altText(text: string): string | null {
  const m = /^\s*alt(?:\s*text)?\s*:\s*([\s\S]*)$/i.exec(text);
  return m ? m[1].trim().replace(/\s+/g, ' ') : null;
}

/** A note in the list, with the layer it sits on. */
export interface NoteRow extends Note {
  nodeId: string;
  layer: string;
  type: string;
  /** The top-level frame it belongs to. */
  frameId: string;
  frame: string;
  /** 1, 2, 3 within the frame. */
  number: number;
}

/** Tells two rows apart. A copied layer brings its notes along, ids and all. */
export const rowKey = (row: { nodeId: string; id: string }) => `${row.nodeId} ${row.id}`;

/** Give every note its number: by order within its frame, and by place in the list when two have the same order. */
export function numberNotes<T extends Omit<NoteRow, 'number'>>(rows: ReadonlyArray<T>): Array<T & { number: number }> {
  const frames: string[] = [];
  for (const row of rows) if (frames.indexOf(row.frameId) === -1) frames.push(row.frameId);
  const out: Array<T & { number: number }> = [];
  for (const frame of frames) {
    rows
      .filter((r) => r.frameId === frame)
      .map((row, at) => ({ row, at }))
      .sort((a, b) => a.row.order - b.row.order || a.at - b.at)
      .forEach(({ row }, i) => out.push(Object.assign({}, row, { number: i + 1 })));
  }
  return out;
}

/** The ids of one frame's notes after moving one of them up or down. The same list when it cannot move. */
export function movedOrder(ids: ReadonlyArray<string>, id: string, by: number): string[] {
  const out = ids.slice();
  const from = out.indexOf(id);
  const to = Math.min(out.length - 1, Math.max(0, from + by));
  if (from === -1 || to === from) return out;
  out.splice(from, 1);
  out.splice(to, 0, id);
  return out;
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Characters Markdown would read as formatting in a layer name. */
const plainMd = (s: string) => oneLine(s).replace(/([\\`*_[\]<>#|])/g, '\\$1');

/** A checklist per frame, ready for an issue or a readme. */
export function notesMarkdown(rows: ReadonlyArray<NoteRow>, title: string): string {
  const out: string[] = [`# ${plainMd(title)}`];
  let frame = '';
  for (const row of rows) {
    if (row.frameId !== frame) {
      frame = row.frameId;
      out.push('', `## ${plainMd(row.frame)}`, '');
    }
    const lines = row.text.trim().split(/\r\n|\r|\n/);
    out.push(`- [${row.done ? 'x' : ' '}] **${row.number}. ${kindOf(row.kind).label}** on ${plainMd(row.layer)}: ${lines[0]}`);
    // Later lines stay in the same list item.
    for (const line of lines.slice(1)) out.push(line.trim() === '' ? '' : `      ${line.trim()}`);
  }
  return out.join('\n') + '\n';
}

export const NOTES_HEADER = ['Number', 'Frame', 'Layer', 'Layer type', 'Kind', 'Note', 'Status', 'Layer id'];

export function notesCsv(rows: ReadonlyArray<NoteRow>): string {
  // A cell that starts like a formula would run as one in a spreadsheet.
  const safe = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
  const body = rows.map((r) => [r.number, safe(r.frame), safe(r.layer), r.type, kindOf(r.kind).label, safe(r.text), r.done ? 'Done' : 'Open', r.nodeId]);
  return toCsv(([NOTES_HEADER] as unknown[][]).concat(body)) + '\r\n';
}
