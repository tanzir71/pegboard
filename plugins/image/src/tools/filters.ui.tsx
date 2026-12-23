// Filters, UI side: the image split before | after, looks as chips, and one row per filter in the stack.
// The preview runs on a small copy; the full image is processed when the result is applied.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, Chips, Empty, Footer, IconButton, Notice, Progress, Segmented, Select, Slider, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { client } from '../client';
import { Colour } from '../components/Colour';
import { SplitStage } from '../components/SplitStage';
import { breathe, errorText, paint, pixelsAt, pngBytes, runSliced } from '../components/canvas';
import { useSource } from '../components/hooks';
import { FILTER_SPECS, cleanStack, createFilter, createPass, moveFilter, numberOf, specOf, textOf, type Filter, type FilterKind, type ParamSpec, type ParamValue } from '../lib/filters';
import { runPass } from '../lib/pass';
import { fitWithin, rowsPerSlice } from '../lib/raster';

/** Long side of the live preview. */
const PREVIEW_SIDE = 480;
/** Figma takes images up to this many pixels a side. */
const MAX_SIDE = 4096;

/** A look is a ready-made stack. "None" is the three everyday adjustments at rest. */
interface Look {
  id: string;
  label: string;
  stack: Array<[FilterKind, Record<string, ParamValue>?]>;
}
const LOOKS: Look[] = [
  { id: 'none', label: 'None', stack: [['brightness'], ['contrast'], ['saturation']] },
  { id: 'warm', label: 'Warm', stack: [['temperature', { amount: 35 }], ['saturation', { amount: 12 }], ['contrast', { amount: 8 }]] },
  { id: 'cool', label: 'Cool', stack: [['temperature', { amount: -35 }], ['contrast', { amount: 8 }]] },
  { id: 'mono', label: 'Mono', stack: [['greyscale'], ['contrast', { amount: 18 }]] },
  { id: 'fade', label: 'Fade', stack: [['contrast', { amount: -22 }], ['brightness', { amount: 8 }], ['saturation', { amount: -25 }]] },
  { id: 'vivid', label: 'Vivid', stack: [['saturation', { amount: 40 }], ['contrast', { amount: 15 }]] },
  { id: 'duotone', label: 'Duotone', stack: [['duotone']] },
  { id: 'dither', label: 'Dither', stack: [['dither']] },
  { id: 'halftone', label: 'Halftone', stack: [['halftone']] },
];
const LOOK_CHIPS: ReadonlyArray<ChipOption<string>> = LOOKS.map((look) => ({ value: look.id, label: look.label }));

function buildLook(look: Look): Filter[] {
  return look.stack.map(([kind, values], i) => {
    const filter = createFilter(kind, i + 1);
    return values ? { ...filter, values: { ...filter.values, ...values } } : filter;
  });
}
const sameFilter = (a: Filter, b: Filter) => a.kind === b.kind && a.on === b.on && specOf(a.kind).params.every((p) => (p.type === 'range' ? numberOf(a, p.key) === numberOf(b, p.key) : textOf(a, p.key) === textOf(b, p.key)));
/** The look this stack is, or '' once anything was changed by hand. */
function lookOf(stack: Filter[]): string {
  for (const look of LOOKS) {
    const built = buildLook(look);
    if (built.length === stack.length && built.every((f, i) => sameFilter(f, stack[i]))) return look.id;
  }
  return '';
}
const FIRST_STACK = buildLook(LOOKS[1]);

const ALL_FILTERS: ReadonlyArray<Option<FilterKind | ''>> = FILTER_SPECS.map((spec) => ({ value: spec.kind, label: spec.label }));
const RESULTS: ReadonlyArray<Option<'replace' | 'layer'>> = [
  { value: 'replace', label: 'Replace fill' },
  { value: 'layer', label: 'New layer above' },
];
/** Shorter names for settings whose own label does not fit beside its control. */
const SHORT: Record<string, string> = { 'Levels per channel': 'Levels' };

const count = (n: number) => n.toLocaleString('en-US');

