// What notes look like on the canvas: a numbered marker on every layer that has one, and the list beside the frame.
import { arrange, at, board, column, row, words, type Box } from './boxes';
import { kindOf, type NoteRow } from './notes';

export const MARKER = 24;
const STEP = MARKER + 2;
const LIST_WIDTH = 320;
const DONE = '#79818D';

export interface Place {
  x: number;
  y: number;
}
export interface Pin extends Place {
  row: NoteRow;
}

/**
 * Centres of the markers, at the top left corner of each layer and mostly outside it, so a label under one can still
 * be read. Several notes on one layer, or layers that start in
 * the same corner, stand in a line instead of on top of each other. `size` is a marker with the space it needs.
 */
export function placePins(rows: ReadonlyArray<NoteRow>, places: Record<string, Place | undefined>, size = STEP): Pin[] {
  const out: Pin[] = [];
  for (const note of rows) {
    const place = places[note.nodeId];
    if (!place) continue;
    let x = place.x - size * 0.4;
    const y = place.y - size * 0.15;
    while (out.some((p) => Math.abs(p.x - x) < size - 0.5 && Math.abs(p.y - y) < size - 0.5)) x += size;
    out.push({ row: note, x, y });
  }
  return out;
}

export const noteColour = (note: Pick<NoteRow, 'kind' | 'done'>): string => (note.done ? DONE : kindOf(note.kind).hex);

function marker(note: NoteRow, name: string): Box {
  const number = words(String(note.number), { size: note.number > 99 ? 9 : 11, weight: 600, color: '#FFFFFF', lineHeight: 14 });
  return row({ name, width: MARKER, height: MARKER, fill: noteColour(note), radius: MARKER / 2, align: 'center', justify: 'center' }, [number]);
}

/** All markers of a frame on a board of its size. A marker on the edge stands half outside it. */
export function pinBoard(pins: ReadonlyArray<Pin>, size: { width: number; height: number }): Box {
  return arrange(
    board(
      { name: 'Note markers', width: Math.max(1, size.width), height: Math.max(1, size.height) },
      pins.map((p) => at(Math.round(p.x - MARKER / 2), Math.round(p.y - MARKER / 2), marker(p.row, `Note ${p.row.number}`))),
    ),
  );
}

export function openAndDone(rows: ReadonlyArray<Pick<NoteRow, 'done'>>): string {
  const done = rows.filter((r) => r.done).length;
  const open = rows.length - done;
  return done === 0 ? `${open} open` : open === 0 ? `${done} done` : `${open} open, ${done} done`;
}

/** The list that stands beside the frame. */
export function noteList(rows: ReadonlyArray<NoteRow>, frame: string): Box {
  const lines = rows.map((note) => {
    const kind = kindOf(note.kind);
    const head = row({ name: 'Kind', width: 'fill', justify: 'between', gap: 8 }, [
      words(kind.label, { size: 12, weight: 600, lineHeight: 16, color: noteColour(note) }),
      ...(note.done ? [words('Done', { size: 12, weight: 500, lineHeight: 16, color: DONE })] : []),
    ]);
    return row({ name: `Note ${note.number}`, width: 'fill', gap: 12, pad: [16, 0], stroke: '#E1E5EA', edges: ['top'] }, [
      marker(note, 'Number'),
      column({ name: 'Text', width: 'fill', gap: 4 }, [
        head,
        words(note.text.trim(), { size: 14, lineHeight: 20, color: note.done ? '#5B6470' : '#12181F', width: 'fill' }),
        words(note.layer, { size: 12, lineHeight: 16, color: '#5B6470', width: 'fill', lines: 1 }),
      ]),
    ]);
  });
  return arrange(
    column({ name: `${frame} notes`, width: LIST_WIDTH + 48, pad: [24, 24, 8, 24], fill: '#FFFFFF', radius: 12, stroke: '#E1E5EA' }, [
      column({ name: 'Title', width: 'fill', gap: 2, pad: [0, 0, 16, 0] }, [
        words('Notes', { size: 20, weight: 600, lineHeight: 28, color: '#12181F' }),
        words(`${frame}, ${openAndDone(rows)}`, { size: 13, lineHeight: 18, color: '#5B6470', width: 'fill' }),
      ]),
      ...lines,
    ]),
  );
}

/** Changes whenever something the canvas shows has changed, so a drawing that is out of date can be told. */
export function noteSignature(pins: ReadonlyArray<Pin>, rows: ReadonlyArray<NoteRow>): string {
  const text = JSON.stringify([pins.map((p) => [p.row.id, Math.round(p.x), Math.round(p.y)]), rows.map((r) => [r.number, r.kind, r.done, r.text, r.layer])]);
  // A short sum is enough: it is only compared with the one before.
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${rows.length}-${hash.toString(36)}`;
}
