// Annotations, UI side: the frame with its landmarks, headings and pictures outlined, a list to confirm or correct them,
// and the hand-off: on the canvas, in Figma's annotations, as Markdown or as HTML.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Card, CodeBlock, Empty, Field, Footer, Icon, IconButton, Notice, Progress, PropertyRow, Row, SectionHeader, Segmented, Thumb, Toggle, copyText, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { LongList, Loading } from '../components/parts';
import { asBytes, decodeImage, Picture } from '../components/pictures';
import { useHandover, useScan } from '../components/scan';
import {
  LANDMARKS,
  altState,
  confirmed,
  countNotes,
  headingFlags,
  landmarkFlags,
  landmarkInfo,
  notesToHtml,
  notesToMarkdown,
  sortImages,
  type Flag,
  type HeadingItem,
  type ImageItem,
  type LandmarkItem,
  type NoteItem,
  type NoteKind,
  type Notes,
} from '../lib/annotate';
import { scanLabel } from '../lib/scope';
import type { NoteChange, NoteValue, PlaceMode } from './annotate.main';

type View = NoteKind | 'handoff';
type Format = 'markdown' | 'html';

const NONE: Notes = { landmarks: [], headings: [], images: [] };
const NOUN: Record<NoteKind, string> = { landmark: 'landmark', heading: 'heading', image: 'image' };
const PLACED_TEXT: Record<PlaceMode, string> = { over: 'over the frame', beside: 'beside the frame', figma: 'as Figma annotations' };

const listOf = (notes: Notes, kind: NoteKind): NoteItem[] => (kind === 'landmark' ? notes.landmarks : kind === 'heading' ? notes.headings : notes.images);

function valueOf(item: NoteItem): NoteValue {
  if (item.kind === 'landmark') return { role: item.role, label: item.label };
  if (item.kind === 'heading') return { level: item.level };
  return { alt: item.alt, decorative: item.decorative };
}

/** The lists with one item changed, or taken out when `next` is null. */
function withItem(notes: Notes, item: NoteItem, next: NoteItem | null): Notes {
  const swap = <T extends NoteItem>(list: T[]): T[] => {
    const out: T[] = [];
    for (const i of list) {
      if (i.id !== item.id) out.push(i);
      else if (next) out.push(next as T);
    }
    return out;
  };
  if (item.kind === 'landmark') return { ...notes, landmarks: swap(notes.landmarks) };
  if (item.kind === 'heading') return { ...notes, headings: swap(notes.headings) };
  return { ...notes, images: swap(notes.images) };
}

const tagOf = (item: NoteItem): string => (item.kind === 'landmark' ? landmarkInfo(item.role).label : item.kind === 'heading' ? `h${item.level}` : altState(item).text);

