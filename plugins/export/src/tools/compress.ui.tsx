// Compress, UI side: one row per selected layer with its picture and what compressing it saves.
// Measuring starts by itself. Export then saves what was measured, and finishes whatever was not.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Empty, Field, Footer, IconButton, Notice, Progress, PropertyRow, Row, Segmented, Select, Slider, Thumb, useBoot, useStored, useToast, type FileEntry, type Option } from '@ofp/kit';
import { formatBytes, pluralize } from '@ofp/shared';
import { client } from '../client';
import { fileBase, planFiles, type PlannedFile, type Variant } from '../lib/paths';
import { crc32 } from '../lib/png';
import { WORK_LIMIT } from '../lib/scale';
import type { LayerList } from '../lib/types';
import { asBytes } from '../ui/bytes';
import { nextFrame } from '../ui/canvas';
import { compress, type CompressFormat, type Compressed } from '../ui/compress';
import { useOnSelection, usePicked } from '../ui/hooks';
import { changeBadge, chunkByPixels, coloursForQuality, sizeArrow } from '../ui/logic';
import { useThumbs } from '../ui/thumbs';
import { saveAll } from '../ui/zip';
import type { ManyExport } from './compress.main';

interface Options {
  format: CompressFormat;
  /** 1 to 100. For PNG it picks the palette size. */
  quality: number;
  scale: string;
  /** Wider layers are exported at a lower scale. 0 means no limit. */
  maxWidth: number;
}

const DEFAULTS: Options = { format: 'auto', quality: 80, scale: '2', maxWidth: 0 };

