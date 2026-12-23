// Trace, UI side: the original and the traced vectors side by side in a split stage. A small, fast trace follows
// the sliders; the full trace runs when the vectors are inserted or saved.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chip, Empty, Footer, IconButton, Notice, Progress, Segmented, Slider, Toggle, safeName, saveFile, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour } from '../components/Colour';
import { PresetPicker, Thumb } from '../components/PresetPicker';
import { SplitStage } from '../components/SplitStage';
import { breathe, drawSvg, errorText, pixelsAt } from '../components/canvas';
import { useObjectUrl, useSource } from '../components/hooks';
import { hexToBytes, luma } from '../lib/raster';
import { DEFAULT_TRACE, PATH_WARNING, PIXEL_MAX_SIDE, TRACE_MAX_SIDE, TRACE_MIN_SIDE, cleanTraceSettings, createTraceJob, monoThreshold, type Tone, type TraceResult, type TraceSettings, type TraceSwatch } from '../lib/trace';
import { TRACE_PRESETS, tracePresetOf } from '../presets/trace';

/** Long side of the small trace that follows the sliders. */
const PREVIEW_SIDE = 240;
/** Long side of the traces on the preset tiles. */
const THUMB_SIDE = 96;

const TONES: ReadonlyArray<Option<Tone>> = [
  { value: 'colour', label: 'Colour' },
  { value: 'grey', label: 'Grey' },
  { value: 'mono', label: 'Black and white' },
];

type Draw = 'fill' | 'outline' | 'centre';
const DRAWS: ReadonlyArray<Option<Draw>> = [
  { value: 'fill', label: 'Shapes' },
  { value: 'outline', label: 'Outlines' },
  { value: 'centre', label: 'Centre line' },
];
const LAYERS: ReadonlyArray<Option<'cut' | 'stacked'>> = [
  { value: 'cut', label: 'Cut out' },
  { value: 'stacked', label: 'Stacked' },
];

const isLight = (hex: string) => luma(...hexToBytes(hex)) > 128;
const count = (n: number) => n.toLocaleString('en-US');

