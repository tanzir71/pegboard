// Trace, UI side: the original and the traced vectors side by side in a split stage. A small, fast trace follows
// the sliders; the full trace runs when the vectors are inserted or saved.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Footer, Notice, Progress, Slider, Toggle, safeName, saveFile, useStored, useToast, type ChipOption } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { SplitStage } from '../components/SplitStage';
import { breathe, errorText, pixelsAt } from '../components/canvas';
import { useObjectUrl, useSource } from '../components/hooks';
import { PATH_WARNING, TRACE_MAX_SIDE, TRACE_PRESETS, cleanTraceSettings, createTraceJob, type TraceResult, type TraceSettings } from '../lib/trace';

/** The three presets of the tracer, and two more starting points built from the same settings. */
const LOOKS: Array<{ id: string; label: string; settings: TraceSettings }> = [
  { id: 'logo', label: 'Logo', settings: TRACE_PRESETS.logo },
  { id: 'sketch', label: 'Sketch', settings: { colours: 3, detail: 92, smoothing: 12, blur: 1, closeGaps: false, dropBackground: true } },
  { id: 'poster', label: 'Poster', settings: TRACE_PRESETS.poster },
  { id: 'photo', label: 'Photo', settings: { colours: 16, detail: 88, smoothing: 20, blur: 1, closeGaps: true, dropBackground: false } },
  { id: 'detailed', label: 'Detailed', settings: TRACE_PRESETS.detailed },
];
const LOOK_CHIPS: ReadonlyArray<ChipOption<string>> = LOOKS.map((look) => ({ value: look.id, label: look.label }));
const KEYS: Array<keyof TraceSettings> = ['colours', 'detail', 'smoothing', 'blur', 'closeGaps', 'dropBackground'];
const lookOf = (settings: TraceSettings): string => {
  for (const look of LOOKS) if (KEYS.every((key) => look.settings[key] === settings[key])) return look.id;
  return '';
};

/** Long side of the small trace that follows the sliders. */
const PREVIEW_SIDE = 240;

const count = (n: number) => n.toLocaleString('en-US');