function Control(props: { filter: Filter; param: ParamSpec; onChange: (value: ParamValue) => void }) {
  const { filter, param } = props;
  const label = SHORT[param.label] || param.label;
  if (param.type === 'range') return <Slider label={label} value={numberOf(filter, param.key)} min={param.min} max={param.max} step={param.step} suffix={param.suffix} onInput={props.onChange} />;
  if (param.type === 'colour') return <Colour label={label} value={textOf(filter, param.key)} onInput={props.onChange} />;
  if (param.options.length <= 2) return <Segmented label={label} value={textOf(filter, param.key)} options={param.options} onChange={props.onChange} />;
  return <Select label={label} value={textOf(filter, param.key)} options={param.options} onChange={props.onChange} />;
}

/** One filter: its name, its main slider and value on one line, then whatever else it has. */
function FilterRow(props: { filter: Filter; first: boolean; last: boolean; onChange: (change: Partial<Filter>) => void; onMove: (delta: number) => void; onRemove: () => void }) {
  const { filter } = props;
  const spec = specOf(filter.kind);
  const lead = spec.params.length > 0 && spec.params[0].type === 'range' ? spec.params[0] : null;
  const rest = lead ? spec.params.slice(1) : spec.params;
  const set = (key: string) => (value: ParamValue) => props.onChange({ values: { ...filter.values, [key]: value } });
  return (
    <div class={filter.on ? 'image-filter' : 'image-filter is-off'}>
      <div class="image-filter-head">
        <IconButton size="s" icon={filter.on ? 'eye' : 'eye-off'} label={filter.on ? `Turn ${spec.label} off` : `Turn ${spec.label} on`} onClick={() => props.onChange({ on: !filter.on })} />
        {lead && lead.type === 'range' ? (
          <Slider label={spec.label} value={numberOf(filter, lead.key)} min={lead.min} max={lead.max} step={lead.step} suffix={lead.suffix} onInput={set(lead.key)} />
        ) : (
          <div class="k-prop">
            <span class="k-label">{spec.label}</span>
          </div>
        )}
        <span class="image-filter-tools">
          <IconButton size="s" icon="arrow-up" label="Run earlier" disabled={props.first} onClick={() => props.onMove(-1)} />
          <IconButton size="s" icon="arrow-down" label="Run later" disabled={props.last} onClick={() => props.onMove(1)} />
          <IconButton size="s" icon="x" label={`Remove ${spec.label}`} onClick={props.onRemove} />
        </span>
      </div>
      {filter.on && rest.length > 0 && (
        <div class="image-filter-more">
          {rest.map((param) => (
            <Control key={param.key} filter={filter} param={param} onChange={set(param.key)} />
          ))}
        </div>
      )}
    </div>
  );
}