export function Trace() {
  const toast = useToast();
  const state = useSource('trace.read');
  const source = state.status === 'ready' ? state.source : null;
  const [stored, setStored] = useStored<TraceSettings>('trace.settings', DEFAULT_TRACE);
  const settings = useMemo(() => cleanTraceSettings(stored), [stored]);
  const [quick, setQuick] = useState<TraceResult | null>(null);
  const [full, setFull] = useState<TraceResult | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  // Colours changed by hand, for the picture and the split they were changed in. Any other split starts afresh.
  const [edits, setEdits] = useState<{ key: string; swatches: TraceSwatch[] } | null>(null);
  const [picked, setPicked] = useState(-1);
  const splitKey = JSON.stringify([source ? source.nodeId : '', settings.tone, settings.colours, settings.pixel, settings.dropBackground, settings.dropWhite, settings.centre]);
  const swatches = edits && edits.key === splitKey ? edits.swatches : undefined;
  useEffect(() => setPicked(-1), [splitKey]);
  const quickRun = useRef(0);
  const fullRun = useRef(0);

  // The image at the size it is traced at, and a small copy for the live preview.
  const rasters = useMemo(() => {
    if (!source) return null;
    // Pixel art is traced as it is: enlarging it would blur the squares, and there are few enough to preview in full.
    const traced = settings.pixel ? pixelsAt(source.canvas, PIXEL_MAX_SIDE) : pixelsAt(source.canvas, TRACE_MAX_SIDE, TRACE_MIN_SIDE);
    const small = settings.pixel ? traced : pixelsAt(source.canvas, PREVIEW_SIDE);
    return { traced, small, scale: small.width / traced.width, shrunk: traced.width < source.canvas.width || traced.height < source.canvas.height };
  }, [source, settings.pixel]);
  const thumbs = useMemo(() => {
    if (!source) return null;
    const plain = pixelsAt(source.canvas, THUMB_SIDE);
    return { plain, pixel: pixelsAt(source.canvas, 40), scale: plain.width / pixelsAt(source.canvas, TRACE_MAX_SIDE, TRACE_MIN_SIDE).width };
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
        const job = createTraceJob(rasters.small, settings, rasters.scale, swatches);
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
  }, [rasters, settings, swatches]);

  // Where Auto splits this picture, for the slider to show.
  const found = useMemo(() => (rasters && settings.auto ? monoThreshold(rasters.small, settings) : settings.threshold), [rasters, settings.auto, settings.evenPaper, settings.threshold]);

  const shown = full || quick;
  const vectorUrl = useObjectUrl(shown ? shown.svg : null, 'image/svg+xml');
  const bitmapUrl = useObjectUrl(source ? source.bytes : null, source ? source.mime : 'image/png');

  const change = (patch: Partial<TraceSettings>) => setStored({ ...settings, ...patch });
  const palette = swatches || (shown ? shown.swatches : []);
  const repaint = (index: number, as: string) => setEdits({ key: splitKey, swatches: palette.map((s, i) => (i === index ? { ...s, as } : s)) });

  /** The trace at full size. Reuses the last one while the image and settings are unchanged. Null when overtaken. */
  const traceFull = async (): Promise<TraceResult | null> => {
    if (full) return full;
    if (!rasters) return null;
    const id = ++fullRun.current;
    setProgress(0);
    try {
      const job = createTraceJob(rasters.traced, settings, 1, swatches);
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

  if (!source || !rasters || !thumbs) {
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
  const mono = settings.tone === 'mono';
  const draw: Draw = settings.centre && mono ? 'centre' : settings.outline ? 'outline' : 'fill';
  const current = picked >= 0 && picked < palette.length ? palette[picked] : null;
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
        {palette.length > 0 && (
          <div class="image-inks">
            <div class="image-inks-row">
              {palette.map((s, i) => (
                <button
                  key={i}
                  type="button"
                  class={`image-ink${i === picked ? ' is-selected' : ''}${s.as ? '' : ' is-out'}`}
                  style={{ background: s.as || s.found, color: isLight(s.found) ? 'black' : 'white' }}
                  aria-pressed={i === picked}
                  aria-label={s.as ? `Colour ${s.as}` : `${s.found}, left out`}
                  title={s.as ? s.as : `${s.found}, left out`}
                  onClick={() => setPicked(i === picked ? -1 : i)}
                />
              ))}
            </div>
            {current && (
              <div class="k-line">
                <div class="k-grow">
                  <Colour value={current.as || current.found} onInput={(hex) => repaint(picked, hex)} />
                </div>
                <IconButton icon={current.as ? 'eye' : 'eye-off'} label={current.as ? 'Leave this colour out' : 'Draw this colour'} onClick={() => repaint(picked, current.as ? '' : current.found)} />
                <IconButton icon="undo" label="Back to the colours found" disabled={!swatches} onClick={() => setEdits(null)} />
              </div>
            )}
          </div>
        )}
        {heavy && <Notice kind="warn">{`${count(full ? full.paths : 0)} paths is a lot: Figma gets slow above ${count(PATH_WARNING)}. Lower the colours or the detail, or insert it anyway.`}</Notice>}
        {rasters.shrunk && (
          <Notice>{`Traced at ${count(rasters.traced.width)} × ${count(rasters.traced.height)} px, down from ${count(source.canvas.width)} × ${count(source.canvas.height)}, to keep the vectors workable.`}</Notice>
        )}

        <PresetPicker
          noun="styles"
          presets={TRACE_PRESETS}
          value={tracePresetOf(settings)}
          onPick={(preset) => setStored(preset.settings)}
          picture={(preset) => (
            <Thumb
              watch={`${preset.id} ${source.nodeId} ${thumbs.plain.width}`}
              draw={async (canvas) => {
                const thumb = preset.settings.pixel ? thumbs.pixel : thumbs.plain;
                const sharp = preset.settings.pixel ? 5 : 2;
                canvas.width = thumb.width * sharp;
                canvas.height = thumb.height * sharp;
                // Paper under the vectors, or black ink would vanish in the dark theme.
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  ctx.fillStyle = '#F5F5F5';
                  ctx.fillRect(0, 0, canvas.width, canvas.height);
                }
                const job = createTraceJob(thumb, preset.settings, preset.settings.pixel ? 1 : thumbs.scale);
                while (job.step()) await breathe();
                await drawSvg(canvas, job.result().svg);
              }}
            />
          )}
        />
        <Segmented value={settings.tone} options={TONES} onChange={(tone) => change({ tone })} />
        <Segmented label="Draw as" value={draw} options={mono ? DRAWS : DRAWS.slice(0, 2)} onChange={(as) => change({ outline: as === 'outline', centre: as === 'centre' })} />
        <div class="image-group">
          {mono ? (
            <div class="k-line">
              <div class="k-grow">
                <Slider label="Threshold" value={settings.auto ? found : settings.threshold} min={1} max={255} onInput={(threshold) => change({ threshold, auto: false })} />
              </div>
              <Chip selected={settings.auto} title="Find the best split between dark and light in each picture" onClick={() => change(settings.auto ? { auto: false, threshold: found } : { auto: true })}>
                Auto
              </Chip>
            </div>
          ) : (
            <Slider label={settings.tone === 'grey' ? 'Shades' : 'Colours'} value={settings.colours} min={2} max={32} onInput={(colours) => change({ colours })} />
          )}
          <Slider label="Detail" value={settings.detail} min={0} max={100} onInput={(detail) => change({ detail })} />
          {!settings.pixel && <Slider label="Smoothing" value={settings.smoothing} min={0} max={100} onInput={(smoothing) => change({ smoothing })} />}
          <Slider label="Blur first" value={settings.blur} min={0} max={5} suffix=" px" onInput={(blur) => change({ blur })} />
          {mono && <Toggle label="Lift shadows off the paper" checked={settings.evenPaper} onChange={(evenPaper) => change({ evenPaper })} />}
          {draw === 'centre' && (
            <div class="k-line">
              <div class="k-grow">
                <Slider label="Line width" value={settings.line || 1} min={1} max={24} suffix=" px" onInput={(line) => change({ line })} />
              </div>
              <Chip selected={settings.line === 0} title="As wide as each stroke was drawn" onClick={() => change({ line: settings.line === 0 ? 3 : 0 })}>
                As drawn
              </Chip>
            </div>
          )}
          {draw === 'fill' && !mono && <Segmented label="Layers" value={settings.stacked ? 'stacked' : 'cut'} options={LAYERS} onChange={(v) => change({ stacked: v === 'stacked' })} />}
          {draw !== 'centre' && <Toggle label="Leave out white" checked={settings.dropWhite} onChange={(dropWhite) => change({ dropWhite })} />}
          {draw !== 'centre' && <Toggle label="Leave out the background colour" checked={settings.dropBackground} onChange={(dropBackground) => change({ dropBackground })} />}
          {draw !== 'centre' && <Toggle label="Keep square pixels" checked={settings.pixel} onChange={(pixel) => change({ pixel })} />}
          {draw === 'fill' && !(settings.stacked && !mono) && <Toggle label="Close hairline gaps between shapes" checked={settings.closeGaps} onChange={(closeGaps) => change({ closeGaps })} />}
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
