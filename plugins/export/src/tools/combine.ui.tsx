// One file, UI side: many frames become a PDF, a PowerPoint file, a GIF or one picture.
import { Body, Button, Chip, ColorField, Field, Footer, Notice, NumberField, Progress, PropertyRow, Segmented, Select, Slider, useBoot, useStored, useToast, useToolStart, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Outcome, savedText } from '../components/Outcome';
import { SaveSheet } from '../components/SaveSheet';
import { InsideNotice, NoFrames, ScopeBar } from '../components/ScopeBar';
import { Sorter } from '../components/Sorter';
import type { BoardLayout } from '../lib/board';
import { OUT_TOKENS, OUT_TOKEN_HINT, unknownOutTokens } from '../lib/outname';
import { fileBase } from '../lib/paths';
import type { PdfMode } from '../lib/pdf';
import { lostFrames, lostNote, nameList } from '../lib/saved';
import { sameSize, type SheetSize } from '../lib/sheet';
import { useEditing, useFrameSet } from '../ui/frameset';
import { useTask } from '../ui/hooks';
import { COMBINE_DEFAULTS, combineOptions, groupsOf, runCombine, type CombineKind, type CombineOptions, type GifOptions, type ImageOptions, type PdfOptions } from '../ui/jobs/combine';
import type { JobResult } from '../ui/jobs/job';
import { saveAll } from '../ui/zip';

