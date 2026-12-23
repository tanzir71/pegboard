// Notes, UI side: the frame with its markers, the note being written for the selected layer, and the list.
import { useEffect, useState } from 'preact/hooks';
import { Badge, Body, Button, Chip, Empty, Footer, IconButton, Notice, Progress, Row, SectionHeader, Segmented, TextArea, Toggle, saveFile, safeName, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { client } from '../client';
import { NoteStage } from '../components/NoteStage';
import { useCopy } from '../components/parts';
import { noteColour, openAndDone } from '../lib/noteSheet';
import { NOTE_KINDS, kindOf, movedOrder, notesCsv, notesMarkdown, rowKey, type NoteKind, type NoteRow } from '../lib/notes';
import type { NotesRead, NotesShow } from './notes.main';

const SHOW: NotesShow = { markers: true, list: true, native: false };
const HINTS: Record<NoteKind, string> = {
  interaction: 'What happens on a tap, on hover, with the keyboard',
  content: 'Where the text comes from, how long it can get',
  accessibility: 'Role, label or order. For a picture: “Alt: what it shows”',
  development: 'Data, limits, breakpoints, edge cases',
  question: 'What is still open, and who can answer it',
};
/** A note longer than this is cut in its row, so the whole of it is shown when it is picked. */
const LONG = 44;
type Filter = 'all' | 'open' | 'done';

export function Notes() {
  const toast = useToast();
  const copy = useCopy();
  const selection = useSelection();
  const [read, setRead] = useState<NotesRead | null>(null);
  const [kind, setKind] = useStored<NoteKind>('notes.kind', 'development');
  const [stored, setShow] = useStored<NotesShow>('notes.show', SHOW);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<NoteRow | null>(null);
  const [active, setActive] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const show = { ...SHOW, ...stored };

  useEffect(() => {
    let alive = true;
    client.call('notes.read').then(
      (next) => {
        if (alive) setRead(next);
      },
      (err: Error) => {
        if (alive) toast(err.message, true);
      },
    );
    return () => {
      alive = false;
    };
  }, [selection, tick]);

  if (!read) {
    return (
      <Body>
        <Progress />
      </Body>
    );
  }

  const { frame, target, rows } = read;
  const run = <T,>(call: Promise<T>, done: (result: T) => string | null) => {
    setBusy(true);
    call.then(
      (result) => {
        setBusy(false);
        setTick((n) => n + 1);
        const said = done(result);
        if (said) toast(said);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };
  const stop = () => {
    setEditing(null);
    setText('');
  };
  const save = () => {
    const nodeId = editing ? editing.nodeId : target ? target.id : '';
    run(client.call('notes.save', { nodeId, id: editing ? editing.id : null, kind, text, done: editing ? editing.done : false, show }), (result) => {
      stop();
      return `${editing ? 'Saved' : 'Added'} note ${result.number}`;
    });
  };
  const change = (row: NoteRow, next: Partial<NoteRow>) => run(client.call('notes.save', { nodeId: row.nodeId, id: row.id, kind: row.kind, text: row.text, done: row.done, ...next, show }), () => null);
  const patchShow = (next: Partial<NotesShow>) => {
    const all = { ...show, ...next };
    setShow(all);
    if (frame && rows.length > 0) run(client.call('notes.show', { frameId: frame.id, show: all }), () => null);
  };
  const pick = (row: NoteRow) => {
    setActive(rowKey(row) === active ? '' : rowKey(row));
    client.call('notes.focus', { nodeId: row.nodeId }).catch(() => undefined);
  };
  const edit = (row: NoteRow) => {
    setEditing(row);
    setKind(row.kind);
    setText(row.text);
  };
  const move = (row: NoteRow, by: number) => {
    const keys = rows.filter((r) => r.frameId === row.frameId).map(rowKey);
    run(client.call('notes.order', { frameId: row.frameId, keys: movedOrder(keys, rowKey(row), by), show }), () => null);
  };
  const remove = (row: NoteRow) => {
    run(client.call('notes.remove', { nodeId: row.nodeId, id: row.id, show }), (result) => {
      if (editing && rowKey(editing) === rowKey(row)) stop();
      return result.removed ? `Deleted note ${row.number}` : 'This note was gone already';
    });
  };

  const done = rows.filter((r) => r.done).length;
  const filters: Array<Option<Filter>> = [
    { value: 'all', label: `All ${rows.length}` },
    { value: 'open', label: `Open ${rows.length - done}` },
    { value: 'done', label: `Done ${done}` },
  ];
  const listed = rows.filter((r) => filter === 'all' || (filter === 'done') === r.done);
  const title = frame ? frame.name : read.pageName;
  const onLayer = editing ? editing.layer : target ? target.name : '';

  if (!frame && rows.length === 0) {
    return (
      <Body>
        <Empty icon="note" title="Select a layer to write a note on" hint="Notes get a number on the canvas and a list beside the frame. They stay with the layer when it moves." />
      </Body>
    );
  }

  return (
    <>
      <Body>
        {frame && read.drawing && <NoteStage drawing={read.drawing} rows={rows} places={read.places} outline={read.outline} active={active} onPick={pick} />}
        {read.stale && (
          <Notice kind="warn">
            <span class="handoff-stale">
              The markers on the canvas are out of date.
              <Button size="s" disabled={busy} onClick={() => patchShow({})}>
                Update
              </Button>
            </span>
          </Notice>
        )}
        {onLayer !== '' && (
          <div class="k-stack">
            <div class="handoff-on">
              <span class="k-muted">{editing ? `Note ${editing.number} on` : 'New note on'}</span>
              <b title={onLayer}>{onLayer}</b>
            </div>
            <div class="k-chips" role="radiogroup" aria-label="Kind of note">
              {NOTE_KINDS.map((k) => (
                <Chip key={k.value} selected={k.value === kind} onClick={() => setKind(k.value)}>
                  <i class="handoff-dot" style={{ background: k.hex }} />
                  {k.label}
                </Chip>
              ))}
            </div>
            <TextArea rows={3} value={text} placeholder={HINTS[kind]} onInput={setText} />
          </div>
        )}
        {rows.length > 0 && (
          <div>
            <SectionHeader title={frame ? 'In this frame' : `On ${read.pageName}`}>
              <IconButton size="s" icon="copy" label="Copy all as Markdown" onClick={() => copy(notesMarkdown(rows, title), 'the notes as Markdown')} />
            </SectionHeader>
            {rows.length > 4 && <Segmented value={filter} options={filters} onChange={setFilter} />}
            {listed.map((row, i) => (
              <div key={rowKey(row)}>
                {!frame && (i === 0 || listed[i - 1].frameId !== row.frameId) && <div class="handoff-notes-frame">{row.frame}</div>}
                <Row
                  compact
                  selected={rowKey(row) === active}
                  onClick={() => pick(row)}
                  hint={row.text}
                  lead={
                    <span class="handoff-number" style={{ background: noteColour(row) }}>
                      {row.number}
                    </span>
                  }
                  title={row.text}
                  sub={`${kindOf(row.kind).label} · ${row.layer}`}
                  trail={row.done && <Badge kind="pass">Done</Badge>}
                />
                {rowKey(row) === active && (row.text.length > LONG || row.text.indexOf('\n') !== -1) && <div class="handoff-note-text">{row.text}</div>}
                {rowKey(row) === active && (
                  <div class="handoff-note-tools">
                    <Button size="s" icon={row.done ? 'refresh' : 'check'} disabled={busy} onClick={() => change(row, { done: !row.done })}>
                      {row.done ? 'Open again' : 'Mark done'}
                    </Button>
                    <span />
                    <IconButton size="s" icon="arrow-up" label="Move up" disabled={busy || row.number === 1} onClick={() => move(row, -1)} />
                    <IconButton size="s" icon="arrow-down" label="Move down" disabled={busy || row.number === rows.filter((r) => r.frameId === row.frameId).length} onClick={() => move(row, 1)} />
                    <IconButton size="s" icon="edit" label="Edit" disabled={busy} onClick={() => edit(row)} />
                    <IconButton size="s" icon="trash" label="Delete" disabled={busy} onClick={() => remove(row)} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {rows.length > 0 && (
          <div class="handoff-pair">
            <Button icon="download" onClick={() => saveFile(`${safeName(title)}-notes.md`, notesMarkdown(rows, title), 'text/markdown')}>
              Markdown
            </Button>
            <Button icon="download" onClick={() => saveFile(`${safeName(title)}-notes.csv`, notesCsv(rows), 'text/csv')}>
              CSV
            </Button>
          </div>
        )}
        {frame && (
          <div>
            <SectionHeader title="On the canvas" />
            <Toggle label="Numbered markers on the layers" checked={show.markers} onChange={(markers) => patchShow({ markers })} />
            <Toggle label="List beside the frame" checked={show.list} onChange={(list) => patchShow({ list })} />
            {read.native && <Toggle label="Open notes as Figma annotations" checked={show.native} onChange={(native) => patchShow({ native })} />}
          </div>
        )}
      </Body>
      <Footer meta={rows.length > 0 ? openAndDone(rows) : 'No notes yet'}>
        {editing && <Button onClick={stop}>Cancel</Button>}
        <Button variant="primary" disabled={busy || onLayer === '' || text.trim() === ''} onClick={save}>
          {editing ? 'Save note' : 'Add note'}
        </Button>
      </Footer>
    </>
  );
}
