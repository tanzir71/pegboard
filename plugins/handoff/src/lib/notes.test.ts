import { describe, expect, it } from 'vitest';
import { eachNode } from './snapshot';
import { MARKER, noteList, noteSignature, openAndDone, pinBoard, placePins } from './noteSheet';
import { altText, movedOrder, notesCsv, notesMarkdown, numberNotes, parseNotes, type NoteRow } from './notes';

const row = (over: Partial<NoteRow>): NoteRow => ({ id: 'n1', kind: 'development', text: 'Lazy load', done: false, order: 1, nodeId: '1:2', layer: 'Photo', type: 'RECTANGLE', frameId: '1:1', frame: 'Home', number: 1, ...over });

describe('parseNotes', () => {
  it('reads what was saved and repairs what it can', () => {
    expect(parseNotes(JSON.stringify([{ id: 'a', kind: 'question', text: 'Who?', done: true, order: 2, native: 'Who?' }, { id: 'b', kind: 'nope', text: 'x' }, { text: 'no id' }, null]))).toEqual([
      { id: 'a', kind: 'question', text: 'Who?', done: true, order: 2, native: 'Who?' },
      { id: 'b', kind: 'development', text: 'x', done: false, order: 0 },
    ]);
  });
  it('reads damaged data as no notes', () => {
    for (const bad of ['', '{', '"x"', '{"id":"a"}']) expect(parseNotes(bad)).toEqual([]);
  });
});

describe('numbers and order', () => {
  it('counts from one in every frame, by order', () => {
    const rows = [row({ id: 'a', order: 5 }), row({ id: 'b', order: 2 }), row({ id: 'c', order: 9, frameId: '2:1' })];
    expect(numberNotes(rows).map((r) => [r.id, r.number])).toEqual([['b', 1], ['a', 2], ['c', 1]]);
  });
  it('moves one note and stops at the ends', () => {
    expect(movedOrder(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(movedOrder(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(movedOrder(['a', 'b'], 'x', 1)).toEqual(['a', 'b']);
  });
  it('finds a text alternative in a note', () => {
    expect(altText('Alt text: a red\n door')).toBe('a red door');
    expect(altText('Alternate layout')).toBe(null);
  });
});

describe('exports', () => {
  const rows = [row({ text: 'First line\nSecond line', layer: 'Card [big]' }), row({ id: 'b', number: 2, kind: 'question', done: true, text: '=SUM(A1)', frame: 'Home' })];
  it('writes a checklist', () => {
    expect(notesMarkdown(rows, 'Home')).toBe('# Home\n\n## Home\n\n- [ ] **1. Development** on Card \\[big\\]: First line\n      Second line\n- [x] **2. Question** on Photo: =SUM(A1)\n');
  });
  it('writes a sheet that runs no formulas', () => {
    const lines = notesCsv(rows).split('\r\n');
    expect(lines[0]).toBe('Number,Frame,Layer,Layer type,Kind,Note,Status,Layer id');
    expect(notesCsv(rows)).toContain("2,Home,Photo,RECTANGLE,Question,'=SUM(A1),Done,1:2");
  });
});

describe('markers and list', () => {
  const places = { '1:2': { x: 40, y: 60 }, '1:3': { x: 42, y: 61 }, '1:4': { x: 400, y: 60 } };
  const rows = [row({}), row({ id: 'b', number: 2 }), row({ id: 'c', number: 3, nodeId: '1:3' }), row({ id: 'd', number: 4, nodeId: '1:4' }), row({ id: 'e', number: 5, nodeId: 'gone' })];
  it('puts markers side by side where layers start in the same corner', () => {
    const pins = placePins(rows, places);
    expect(pins).toHaveLength(4);
    for (const a of pins) for (const b of pins) if (a !== b) expect(Math.abs(a.x - b.x) >= MARKER || Math.abs(a.y - b.y) >= MARKER).toBe(true);
    expect(pins[0].x).toBeLessThan(40);
  });
  it('draws a board of the size of the frame', () => {
    const board = pinBoard(placePins(rows, places), { width: 800, height: 600 });
    expect([board.width, board.height, board.children.length]).toEqual([800, 600, 4]);
    expect(board.children[0].children[0].text?.characters).toBe('1');
  });
  it('lists every note, also one whose layer has no place', () => {
    const texts: string[] = [];
    eachNode(noteList(rows, 'Home'), (n) => {
      if (n.text) texts.push(n.text.characters);
    });
    expect(texts).toContain('Home, 5 open');
    expect(texts.filter((t) => t === 'Lazy load')).toHaveLength(5);
  });
  it('tells when the drawing is out of date', () => {
    const sign = noteSignature(placePins(rows, places), rows);
    expect(noteSignature(placePins(rows, places), rows)).toBe(sign);
    expect(noteSignature(placePins(rows, { ...places, '1:4': { x: 410, y: 60 } }), rows)).not.toBe(sign);
    expect(noteSignature(placePins(rows, places), rows.map((r) => ({ ...r, done: true })))).not.toBe(sign);
  });
  it('counts in words', () => {
    expect(openAndDone([{ done: false }, { done: true }])).toBe('1 open, 1 done');
    expect(openAndDone([{ done: true }])).toBe('1 done');
  });
});