/** The frame at panel width, scrolling when it is taller than the stage, with one kind of note outlined on it. */
function Sheet(props: { image: ImageData | null; width: number; height: number; items: ReadonlyArray<NoteItem>; open: string | null; onOpen: (item: NoteItem) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const shown = 336;
  const k = shown / Math.max(1, props.width);
  const height = Math.round(props.height * k);
  const target = props.items.find((i) => i.id === props.open);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !target) return;
    const top = target.y * k;
    if (top < el.scrollTop + 16 || top + 24 > el.scrollTop + el.clientHeight) el.scrollTop = Math.max(0, top - 32);
  }, [props.open]);
  return (
    <div class="audit-sheet" ref={box} style={{ height: `${Math.min(214, height)}px` }}>
      <div style={{ position: 'relative', height: `${height}px` }}>
        {props.image && <Picture image={props.image} style={{ width: '100%', height: '100%', display: 'block' }} />}
        {props.items.map((i) => (
          <button
            key={i.id}
            type="button"
            class={`audit-box${i.guess ? ' is-guess' : ''}${i.id === props.open ? ' is-open' : ''}${i.height * k < 48 && i.y * k > 14 ? ' is-above' : ''}`}
            title={`${tagOf(i)}: ${i.name}`}
            style={{ left: `${i.x * k}px`, top: `${i.y * k}px`, width: `${Math.max(6, i.width * k)}px`, height: `${Math.max(6, i.height * k)}px` }}
            onClick={() => props.onOpen(i)}
          >
            <span>{tagOf(i)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Small pictures of the image layers, asked for a few at a time while the images are on show. */
function useThumbs(ids: string[], on: boolean): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  useEffect(() => {
    if (!on) return;
    const wanted = ids.filter((id) => !asked.current.has(id)).slice(0, 120);
    wanted.forEach((id) => asked.current.add(id));
    const next = () => {
      const batch = wanted.splice(0, 12);
      if (batch.length === 0 || !alive.current) return;
      client.call('annotate.thumbs', { ids: batch }).then(
        (list) => {
          if (!alive.current) return;
          setUrls((old) => {
            const out = { ...old };
            for (const t of list) out[t.id] = URL.createObjectURL(new Blob([asBytes(t.bytes) as BlobPart], { type: 'image/png' }));
            return out;
          });
          next();
        },
        () => undefined,
      );
    };
    next();
  }, [ids.join(' '), on]);
  return urls;
}

export function Annotate() {
  const toast = useToast();
  const sel = useSelection();
  const scan = useScan((scope) => client.call('annotate.read', { scope }));
  const [stored, setStored] = useStored<View>('annotate.view', 'landmark');
  const [picked, setPicked] = useState<View | null>(useHandover().view === 'heading' ? 'heading' : null);
  const view = picked || stored;
  const setView = (next: View) => {
    setPicked(next);
    setStored(next);
  };
  const [mode, setMode] = useStored<PlaceMode>('annotate.mode', 'over');
  const [format, setFormat] = useStored<Format>('annotate.format', 'markdown');
  const [notes, setNotes] = useState<Notes>(NONE);
  const [placed, setPlaced] = useState(false);
  const [image, setImage] = useState<ImageData | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const data = scan.data;
  const busy = scan.busy || working;
  const thumbs = useThumbs(
    notes.images.map((i) => i.id),
    view === 'image',
  );

  useLayoutEffect(() => {
    if (!data) return;
    setNotes(data.notes);
    setPlaced(data.placed !== null);
  }, [data]);

  const frameId = data ? data.frame.id : '';
  useEffect(() => {
    if (!frameId) return;
    let live = true;
    client
      .call('annotate.picture', { id: frameId })
      .then((res) => decodeImage(res.bytes))
      .then((picture) => live && setImage(picture))
      // The outlines still show where everything is without the picture.
      .catch(() => live && setImage(null));
    return () => {
      live = false;
    };
  }, [data]);

  const sure = useMemo(() => confirmed(notes), [notes]);
  const output = useMemo(() => (data ? (format === 'markdown' ? notesToMarkdown(data.frame.name, sure) : notesToHtml(sure)) : ''), [sure, format, data]);

  if (!data) {
    return (
      <>
        <Body flush>
          {scan.busy ? (
            <Loading text="Reading the structure" part={scan.progress ? scan.progress.part : undefined} />
          ) : (
            <Empty icon="notes" title="Select a frame" hint={sel.count > 0 && scan.error ? scan.error : 'Select one frame to mark its landmarks, headings and images.'}>
              <Button size="s" onClick={scan.rescan}>
                Read selection
              </Button>
            </Empty>
          )}
        </Body>
        <Footer meta={sel.count === 1 ? sel.names[0] : 'Select one frame'} />
      </>
    );
  }

  const fail = (err: Error) => {
    setWorking(false);
    toast(err.message, true);
  };
  // The list answers at once and the layer is written behind it. When that fails, the frame is read again.
  const save = (changes: NoteChange[]) =>
    client.call('annotate.save', { changes }).then(
      (saved) => {
        if (saved < changes.length) toast(`${pluralize(changes.length - saved, 'layer')} no longer in the file. Read the frame again.`, true);
      },
      (err: Error) => {
        toast(err.message, true);
        scan.run([data.frame.id]);
      },
    );
  const update = (item: NoteItem, next: NoteItem) => {
    setNotes(withItem(notes, item, next));
    save([{ id: item.id, kind: item.kind, note: valueOf(next) }]);
  };
  const dismiss = (item: NoteItem) => {
    setNotes(withItem(notes, item, null));
    save([{ id: item.id, kind: item.kind, note: null }]);
  };
  const confirmAll = (items: ReadonlyArray<NoteItem>) => {
    let next = notes;
    for (const i of items) next = withItem(next, i, { ...i, guess: false } as NoteItem);
    setNotes(next);
    save(items.map((i) => ({ id: i.id, kind: i.kind, note: valueOf(i) })));
  };
  const show = (item: NoteItem) => {
    setOpen(open === item.id ? null : item.id);
    if (open !== item.id) scan.focus([item.id]);
  };
  const add = (kind: NoteKind) => {
    if (busy) return;
    setWorking(true);
    client.call('annotate.add', { frame: data.frame.id, kind }).then((res) => {
      setWorking(false);
      if (res.added > 0) {
        toast(`Added ${pluralize(res.added, NOUN[kind])}`);
        scan.run([data.frame.id]);
      } else toast(res.unfit > 0 ? (kind === 'heading' ? 'Only text layers can be headings.' : 'Only frames, groups and instances can be landmarks.') : `Select a layer inside ${data.frame.name} first.`, true);
    }, fail);
  };
  const place = () => {
    if (busy) return;
    setWorking(true);
    client.call('annotate.place', { frame: data.frame.id, mode }).then((res) => {
      setWorking(false);
      setPlaced(true);
      if (res.count === 0) toast('Figma took no annotation on these layers.', true);
      else toast(`Placed ${pluralize(res.count, 'note')} ${PLACED_TEXT[mode]}${res.skipped > 0 ? `. ${pluralize(res.skipped, 'layer')} cannot take one` : ''}`);
    }, fail);
  };
  const remove = () => {
    if (busy) return;
    setWorking(true);
    client.call('annotate.remove', { frame: data.frame.id }).then((res) => {
      setWorking(false);
      setPlaced(false);
      toast(res.removed > 0 ? 'Removed from the canvas. The notes stay on the layers.' : 'There was nothing on the canvas');
    }, fail);
  };

  const total = countNotes(sure);
  const kind: NoteKind = view === 'handoff' ? 'landmark' : view;
  const items = kind === 'image' ? sortImages(notes.images) : listOf(notes, kind);
  const guesses = items.filter((i) => i.guess && !(i.kind === 'image' && altState(i).state === 'missing'));
  const flags: Flag[] = kind === 'landmark' ? landmarkFlags(notes.landmarks) : kind === 'heading' ? headingFlags(notes.headings) : [];
  const flagOf = (id: string) => flags.find((f) => f.id === id);
  const views: ReadonlyArray<Option<View>> = [
    { value: 'landmark', label: 'Landmarks' },
    { value: 'heading', label: 'Headings' },
    { value: 'image', label: 'Images' },
    { value: 'handoff', label: 'Hand off' },
  ];

  const landmarkRow = (item: LandmarkItem) => {
    const flag = flagOf(item.id);
    const selected = open === item.id;
    return (
      <div key={item.id} class={selected ? 'audit-open' : undefined}>
        <Row
          title={item.label || item.name}
          sub={item.guess ? `Guess: ${item.why.toLowerCase()}` : item.label ? item.name : landmarkInfo(item.role).hint}
          hint={item.path}
          selected={selected}
          checked={!item.guess}
          onCheck={(on) => update(item, { ...item, guess: !on })}
          trail={
            <span class="audit-side">
              {flag && <Badge kind="warn">{flag.text}</Badge>}
              <MiniSelect label={`Landmark of ${item.name}`} value={item.role} options={LANDMARKS} onChange={(role) => update(item, { ...item, role, guess: false })} />
              <IconButton size="s" icon="x" label={`${item.name} is not a landmark`} onClick={() => dismiss(item)} />
            </span>
          }
          onClick={() => show(item)}
        />
        {selected && (
          <div class="audit-detail is-check">
            <Late value={item.label} label="Name" placeholder={item.role === 'navigation' ? 'Primary' : 'What a screen reader says'} onDone={(label) => update(item, { ...item, label, guess: false })} />
          </div>
        )}
      </div>
    );
  };

  const headingRow = (item: HeadingItem) => {
    const flag = flagOf(item.id);
    return (
      <Row
        key={item.id}
        title={<span style={{ paddingLeft: `${(item.level - 1) * 10}px` }}>{item.text}</span>}
        sub={<span style={{ paddingLeft: `${(item.level - 1) * 10}px` }}>{item.guess ? `Guess: ${item.why}` : item.path}</span>}
        hint={item.path}
        selected={open === item.id}
        checked={!item.guess}
        onCheck={(on) => update(item, { ...item, guess: !on })}
        trail={
          <span class="audit-side">
            {flag && <Badge kind="warn">{flag.text}</Badge>}
            <MiniSelect label={`Level of ${item.text}`} value={String(item.level)} options={[1, 2, 3, 4, 5, 6].map((l) => ({ value: String(l), label: `h${l}` }))} onChange={(l) => update(item, { ...item, level: Number(l), guess: false })} />
            <IconButton size="s" icon="x" label={`${item.text} is not a heading`} onClick={() => dismiss(item)} />
          </span>
        }
        onClick={() => show(item)}
      />
    );
  };

  const imageRow = (item: ImageItem) => {
    const { state, text } = altState(item);
    const selected = open === item.id;
    return (
      <div key={item.id} class={selected ? 'audit-open' : undefined}>
        <Row
          lead={<Thumb src={thumbs[item.id]} icon="image" size={36} contain bordered />}
          title={item.name}
          sub={item.guess && item.decorative ? `Guess: ${item.why.toLowerCase()}` : item.alt || (item.decorative ? 'Skipped by screen readers' : 'No alt text yet')}
          hint={item.path}
          selected={selected}
          trail={<Badge kind={state === 'missing' ? 'fail' : state === 'weak' || item.guess ? 'warn' : state === 'described' ? 'pass' : 'neutral'}>{text}</Badge>}
          onClick={() => show(item)}
        />
        {selected && (
          <div class="audit-detail is-flat">
            {!item.decorative && <Late value={item.alt} label="Alt text" stacked placeholder="What the picture shows, in one sentence" onDone={(alt) => update(item, { ...item, alt, guess: false })} />}
            <Toggle label="Decorative, says nothing" checked={item.decorative} onChange={(decorative) => update(item, { ...item, decorative, guess: false })} />
            <span class="audit-actions">
              {item.guess && item.decorative && (
                <Button size="s" onClick={() => update(item, { ...item, guess: false })}>
                  Confirm
                </Button>
              )}
              <Button size="s" variant="quiet" onClick={() => dismiss(item)}>
                Not an image
              </Button>
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <Body flush>
        <div class="audit-top">
          <Segmented value={view} options={views} onChange={setView} />
          {busy && <Progress value={working || !scan.progress ? undefined : scan.progress.part} />}
          {view !== 'handoff' && <Sheet image={image} width={data.frame.width} height={data.frame.height} items={items} open={open} onOpen={show} />}
        </div>

        {view !== 'handoff' && (
          <>
            <SectionHeader inset title={kind === 'image' ? `${pluralize(items.length, 'image')}, ${items.filter((i) => i.kind === 'image' && altState(i).state === 'missing').length} without alt text` : pluralize(items.length, NOUN[kind])}>
              {guesses.length > 0 && (
                <Button size="s" onClick={() => confirmAll(guesses)}>
                  Confirm {guesses.length === 1 ? 'the guess' : `all ${guesses.length} guesses`}
                </Button>
              )}
            </SectionHeader>
            {flags
              .filter((f) => f.id === null)
              .map((f) => (
                <div class="audit-end" key={f.text}>
                  <Notice kind="warn">{f.text}</Notice>
                </div>
              ))}
            {items.length === 0 && <Empty icon={kind === 'image' ? 'image' : kind === 'heading' ? 'heading' : 'layout'} title={`No ${NOUN[kind]}s found`} hint={`Select ${kind === 'heading' ? 'a text layer' : 'a layer'} inside ${data.frame.name} and add it.`} />}
            {kind === 'landmark' && <LongList items={items as LandmarkItem[]} row={landmarkRow} />}
            {kind === 'heading' && <LongList items={items as HeadingItem[]} row={headingRow} />}
            {kind === 'image' && <LongList items={items as ImageItem[]} row={imageRow} />}
            <div class="audit-more">
              <Button size="s" icon="plus" disabled={busy || sel.count === 0} onClick={() => add(kind)}>
                Add selected {sel.count > 1 ? 'layers' : 'layer'}
              </Button>
            </div>
          </>
        )}

        {view === 'handoff' && (
          <div class="audit-end">
            {total === 0 ? (
              <Empty icon="notes" title="Nothing confirmed yet" hint="Tick the guesses that are right. Only confirmed notes are handed over.">
                <Button size="s" onClick={() => setView('landmark')}>
                  Go to landmarks
                </Button>
              </Empty>
            ) : (
              <>
                <PropertyRow label="Place">
                  <Segmented
                    value={mode}
                    options={[
                      { value: 'over', label: 'Over' },
                      { value: 'beside', label: 'Beside' },
                      { value: 'figma', label: 'In Figma' },
                    ]}
                    onChange={setMode}
                  />
                </PropertyRow>
                <PropertyRow label="Copy as" value={<IconButton icon="copy" label={`Copy the ${format === 'markdown' ? 'Markdown' : 'HTML'}`} onClick={() => (copyText(output) ? toast('Copied') : toast('Could not copy. Select the text and copy it yourself.', true))} />}>
                  <Segmented
                    value={format}
                    options={[
                      { value: 'markdown', label: 'Markdown' },
                      { value: 'html', label: 'HTML' },
                    ]}
                    onChange={setFormat}
                  />
                </PropertyRow>
                <CodeBlock code={output} />
                {placed && (
                  <Card row>
                    <span class="k-grow">Notes are on the canvas</span>
                    <Button size="s" disabled={busy} onClick={remove}>
                      Remove
                    </Button>
                  </Card>
                )}
                {countNotes(notes) > total && <Notice>{pluralize(countNotes(notes) - total, 'note')} not confirmed and left out.</Notice>}
              </>
            )}
          </div>
        )}
      </Body>
      <Footer meta={`${data.frame.name}, ${total} confirmed`}>
        <Button disabled={busy} onClick={scan.rescan}>
          {scan.moved && sel.count > 0 ? 'Use selection' : scanLabel(false, 0)}
        </Button>
        <Button variant="primary" disabled={busy || total === 0} title={total === 0 ? 'Confirm at least one note first' : `Placed ${PLACED_TEXT[mode]}. Placing again updates the same notes.`} onClick={place}>
          {total > 0 ? `Place ${pluralize(total, 'note')}` : 'Place'}
        </Button>
      </Footer>
    </>
  );
}

/** A small select for the end of a row. */
function MiniSelect<T extends string>(props: { label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void }) {
  return (
    <span class="k-input audit-mini">
      <select value={props.value} aria-label={props.label} title={props.label} onChange={(e) => props.onChange((e.currentTarget as HTMLSelectElement).value as T)}>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevron-down" size={12} />
    </span>
  );
}

/** A text box that saves when you leave it or press Enter, so a layer is not rewritten with every letter. */
function Late(props: { label: string; value: string; placeholder?: string; stacked?: boolean; onDone: (value: string) => void }) {
  const [text, setText] = useState(props.value);
  const latest = useRef({ text, value: props.value, onDone: props.onDone });
  latest.current = { text, value: props.value, onDone: props.onDone };
  useEffect(() => setText(props.value), [props.value]);
  const done = () => {
    const now = latest.current;
    if (now.text.trim() !== now.value) now.onDone(now.text.trim());
  };
  // Closing the row takes the box away before it loses focus.
  useEffect(() => () => done(), []);
  return <Field label={props.label} stacked={props.stacked} value={text} placeholder={props.placeholder} onInput={setText} onEnter={done} onLeave={done} />;
}