const FORMATS: ReadonlyArray<Option<CompressFormat>> = [
  { value: 'auto', label: 'Auto' },
  { value: 'png', label: 'PNG' },
  { value: 'jpg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
];
const SCALES: ReadonlyArray<Option> = ['0.5', '1', '1.5', '2', '3', '4'].map((s) => ({ value: s, label: `${s}x` }));
/** What the quality slider does to a PNG, which has a palette instead of a quality. */
const PNG_HINT: Record<ReturnType<typeof coloursForQuality>, string> = {
  0: 'Every colour is kept. Only the file gets smaller.',
  256: 'Up to 256 colours a file. Set quality to 95 or more to keep every colour.',
  128: 'Up to 128 colours a file. Set quality to 95 or more to keep every colour.',
  64: 'Up to 64 colours a file. Set quality to 95 or more to keep every colour.',
};
const KIND_NAME = { png: 'PNG', jpg: 'JPG', webp: 'WebP' } as const;

/** One call to the sandbox carries about this many output pixels: a handful of icons, or one large frame. */
const PIXELS_PER_CALL = 4000000;
/** Layers are measured without being asked up to this many output pixels in all. The rest wait for Export. */
const AUTO_PIXELS = 96000000;

type Result = { ok: true; file: Compressed } | { ok: false; error: string };

interface Entry {
  /** The settings and selection this was measured under. An entry with an older key is shown until its new one is ready. */
  key: string;
  result: Result;
  /** Checksum of the PNG it was made from, so an export can tell that the layer was edited since. */
  source: number;
}

export function Compress() {
  const toast = useToast();
  const boot = useBoot();
  const [options, setOptions, ready] = useStored<Options>('compress.settings', DEFAULTS);
  const [round, setRound] = useState(0);
  const { value: list, error } = useOnSelection<LayerList>(() => client.call('compress.list'), { round });
  const [exporting, setExporting] = useState<{ done: number; total: number } | null>(null);
  // Results live in a ref so a run can add to them without waiting for a render. `tick` redraws the rows.
  const entries = useRef(new Map<string, Entry>());
  const runId = useRef(0);
  const [, setTick] = useState(0);

  const layers = list ? list.layers : [];
  const scale = parseFloat(options.scale) || 1;
  const maxWidth = options.maxWidth > 0 ? options.maxWidth : 0;
  const patch = (next: Partial<Options>) => setOptions({ ...options, ...next });
  const picks = usePicked(layers.map((l) => l.id));
  const thumbs = useThumbs(layers, round);

  // The batch planner gives every layer a unique file name and the scale after the size limit.
  const plan = useMemo(() => {
    const variant: Variant = { format: 'png', scale, suffix: scale === 1 && maxWidth === 0 ? '' : '@{scale}', folder: '', maxWidth };
    return planFiles(layers, [variant], { pattern: '{name}', nameCase: 'keep', folders: false }, WORK_LIMIT);
  }, [list, scale, maxWidth]);
  const fileOf = new Map<string, PlannedFile>();
  for (const file of plan.files) fileOf.set(file.layerId, file);

  // Every answer from the sandbox gets a number: a new selection is measured again even when its sizes are the same.
  const listNo = useRef({ list, n: 0 });
  if (listNo.current.list !== list) listNo.current = { list, n: listNo.current.n + 1 };
  const settings = `${options.format}|${options.quality}|${options.scale}|${maxWidth}|${round}|${listNo.current.n}`;
  const entryOf = (file: PlannedFile): Entry | undefined => {
    const entry = entries.current.get(file.layerId);
    return entry && entry.key === settings ? entry : undefined;
  };

  /**
   * Export and compress layers, a few per call. Stops when a newer run starts, and then returns false.
   * Without `again`, layers that are already measured are left alone. With it, every layer is exported once more and
   * compressed again only if it was edited in the meantime, so a saved file always shows the layer as it is now.
   */
  const measure = async (files: PlannedFile[], id: number, again = false, onStep?: () => void): Promise<boolean> => {
    const todo = again ? files : files.filter((f) => !entryOf(f));
    for (const group of chunkByPixels(todo, (f) => f.width * f.height, PIXELS_PER_CALL)) {
      if (runId.current !== id) return false;
      let answers: ManyExport[];
      try {
        answers = await client.call('compress.exportMany', { items: group.map((f) => ({ id: f.layerId, scale: f.scale })) });
      } catch (err) {
        answers = group.map((f) => ({ id: f.layerId, error: (err as Error).message }));
      }
      const finish = async (file: PlannedFile) => {
        const answer = answers.find((a) => a.id === file.layerId);
        const known = entryOf(file);
        let result: Result;
        let source = 0;
        if (!answer || !answer.file) {
          result = { ok: false, error: (answer && answer.error) || 'Figma returned nothing for this layer.' };
        } else {
          try {
            const png = asBytes(answer.file.bytes);
            source = crc32(png);
            const same = known && known.result.ok && known.source === source;
            result = same ? known.result : { ok: true, file: await compress(png, options.format, options.quality) };
          } catch (err) {
            result = { ok: false, error: (err as Error).message };
          }
        }
        if (runId.current !== id) return;
        entries.current.set(file.layerId, { key: settings, result, source });
        setTick((t) => t + 1);
        if (onStep) onStep();
      };
      // The layers of one call are encoded side by side: together they stay under the pixel budget.
      const jobs: Array<Promise<void>> = [];
      for (const file of group) {
        if (runId.current !== id) return false;
        jobs.push(finish(file));
        // Let the rows paint before the next layer takes the thread.
        await nextFrame();
      }
      await Promise.all(jobs);
    }
    return runId.current === id;
  };

  // Measure by itself whenever the layers or the settings change. A short wait lets a dragged slider settle.
  const auto = useMemo(() => {
    const out: PlannedFile[] = [];
    let used = 0;
    for (const file of plan.files) {
      used += file.width * file.height;
      if (out.length > 0 && used > AUTO_PIXELS) break;
      out.push(file);
    }
    return out;
  }, [plan]);

  useEffect(() => {
    if (!ready) return undefined;
    const id = ++runId.current;
    if (exporting) {
      setExporting(null);
      toast('Export stopped: the selection or a setting changed.', true);
    }
    const timer = setTimeout(() => {
      measure(auto, id).catch(() => undefined);
    }, 300);
    return () => clearTimeout(timer);
  }, [settings, ready]);

  // Leaving the panel stops the run.
  useEffect(
    () => () => {
      runId.current++;
    },
    [],
  );

  const picked = plan.files.filter((f) => picks.isOn(f.layerId));
  const measured = picked.filter((f) => entryOf(f)).length;
  const waiting = auto.filter((f) => picks.isOn(f.layerId) && !entryOf(f)).length;
  const deferred = picked.length - measured - waiting;
  let before = 0;
  let after = 0;
  let failed = 0;
  for (const file of picked) {
    const entry = entries.current.get(file.layerId);
    if (!entry) continue;
    if (entry.result.ok) {
      before += entry.result.file.before;
      after += entry.result.file.after;
    } else {
      failed++;
    }
  }

  const stop = () => {
    const id = ++runId.current;
    setExporting(null);
    measure(auto, id).catch(() => undefined);
  };

  const run = async () => {
    if (exporting || picked.length === 0) return;
    const id = ++runId.current;
    let done = 0;
    setExporting({ done, total: picked.length });
    const finished = await measure(picked, id, true, () => setExporting({ done: ++done, total: picked.length })).catch(() => false);
    if (runId.current === id) setExporting(null);
    if (!finished) return;
    // This run took over from the one that fills in the rows. Let that go on for the layers that are not ticked.
    measure(auto, id).catch(() => undefined);
    const files: FileEntry[] = [];
    let bytes = 0;
    for (const file of picked) {
      const entry = entryOf(file);
      if (!entry || !entry.result.ok) continue;
      files.push({ name: file.path.replace(/\.png$/, `.${entry.result.file.kind}`), data: entry.result.file.bytes });
      bytes += entry.result.file.after;
    }
    if (files.length === 0) {
      toast('Nothing could be exported.', true);
      return;
    }
    saveAll(`${fileBase(boot.fileName, 'export')}-compressed.zip`, files);
    toast(`Saved ${pluralize(files.length, 'file')}, ${formatBytes(bytes)}`);
  };

  if (list && layers.length === 0) {
    return (
      <Body>
        <Empty icon="image-down" title="Select layers to compress" hint="Pick frames, components or groups on the canvas. Each becomes one smaller file." />
        {list.skipped > 0 && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
      </Body>
    );
  }

  const saved = before - after;
  const meta = exporting
    ? `Compressing ${Math.min(exporting.done + 1, exporting.total)} of ${exporting.total}`
    : waiting > 0
      ? `Measuring ${measured + 1} of ${measured + waiting}`
      : measured === 0
        ? picked.length === 0
          ? 'Nothing ticked'
          : 'Measured on export'
        : before === 0
          ? `${pluralize(measured, 'layer')} failed`
          : saved > 0
            ? `Saves ${formatBytes(saved)}`
            : 'No saving at this quality';

  return (
    <>
      <Body>
        <Segmented value={options.format} options={FORMATS} onChange={(format) => patch({ format })} />
        <div class="export-group">
          <Slider label="Quality" value={options.quality} min={30} max={100} onInput={(quality) => patch({ quality })} />
          <PropertyRow label="Scale">
            <div class="export-narrow">
              <Select hint="Export scale" value={options.scale} options={SCALES} onChange={(value) => patch({ scale: value })} />
            </div>
            <span class="k-muted">Max width</span>
            <div class="k-grow" title="Wider layers are exported at a lower scale">
              <Field
                type="number"
                min={0}
                max={WORK_LIMIT.side}
                value={maxWidth > 0 ? String(maxWidth) : ''}
                placeholder="No limit"
                suffix="px"
                onInput={(raw) => patch({ maxWidth: Math.min(WORK_LIMIT.side, Math.max(0, Math.round(parseFloat(raw) || 0))) })}
              />
            </div>
          </PropertyRow>
          {options.format === 'png' && <span class="export-hint is-wrap">{PNG_HINT[coloursForQuality(options.quality)]}</span>}
          {options.format === 'jpg' && <span class="export-hint is-wrap">JPG has no transparency, so clear areas become white.</span>}
        </div>
        {exporting && <Progress value={exporting.total > 0 ? exporting.done / exporting.total : undefined} />}
        {error && <Notice kind="warn">{error}</Notice>}
        <div class="export-list is-ruled">
          <Row
            compact
            title={`${picks.picked.length} of ${layers.length} ${layers.length === 1 ? 'layer' : 'layers'}`}
            checked={picks.all}
            onCheck={picks.setAll}
            trail={
              <>
                {before > 0 && <span class="k-data">{sizeArrow(before, after)}</span>}
                <IconButton icon="refresh" label="Measure again after changing the layers" onClick={() => setRound(round + 1)} />
              </>
            }
          />
          {layers.map((layer) => {
            const file = fileOf.get(layer.id);
            const entry = entries.current.get(layer.id);
            const r = entry ? entry.result : undefined;
            const on = picks.isOn(layer.id);
            const inAuto = auto.some((f) => f.layerId === layer.id);
            let sub = file ? `${file.width} \u00d7 ${file.height}` : '';
            let badge = <Badge>{inAuto || exporting ? '\u2014' : 'On export'}</Badge>;
            let hint = file && file.capped ? 'Too large to compress at this scale, so the scale is lowered.' : undefined;
            if (r && r.ok) {
              const change = changeBadge(r.file.before, r.file.after);
              sub = sizeArrow(r.file.before, r.file.after) + (options.format === 'auto' ? ` \u00b7 ${KIND_NAME[r.file.kind]}` : '');
              badge = <Badge kind={change.kind}>{change.text}</Badge>;
            } else if (r) {
              badge = <Badge kind="fail">Failed</Badge>;
              sub = r.error;
              hint = r.error;
            }
            return (
              <Row
                key={layer.id}
                lead={<Thumb src={thumbs[layer.id]} icon="image" size={32} bordered />}
                title={layer.name}
                sub={sub}
                hint={hint}
                trail={badge}
                checked={on}
                onCheck={(next) => picks.set(layer.id, next)}
              />
            );
          })}
        </div>
        {deferred > 0 && !exporting && <Notice>{pluralize(deferred, 'large layer')} will be measured when you export, to keep this list quick.</Notice>}
        {failed > 0 && <Notice kind="warn">{pluralize(failed, 'layer')} could not be exported and will be left out of the download.</Notice>}
        {list && list.skipped > 0 && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
        {plan.renamedLayers > 0 && <Notice>{pluralize(plan.renamedLayers, 'layer')} {plan.renamedLayers === 1 ? 'has' : 'have'} the same name as another, so a number is added to the file name.</Notice>}
        {list && list.p3 && <Notice>This file uses Display P3. Compressed files are converted to sRGB.</Notice>}
      </Body>
      <Footer meta={meta}>
        {exporting && <Button onClick={stop}>Stop</Button>}
        <Button variant="primary" disabled={!!exporting || picked.length === 0} onClick={run}>
          Export {picked.length}
        </Button>
      </Footer>
    </>
  );
}