export function Filters() {
  const toast = useToast();
  const state = useSource('filters.read');
  const source = state.status === 'ready' ? state.source : null;
  const [stored, setStored] = useStored<Filter[]>('filters.stack', FIRST_STACK);
  const stack = useMemo(() => cleanStack(stored), [stored]);
  const [wanted, setWanted] = useStored<'replace' | 'layer'>('filters.result', 'replace');
  const [progress, setProgress] = useState<number | null>(null);
  const beforeRef = useRef<HTMLCanvasElement>(null);
  const afterRef = useRef<HTMLCanvasElement>(null);
  const previewRun = useRef(0);
  const applyRun = useRef(0);

  // A small copy for the preview, and how small it is next to the image that gets applied.
  const base = useMemo(() => {
    if (!source) return null;
    const image = pixelsAt(source.canvas, PREVIEW_SIDE);
    const full = fitWithin(source.canvas.width, source.canvas.height, MAX_SIDE);
    return { image, scale: image.width / full.width, fullWidth: full.width, fullHeight: full.height };
  }, [source]);

  useEffect(() => {
    // A new layer: show it untouched on both sides until the first preview is ready, and drop any apply still running.
    applyRun.current++;
    setProgress(null);
    if (!base) return;
    paint(beforeRef.current, base.image.data, base.image.width, base.image.height);
    paint(afterRef.current, base.image.data, base.image.width, base.image.height);
  }, [base]);

  useEffect(() => {
    const id = ++previewRun.current;
    if (!base) return;
    const timer = setTimeout(async () => {
      const { image } = base;
      const data = new Uint8ClampedArray(image.data);
      for (const filter of stack) {
        if (!filter.on) continue;
        runPass(createPass(data, image.width, image.height, filter, base.scale));
        await breathe();
        if (previewRun.current !== id) return;
      }
      paint(afterRef.current, data, image.width, image.height);
    }, 20);
    return () => clearTimeout(timer);
  }, [base, stack]);

  const nextId = stack.reduce((max, f) => Math.max(max, f.id), 0) + 1;
  const patch = (id: number, change: Partial<Filter>) => setStored(stack.map((f) => (f.id === id ? { ...f, ...change } : f)));
  const pickLook = (id: string) => {
    const look = LOOKS.find((l) => l.id === id);
    if (look) setStored(buildLook(look));
  };

  const isFill = source !== null && source.kind === 'fill';
  const mode: 'replace' | 'layer' = isFill && wanted !== 'layer' ? 'replace' : 'layer';

  const apply = async () => {
    if (!source) return;
    const id = ++applyRun.current;
    setProgress(0);
    try {
      const image = pixelsAt(source.canvas, MAX_SIDE);
      const active = stack.filter((f) => f.on);
      for (let i = 0; i < active.length; i++) {
        const pass = createPass(image.data, image.width, image.height, active[i], 1);
        const finished = await runSliced(pass, rowsPerSlice(image.width), (share) => setProgress((i + share) / active.length), () => applyRun.current !== id);
        if (!finished) return;
      }
      setProgress(1);
      const bytes = await pngBytes(image.data, image.width, image.height);
      if (applyRun.current !== id) return;
      const done = await client.call('filters.apply', { nodeId: source.nodeId, bytes, mode });
      toast(mode === 'replace' ? `Replaced the image on ${source.name}` : `Added ${done.name} above ${source.name}`);
    } catch (e) {
      toast(errorText(e), true);
    }
    if (applyRun.current === id) setProgress(null);
  };

  if (!source || !base) {
    return (
      <>
        <Body>
          {state.status === 'error' ? (
            <Notice kind="warn">{state.message}</Notice>
          ) : state.status === 'loading' ? (
            <Empty icon="image" title="Reading the layer" hint="Getting its pixels from Figma." />
          ) : (
            <Empty icon="image" title="Select an image" hint="A layer with an image fill is edited from its original image. Any other layer is captured as a picture first." />
          )}
        </Body>
        <Footer meta="Nothing selected">
          <Button variant="primary" disabled>
            Apply
          </Button>
        </Footer>
      </>
    );
  }

  const working = progress !== null;

  return (
    <>
      <Body>
        <SplitStage height={204} before={<canvas ref={beforeRef} class="image-fit" />} after={<canvas ref={afterRef} class="image-fit" />} beforeTag="Before" afterTag="After">
          {source.selected > 1 && <span class="image-stage-note">{`First of ${source.selected} selected`}</span>}
        </SplitStage>
        {working && <Progress value={progress || 0} />}
        {!isFill && <Notice>This layer has no image fill, so it was captured as a picture. The result goes on a new layer above it.</Notice>}
        {source.fromOriginal && <Notice>This layer was filtered before. You are working from its original image, so filters do not pile up.</Notice>}

        <Chips value={lookOf(stack)} options={LOOK_CHIPS} onChange={pickLook} />

        <div class="image-group">
          {stack.map((filter, index) => (
            <FilterRow
              key={filter.id}
              filter={filter}
              first={index === 0}
              last={index === stack.length - 1}
              onChange={(change) => patch(filter.id, change)}
              onMove={(delta) => setStored(moveFilter(stack, index, delta))}
              onRemove={() => setStored(stack.filter((f) => f.id !== filter.id))}
            />
          ))}
        </div>
        <Select hint="Add a filter to the end of the stack" placeholder="Add a filter" value={'' as FilterKind | ''} options={ALL_FILTERS} onChange={(kind) => kind !== '' && setStored(stack.concat([createFilter(kind, nextId)]))} />
        {isFill && <Segmented label="Result" value={mode} options={RESULTS} onChange={setWanted} />}
      </Body>
      <Footer meta={`${source.name} · ${count(base.fullWidth)} × ${count(base.fullHeight)}`}>
        <Button variant="secondary" disabled={working || lookOf(stack) === 'none'} onClick={() => pickLook('none')}>
          Reset
        </Button>
        <Button variant="primary" disabled={working} onClick={apply}>
          {mode === 'replace' ? 'Replace fill' : 'Add layer'}
        </Button>
      </Footer>
    </>
  );
}