export function Trace() {
  const toast = useToast();
  const state = useSource('trace.read');
  const source = state.status === 'ready' ? state.source : null;
  const [stored, setStored] = useStored<TraceSettings>('trace.settings', TRACE_PRESETS.poster);
  const settings = useMemo(() => cleanTraceSettings(stored), [stored]);
  const [quick, setQuick] = useState<TraceResult | null>(null);
  const [full, setFull] = useState<TraceResult | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const quickRun = useRef(0);
  const fullRun = useRef(0);

  // The image at the size it is traced at, and a small copy for the live preview.
  const rasters = useMemo(() => {
    if (!source) return null;
    const traced = pixelsAt(source.canvas, TRACE_MAX_SIDE);
    const small = pixelsAt(source.canvas, PREVIEW_SIDE);
    return { traced, small, scale: small.width / traced.width, shrunk: traced.width < source.canvas.width || traced.height < source.canvas.height };
  }, [source]);

  useEffect(() => {
    // New image or new settings: the full trace no longer matches, and any running one is dropped.
    fullRun.current++;
    setFull(null);
    setProgress(null);
    const id = ++quickRun.current;
    if (!rasters) {
      setQuick(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const job = createTraceJob(rasters.small, settings, rasters.scale);
        while (job.step()) {
          await breathe();
          if (quickRun.current !== id) return;
        }
        setQuick(job.result());
      } catch (e) {
        if (quickRun.current === id) toast(errorText(e), true);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [rasters, settings]);

  const shown = full || quick;
  const vectorUrl = useObjectUrl(shown ? shown.svg : null, 'image/svg+xml');
  const bitmapUrl = useObjectUrl(source ? source.bytes : null, source ? source.mime : 'image/png');

  const change = (patch: Partial<TraceSettings>) => setStored({ ...settings, ...patch });

  /** The trace at full size. Reuses the last one while the image and settings are unchanged. Null when overtaken. */
  const traceFull = async (): Promise<TraceResult | null> => {
    if (full) return full;
    if (!rasters) return null;
    const id = ++fullRun.current;
    setProgress(0);
    try {
      const job = createTraceJob(rasters.traced, settings, 1);
      while (job.step()) {
        setProgress(job.total > 0 ? job.done / job.total : 0);
        await breathe();
        if (fullRun.current !== id) return null;
      }
      const result = job.result();
      setFull(result);
      setProgress(null);
      return result;
    } catch (e) {
      toast(errorText(e), true);
      if (fullRun.current === id) setProgress(null);
      return null;
    }
  };

  const insert = async () => {
    if (!source) return;
    setBusy(true);
    const fresh = full === null;
    const result = await traceFull();
    // A heavy trace is shown first, with its real count and a warning. Pressing again inserts it.
    if (result && !(fresh && result.paths > PATH_WARNING)) {
      try {
        const done = await client.call('trace.insert', { nodeId: source.nodeId, svg: result.svg });
        toast(`Inserted ${pluralize(done.vectors, 'vector')} beside ${source.name}`);
      } catch (e) {
        toast(errorText(e), true);
      }
    }
    setBusy(false);
  };

  const save = async () => {
    if (!source) return;
    setBusy(true);
    const result = await traceFull();
    if (result) saveFile(`${safeName(source.name, 'trace')}.svg`, result.svg, 'image/svg+xml');
    setBusy(false);
  };

  if (!source || !rasters) {
    return (
      <>
        <Body>
          {state.status === 'error' ? (
            <Notice kind="warn">{state.message}</Notice>
          ) : state.status === 'loading' ? (
            <Empty icon="spline" title="Reading the layer" hint="Getting its pixels from Figma." />
          ) : (
            <Empty icon="spline" title="Select an image" hint="A layer with an image fill is traced from the original image. Any other layer is traced as it looks on the canvas." />
          )}
        </Body>
        <Footer meta="Nothing selected">
          <Button variant="primary" disabled>
            Insert vectors
          </Button>
        </Footer>
      </>
    );
  }

  const tracing = progress !== null;
  const heavy = full !== null && full.paths > PATH_WARNING;

  return (
    <>
      <Body>
        <SplitStage
          checker
          height={204}
          before={bitmapUrl ? <img class="image-fit" src={bitmapUrl} alt="Original image" /> : null}
          after={vectorUrl ? <img class="image-fit" src={vectorUrl} alt="Traced vectors" /> : null}
          beforeTag="Original"
          afterTag="Traced"
        >
          {source.selected > 1 && <span class="image-stage-note">{`First of ${source.selected} selected`}</span>}
        </SplitStage>
        <div class="k-line k-between">
          <span class="k-line">
            <Badge kind={heavy ? 'warn' : full ? 'pass' : 'info'}>{shown ? `${count(shown.paths)} ${shown.paths === 1 ? 'path' : 'paths'}` : 'Tracing'}</Badge>
            {shown && <span class="k-data">{`${count(shown.points)} points · ${pluralize(shown.colours, 'colour')}`}</span>}
          </span>
          <span class="k-muted">{tracing ? 'Tracing at full size' : full ? 'Full size' : 'Quick preview'}</span>
        </div>
        {tracing && <Progress value={progress || 0} />}
        {heavy && <Notice kind="warn">{`${count(full ? full.paths : 0)} paths is a lot: Figma gets slow above ${count(PATH_WARNING)}. Lower the colours or the detail, or insert it anyway.`}</Notice>}
        {rasters.shrunk && (
          <Notice>{`Traced at ${count(rasters.traced.width)} × ${count(rasters.traced.height)} px, down from ${count(source.canvas.width)} × ${count(source.canvas.height)}, to keep the vectors workable.`}</Notice>
        )}

        <Chips value={lookOf(settings)} options={LOOK_CHIPS} onChange={(id) => LOOKS.forEach((look) => look.id === id && setStored(look.settings))} />
        <div class="image-group">
          <Slider label="Colours" value={settings.colours} min={2} max={32} onInput={(colours) => change({ colours })} />
          <Slider label="Detail" value={settings.detail} min={0} max={100} onInput={(detail) => change({ detail })} />
          <Slider label="Smoothing" value={settings.smoothing} min={0} max={100} onInput={(smoothing) => change({ smoothing })} />
          <Slider label="Blur first" value={settings.blur} min={0} max={5} suffix=" px" onInput={(blur) => change({ blur })} />
          <Toggle label="Close hairline gaps between shapes" checked={settings.closeGaps} onChange={(closeGaps) => change({ closeGaps })} />
          <Toggle label="Leave out the background colour" checked={settings.dropBackground} onChange={(dropBackground) => change({ dropBackground })} />
        </div>
      </Body>
      <Footer meta={`${source.name} · ${count(rasters.traced.width)} × ${count(rasters.traced.height)}`}>
        <Button variant="secondary" icon="download" disabled={busy} onClick={save}>
          SVG
        </Button>
        <Button variant="primary" disabled={busy} onClick={insert}>
          {heavy ? 'Insert anyway' : 'Insert vectors'}
        </Button>
      </Footer>
    </>
  );
}