const KINDS: ReadonlyArray<Option<CombineKind>> = [
  { value: 'pdf', label: 'PDF' },
  { value: 'pptx', label: 'PowerPoint' },
  { value: 'gif', label: 'GIF' },
  { value: 'image', label: 'Picture' },
];
const MODES: ReadonlyArray<Option<PdfMode>> = [
  { value: 'smaller', label: 'Smaller file' },
  { value: 'vector', label: 'Full quality' },
  { value: 'flat', label: 'Flat pictures' },
];
const MODE_HINT: Record<PdfMode, string> = {
  smaller: 'Text and shapes stay sharp and selectable. Only pictures shrink.',
  vector: 'Everything exactly as Figma writes it. Pictures can make it large.',
  flat: 'Each page is one picture, so text cannot be selected or edited.',
};
const SHEETS: ReadonlyArray<Option<SheetSize>> = [
  { value: 'frame', label: 'Size as designed' },
  { value: 'first', label: 'All like the first' },
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'US Letter' },
  { value: 'wide', label: '16:9 slide' },
];
const DENSITIES: ReadonlyArray<Option> = [
  { value: '1', label: '72 dpi' },
  { value: '1.5', label: '108 dpi' },
  { value: '2', label: '144 dpi' },
  { value: '3', label: '216 dpi' },
  { value: '4', label: '288 dpi' },
];
const LAYOUTS: ReadonlyArray<Option<BoardLayout>> = [
  { value: 'column', label: 'Column' },
  { value: 'row', label: 'Row' },
  { value: 'grid', label: 'Grid' },
];
const PICTURES: ReadonlyArray<Option<ImageOptions['format']>> = [
  { value: 'png', label: 'PNG' },
  { value: 'jpg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
];
const NOUN: Record<CombineKind, string> = { pdf: 'page', pptx: 'slide', gif: 'frame', image: 'frame' };

const isKind = (value: unknown): value is CombineKind => KINDS.some((k) => k.value === value);

export function Combine() {
  const toast = useToast();
  const boot = useBoot();
  const editing = useEditing();
  const start = useToolStart();
  const [stored, setStored, ready] = useStored<Partial<CombineOptions>>('combine.settings', COMBINE_DEFAULTS);
  // A saved export that is being edited keeps its settings to itself.
  const [edited, setEdited] = useState(() => combineOptions(editing ? editing.options : null));
  const options = useMemo(() => (editing ? edited : combineOptions(stored)), [edited, stored]);
  const set = (next: CombineOptions) => (editing ? setEdited(next) : setStored(next));
  // "PDF from frames" in the plugin menu opens this tool with PDF picked.
  useEffect(() => {
    if (ready && isKind(start) && start !== options.kind) set({ ...options, kind: start });
  }, [ready]);

  const task = useTask();
  const { busy } = task.state;
  const frames = useFrameSet('box', { hold: busy });
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [naming, setNaming] = useState(false);
  const [author, setAuthor] = useState(false);
  const [done, setDone] = useState<{ key: string; result: JobResult } | null>(null);
  const { picked, pages, list } = frames;

  const patch = (next: Partial<CombineOptions>) => set({ ...options, ...next });
  const pdf = (next: Partial<PdfOptions>) => patch({ pdf: { ...options.pdf, ...next } });
  const gif = (next: Partial<GifOptions>) => patch({ gif: { ...options.gif, ...next } });
  const image = (next: Partial<ImageOptions>) => patch({ image: { ...options.image, ...next } });

  const noun = NOUN[options.kind];
  const key = JSON.stringify([options, picked.map((p) => [p.id, p.width, p.height])]);
  const result = done && done.key === key ? done.result : null;
  const needsPassword = options.kind === 'pdf' && options.pdf.locked && password === '';
  const extension = options.kind === 'image' ? options.image.format : options.kind;
  const mixed = picked.length > 1 && picked.some((p) => !sameSize(p, picked[0]));
  const unknown = unknownOutTokens(options.name);
  const { by, groups } = useMemo(() => groupsOf(picked), [picked]);
  const lost = editing && list && frames.scope.kind === 'picked' ? lostFrames(editing, list.layers) : [];

  const run = async () => {
    if (busy || picked.length === 0 || needsPassword) return;
    setDone(null);
    task.start(picked.length, 'Looking at the frames');
    try {
      const { layers, lost } = await frames.again();
      const made = await runCombine({ layers, options, fileName: boot.fileName, run: editing ? editing.runs + 1 : 1, steps: task }, password);
      if (task.stopped()) return;
      if (made.files.length === 0) {
        toast(made.failed[0] || 'Nothing could be exported.', true);
        return;
      }
      if (lost.length > 0) made.notes.push(lostNote(lost));
      saveAll(`${fileBase(boot.fileName, 'frames')}.zip`, made.files);
      setDone({ key, result: made });
      toast(...savedText(made, made.files.length === 1 ? made.files[0].name : pluralize(made.files.length, 'file'), noun));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      task.finish();
    }
  };

  const header = (
    <div class="export-top">
      <Segmented value={options.kind} options={KINDS} onChange={(kind) => !busy && patch({ kind })} />
      <ScopeBar frames={frames} locked={busy} />
    </div>
  );
  if (list && pages.length === 0 && !busy) {
    return (
      <>
        {header}
        <NoFrames frames={frames} title="Select the frames to put together" hint="Pick frames or a whole section on the canvas, or take every frame at once." />
      </>
    );
  }

  const p = options.pdf;
  const settings = {
    pdf: () => (
      <>
        <div class="export-pair">
          <Select hint="How the file is made" value={p.mode} options={MODES} onChange={(mode) => pdf({ mode })} />
          <Select hint="Page size" value={p.print ? 'frame' : p.sheet} options={SHEETS} disabled={p.print} onChange={(sheet) => pdf({ sheet })} />
        </div>
        {p.mode === 'vector' ? (
          <span class="export-hint">{MODE_HINT.vector}</span>
        ) : (
          <div class="export-quality" title={MODE_HINT[p.mode]}>
            <Slider label="Pictures" value={p.quality} min={30} max={100} onInput={(quality) => pdf({ quality })} />
            <Select hint="Resolution of pictures" value={String(p.density)} options={DENSITIES} onChange={(density) => pdf({ density: parseFloat(density) })} />
          </div>
        )}
        <div class="k-chips">
          <Chip selected={p.links} title="Web links, links to other frames and prototype clicks work in the PDF" onClick={() => pdf({ links: !p.links })}>
            Links
          </Chip>
          <Chip selected={p.bookmarks} title="An outline of the frame names, grouped by section" onClick={() => pdf({ bookmarks: !p.bookmarks })}>
            Outline
          </Chip>
          <Chip selected={p.locked} title="The file asks for a password before it opens" onClick={() => pdf({ locked: !p.locked })}>
            Password
          </Chip>
          <Chip selected={p.print} title="Bleed and crop marks for a print shop" onClick={() => pdf({ print: !p.print })}>
            Bleed
          </Chip>
          <Chip selected={p.limit > 0} title="Shrinks pictures until the file is small enough" onClick={() => pdf({ limit: p.limit > 0 ? 0 : 10 })}>
            Max size
          </Chip>
          <Chip selected={author || p.author !== ''} title="Author in the file's details" onClick={() => (author || p.author !== '' ? (setAuthor(false), pdf({ author: '' })) : setAuthor(true))}>
            Author
          </Chip>
        </div>
        {p.locked && <Field label="Password" type="password" value={password} placeholder="Asked for on every run, never kept" onInput={setPassword} />}
        {p.print && (
          <PropertyRow label="Bleed">
            <NumberField value={p.bleed} min={0} max={25} step={0.5} suffix="mm" onInput={(bleed) => pdf({ bleed })} />
            <Chip selected={p.marks} onClick={() => pdf({ marks: !p.marks })}>
              Crop marks
            </Chip>
            <Chip selected={p.bleedIncluded} title="On: the frames are drawn with the bleed on them. Off: their edges are mirrored outwards." onClick={() => pdf({ bleedIncluded: !p.bleedIncluded })}>
              In frame
            </Chip>
          </PropertyRow>
        )}
        {p.limit > 0 && (
          <PropertyRow label="No larger than">
            <NumberField value={p.limit} min={1} max={500} suffix="MB" onInput={(limit) => pdf({ limit })} />
            <Chip selected={p.limit === 10} title="What most mail servers take" onClick={() => pdf({ limit: 10 })}>
              Email
            </Chip>
            <Chip selected={p.limit === 100} title="The largest document LinkedIn takes" onClick={() => pdf({ limit: 100 })}>
              LinkedIn
            </Chip>
          </PropertyRow>
        )}
        {(author || p.author !== '') && <Field label="Author" value={p.author} placeholder="Name" onInput={(text) => pdf({ author: text })} />}
      </>
    ),
    pptx: () => (
      <>
        <Segmented
          value={options.pptx.mode}
          options={[
            { value: 'text', label: 'Text you can edit' },
            { value: 'image', label: 'Pictures' },
          ]}
          onChange={(mode) => patch({ pptx: { mode } })}
        />
        <span class="export-hint is-wrap">{options.pptx.mode === 'text' ? 'Everything but the text is one picture behind it. Fonts come from the machine that opens the file.' : 'Each slide is one picture, exactly like its frame.'}</span>
      </>
    ),
    gif: () => (
      <>
        <div class="export-pair">
          <NumberField label="Show for" value={options.gif.seconds} min={0.05} max={60} step={0.1} suffix="s" onInput={(seconds) => gif({ seconds })} />
          <NumberField label="Width" value={options.gif.width} min={16} max={2400} suffix="px" onInput={(width) => gif({ width })} />
        </div>
        <div class="k-chips">
          <Chip selected={options.gif.loop} onClick={() => gif({ loop: !options.gif.loop })}>
            Loop
          </Chip>
          <Chip selected={options.gif.dither} title="Mixes dots of the 256 colours a GIF can have. Better for photos, larger for flat colour." onClick={() => gif({ dither: !options.gif.dither })}>
            Smooth photos
          </Chip>
        </div>
      </>
    ),
    image: () => (
      <>
        <div class="export-pair is-wide">
          <Segmented value={options.image.layout} options={LAYOUTS} onChange={(layout) => image({ layout })} />
          <Select hint="File format" value={options.image.format} options={PICTURES} onChange={(format) => image({ format })} />
        </div>
        <div class="export-three">
          <NumberField label={options.image.layout === 'row' ? 'Height' : 'Width'} value={options.image.size} min={64} max={8192} onInput={(size) => image({ size })} />
          <NumberField label="Gap" value={options.image.gap} min={0} max={1000} onInput={(gap) => image({ gap })} />
          <NumberField label="Edge" value={options.image.margin} min={0} max={1000} onInput={(margin) => image({ margin })} />
        </div>
        {(options.image.gap > 0 || options.image.margin > 0 || options.image.layout === 'grid') && <ColorField label="Behind" value={options.image.background} onInput={(background) => image({ background })} />}
      </>
    ),
  }[options.kind];

  const meta = busy ? `${Math.min(task.state.done + 1, task.state.total)} of ${task.state.total} \u00b7 ${task.state.label}` : needsPassword ? 'Type a password first' : pages.length > picked.length ? `${pages.length - picked.length} left out` : '';

  return (
    <>
      {header}
      <Body>
        <Sorter frames={frames} locked={busy} noun={noun} />
        {frames.error && <Notice kind="warn">{frames.error}</Notice>}
        <InsideNotice frames={frames} />
        {lost.length > 0 && <Notice kind="warn">Deleted or hidden since it was saved: {nameList(lost, 8)}.</Notice>}
        {list && list.skipped > 0 && frames.scope.kind === 'selection' && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
        {mixed && options.kind !== 'image' && !(options.kind === 'pdf' && (p.sheet !== 'frame' || p.print)) && (
          <Notice>{options.kind === 'pdf' ? 'These frames have different sizes, and so will the pages. LinkedIn wants one size.' : `Frames of another shape than the first are centred on ${options.kind === 'gif' ? 'the picture' : 'the slide'}.`}</Notice>
        )}
        {options.kind === 'pdf' && p.print && <Notice>Colours are RGB. Figma gives plugins no CMYK, so ask your print shop to convert them.</Notice>}
        {result && <Outcome result={result} noun={noun} />}
      </Body>
      {saving ? (
        <SaveSheet frames={frames} tool="combine" options={options} suggestion={picked.length > 0 ? `${boot.fileName} ${KINDS.find((k) => k.value === options.kind)?.label ?? ''}` : ''} onClose={() => setSaving(false)} />
      ) : (
        <>
          <div class="export-dock">
            {busy ? (
              <Progress value={task.progress} />
            ) : (
              <>
                {settings()}
                {by !== '' && groups.length > 1 && (
                  <div class="k-chips">
                    <Chip selected={options.split} title={`Frames of each ${by} go into a file of their own`} onClick={() => patch({ split: !options.split })}>
                      One file per {by}, {groups.length} in all
                    </Chip>
                  </div>
                )}
                <div onFocusIn={() => setNaming(true)}>
                  <Field label="Name" value={options.name} placeholder={picked.length > 0 ? picked[0].name : 'File name'} suffix={`.${extension}`} onInput={(name) => patch({ name })} />
                </div>
                {naming && (
                  <div class="k-chips">
                    {OUT_TOKENS.map((token) => (
                      <Chip key={token} title={OUT_TOKEN_HINT[token]} onClick={() => patch({ name: `${options.name}{${token}}` })}>
                        {`{${token}}`}
                      </Chip>
                    ))}
                  </div>
                )}
                {unknown.length > 0 && <Notice kind="warn">Not known, so kept as typed: {unknown.join(' ')}</Notice>}
              </>
            )}
          </div>
          <Footer meta={meta}>
            {busy ? <Button onClick={task.stop}>Stop</Button> : <Button icon="save" title="Keeps the frames, their order, the settings and the name, to run again from Saved exports" disabled={picked.length === 0} onClick={() => setSaving(true)}>{editing ? 'Update' : 'Save setup'}</Button>}
            <Button variant="primary" disabled={busy || picked.length === 0 || needsPassword} onClick={run}>
              {picked.length === 0 ? 'Export' : `Export ${pluralize(picked.length, noun)}`}
            </Button>
          </Footer>
        </>
      )}
    </>
  );
}
