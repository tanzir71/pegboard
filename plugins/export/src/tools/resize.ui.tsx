// Resize, UI side: the design in the size being looked at, all chosen sizes beside each other, and how to fill them.
import { Body, Button, Footer, Icon, IconButton, Notice, Progress, Segmented, Select, cx, useBoot, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { client } from '../client';
import { Outcome, savedText } from '../components/Outcome';
import { SaveSheet } from '../components/SaveSheet';
import { InsideNotice, NoFrames, ScopeBar } from '../components/ScopeBar';
import { SizePicker } from '../components/SizePicker';
import { BackdropPicker, LayerPicker } from '../components/BackdropPicker';
import { sideways } from '../components/sideways';
import { NO_EDGES, edgesOf } from '../lib/edges';
import { fileBase } from '../lib/paths';
import { lostNote } from '../lib/saved';
import { dragFocus, howToResize, sizesOf, type Focus, type ResizeMode } from '../lib/resize';
import type { Preset } from '../lib/sizes';
import { context, encode, newCanvas, pixelsOf } from '../ui/canvas';
import { useEditing, useFrameSet } from '../ui/frameset';
import { useTask } from '../ui/hooks';
import type { JobResult } from '../ui/jobs/job';
import { RESIZE_DEFAULTS, focusKey, focusOf, planResize, portableResize, resizeOptions, runResize, type ResizeOptions } from '../ui/jobs/resize';
import { loadBackdrop } from '../ui/jobs/shots';
import { usePeeks } from '../ui/peeks';
import { drawResized, planResized, type Resized } from '../ui/resizeart';
import { colorsOf, drawBehind } from '../ui/shotart';
import { saveAll } from '../ui/zip';

const MODES: ReadonlyArray<Option<ResizeMode>> = [
  { value: 'auto', label: 'Auto' },
  { value: 'crop', label: 'Crop' },
  { value: 'fit', label: 'Add room' },
];

const FORMATS: ReadonlyArray<Option<ResizeOptions['format']>> = [
  { value: 'best', label: 'Best format' },
  { value: 'png', label: 'PNG' },
  { value: 'jpg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
];

/** The big preview and the largest tile, in CSS px. */
const BIG = { width: 336, height: 226 };
const TILE = { width: 84, height: 50 };

/** A canvas with the design in one size, as large as fits the box. */
function SizeCanvas(props: { plan: Resized; picture: HTMLCanvasElement | undefined; box: { width: number; height: number }; round: string }) {
  const { plan, picture, box } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const k = Math.min(box.width / plan.width, box.height / plan.height);
  const w = Math.max(2, Math.round(plan.width * k));
  const h = Math.max(2, Math.round(plan.height * k));
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const sharp = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    canvas.width = Math.round(w * sharp);
    canvas.height = Math.round(h * sharp);
    drawResized(context(canvas), plan, picture, (w * sharp) / plan.width);
  }, [plan, picture, props.round, w, h]);
  return <canvas ref={ref} style={{ width: `${w}px`, height: `${h}px` }} />;
}

export function Resize() {
  const toast = useToast();
  const boot = useBoot();
  const editing = useEditing();
  const selection = useSelection();
  const [stored, setStored] = useStored<Partial<ResizeOptions>>('resize.settings', RESIZE_DEFAULTS);
  const [edited, setEdited] = useState(() => resizeOptions(editing ? editing.options : null));
  // What is kept in view, and a layer put behind, belong to this file, so they are not remembered for the next one.
  const [focus, setFocus] = useState<Record<string, Focus>>(editing ? edited.focus : {});
  const [photo, setPhoto] = useState<ResizeOptions['room'] | null>(null);
  const options = useMemo(() => ({ ...(editing ? edited : { ...portableResize(resizeOptions(stored)), ...(photo ? { room: photo } : {}) }), focus }), [edited, stored, photo, focus]);
  const patch = (next: Partial<ResizeOptions>) => {
    const all: ResizeOptions = { ...options, ...next };
    if (editing) {
      setEdited(all);
      return;
    }
    setPhoto(all.room.kind === 'layer' ? all.room : null);
    setStored(portableResize(all));
  };

  const task = useTask();
  const { busy } = task.state;
  const frames = useFrameSet('box', { hold: busy });
  const { picked, pages, list } = frames;
  const { pictures, round } = usePeeks(picked);
  const [choosing, setChoosing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [at, setAt] = useState(0);
  const [view, setView] = useState('');
  const [done, setDone] = useState<{ key: string; result: JobResult } | null>(null);
  const [layer, setLayer] = useState<HTMLCanvasElement | null>(null);
  const drag = useRef<{ x: number; y: number; from: Focus } | null>(null);

  const design = picked[Math.min(at, picked.length - 1)];
  const picture = design ? pictures.get(design.id) : undefined;
  const sizes = useMemo(() => sizesOf(options.sizes), [options.sizes]);
  const seen = sizes.find((s) => s.id === view) || sizes[0];
  const edges = useMemo(() => {
    if (!picture) return NO_EDGES;
    const { data, width, height } = pixelsOf(picture);
    return edgesOf(data, width, height);
  }, [picture]);
  const colors = useMemo(() => colorsOf(design && picture ? new Map([[design.id, picture]]) : new Map()), [picture]);
  const { room } = options;

  useEffect(() => {
    let alive = true;
    setLayer(null);
    if (room.kind !== 'layer') return undefined;
    loadBackdrop(room, 900).then(
      (loaded) => alive && setLayer(loaded),
      () => alive && toast(`"${room.name}" is no longer in this file.`, true),
    );
    return () => {
      alive = false;
    };
  }, [room.kind === 'layer' ? room.id : '']);

  const planFor = (size: Preset, of = design): Resized => planResized({ design: of, target: size, mode: options.mode, focus: focusOf(focus, design.id, size.id), edges, room, colors, picture, layer });
  const plans = useMemo(() => (design ? sizes.map((size) => planFor(size)) : []), [design, sizes, options.mode, room, focus, edges, colors, picture, layer]);
  const big = seen ? plans[sizes.indexOf(seen)] : undefined;
  const roomy = design && sizes.some((s) => howToResize(options.mode, design, s, edges) === 'fit');
  const count = planResize(picked, options).length;

  const key = JSON.stringify([options, picked.map((p) => [p.id, p.width, p.height])]);
  const result = done && done.key === key ? done.result : null;

  const own = design && seen ? focus[focusKey(design.id, seen.id)] : undefined;
  const useForAll = () => {
    if (!own || !design) return;
    const rest = Object.keys(focus).filter((k) => k.indexOf(`${design.id}|`) !== 0);
    const next: Record<string, Focus> = { [focusKey(design.id)]: own };
    for (const k of rest) if (k !== design.id) next[k] = focus[k];
    setFocus(next);
  };
  const cropped = !!big && big.how === 'crop' && (big.at.width > big.width + 1 || big.at.height > big.height + 1);
  const onDown = (e: PointerEvent) => {
    if (!cropped || !design || !seen || busy) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, from: focusOf(focus, design.id, seen.id) };
  };
  const onMove = (e: PointerEvent) => {
    if (!drag.current || !big || !design || !seen) return;
    const k = Math.min(BIG.width / big.width, BIG.height / big.height);
    setFocus({ ...focus, [focusKey(design.id, seen.id)]: dragFocus(design, big, drag.current.from, (e.clientX - drag.current.x) / k, (e.clientY - drag.current.y) / k) });
  };
  const onUp = () => {
    drag.current = null;
  };

  const run = async () => {
    if (busy || count === 0) return;
    setDone(null);
    task.start(count, 'Looking at the designs');
    try {
      const { layers, lost } = await frames.again();
      const made = await runResize({ layers, options, fileName: boot.fileName, run: 1, steps: task });
      if (task.stopped()) return;
      if (made.files.length === 0) {
        toast(made.failed[0] || 'Nothing could be exported.', true);
        return;
      }
      if (lost.length > 0) made.notes.push(lostNote(lost));
      saveAll(`${fileBase(picked.length === 1 ? picked[0].name : boot.fileName, 'design')} sizes.zip`, made.files);
      setDone({ key, result: made });
      toast(...savedText(made, pluralize(made.files.length, 'picture'), 'picture'));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      task.finish();
    }
  };

  /** The design in view, in every size, as frames in Figma. */
  const place = async () => {
    if (placing || busy || !design) return;
    setPlacing(true);
    try {
      const now = (await frames.again()).layers.find((l) => l.id === design.id);
      if (!now) throw new Error(`"${design.name}" is no longer in this file, or hidden.`);
      const shots = [];
      for (let i = 0; i < sizes.length; i++) {
        const plan = planFor(sizes[i], now);
        let bytes: Uint8Array | null = null;
        if (plan.behind && typeof plan.behind !== 'string') {
          const k = Math.min(1, 1600 / Math.max(plan.width, plan.height));
          const canvas = newCanvas(plan.width * k, plan.height * k);
          drawBehind(context(canvas), plan.behind, canvas.width, canvas.height);
          bytes = await encode(canvas, 'jpg', 0.92);
        }
        shots.push({
          name: `${design.name}, ${sizes[i].group}, ${sizes[i].label}`,
          width: plan.width,
          height: plan.height,
          behind: bytes ? { bytes } : { hex: typeof plan.behind === 'string' ? plan.behind : '#FFFFFF' },
          bands: plan.bands,
          items: [{ id: design.id, kind: 'flat' as const, screen: 0, cx: plan.at.x + plan.at.width / 2, cy: plan.at.y + plan.at.height / 2, width: plan.at.width, height: plan.at.height, turn: 0 }],
        });
      }
      const placed = await client.call('shots.place', { shots, frame: 'none', shadow: false });
      toast(`${pluralize(placed, 'frame')} on the canvas, ready to adjust by hand.`);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setPlacing(false);
    }
  };

  const header = (
    <div class="export-top">
      <ScopeBar frames={frames} locked={busy} plain />
    </div>
  );
  if (list && pages.length === 0 && !busy) {
    return (
      <>
        {header}
        <NoFrames frames={frames} title="Select a design to resize" hint="A post, a banner or any other frame. It comes out in every size you tick, for social posts, ads and app stores." />
      </>
    );
  }
  if (choosing) return <SizePicker value={options.sizes} onChange={(ids) => patch({ sizes: ids })} onClose={() => setChoosing(false)} />;

  return (
    <>
      {header}
      <Body>
        {big && seen && design ? (
          <div class="export-shot">
            <div class={cx('export-shot-big', cropped && 'is-movable')} title={cropped ? 'Drag to choose what is kept' : undefined} style={{ height: `${BIG.height}px` }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
              <SizeCanvas plan={big} picture={picture} box={BIG} round={round} />
            </div>
            <div class="k-line k-between export-shot-name">
              <span class="k-clip" title={`${seen.group}, ${seen.label}`}>
                {seen.label}{' '}
                <span class="k-muted">
                  {seen.group}, {seen.width} {'\u00d7'} {seen.height}
                </span>
              </span>
              <span class="k-line">
                {own && sizes.length > 1 && (
                  <button type="button" class="k-link" title="Keeps the same part of the design in every size" onClick={useForAll}>
                    Use in all
                  </button>
                )}
                {picked.length > 1 && (
                  <>
                    <IconButton icon="chevron-left" label="Previous design" onClick={() => setAt((picked.indexOf(design) + picked.length - 1) % picked.length)} />
                    <span class="k-muted">
                      {picked.indexOf(design) + 1} of {picked.length}
                    </span>
                    <IconButton icon="chevron-right" label="Next design" onClick={() => setAt((picked.indexOf(design) + 1) % picked.length)} />
                  </>
                )}
              </span>
            </div>
          </div>
        ) : (
          sizes.length === 0 && <Notice>No sizes are chosen yet.</Notice>
        )}
        {design && sizes.length > 0 && (
          <div class="export-layouts is-sizes" onWheel={sideways}>
            {sizes.map((size, i) => (
              <button key={size.id} type="button" class={cx('export-size-tile', seen === size && 'is-seen')} title={`${size.group}, ${size.label}, ${size.width} \u00d7 ${size.height}`} onClick={() => setView(size.id)}>
                <span class="export-size-view">
                  <SizeCanvas plan={plans[i]} picture={picture} box={TILE} round={round} />
                </span>
                <span class="k-clip">{size.label}</span>
              </button>
            ))}
          </div>
        )}
        <InsideNotice frames={frames} />
        {result && <Outcome result={result} noun="picture" />}
        {frames.error && <Notice kind="warn">{frames.error}</Notice>}
      </Body>
      {saving ? (
        <SaveSheet frames={frames} tool="resize" options={options} suggestion={`${boot.fileName} sizes`} onClose={() => setSaving(false)} />
      ) : picking ? (
        <LayerPicker
          selection={selection}
          onCancel={() => setPicking(false)}
          onPick={(found) => {
            patch({ room: found });
            setPicking(false);
          }}
        />
      ) : (
        <>
          <div class="export-dock">
            {busy ? (
              <Progress value={task.progress} />
            ) : (
              <>
                <div class="export-pair is-format">
                  <button type="button" class="export-choose" onClick={() => setChoosing(true)}>
                    <span class="k-grow">{sizes.length === 0 ? 'Choose sizes' : pluralize(sizes.length, 'size')}</span>
                    <Icon name="chevron-right" size={14} />
                  </button>
                  <Select hint="File format" value={options.format} options={FORMATS} onChange={(format) => patch({ format })} />
                </div>
                <Segmented value={options.mode} options={MODES} onChange={(mode) => patch({ mode })} />
                {roomy && (
                  <BackdropPicker
                    value={room}
                    colors={colors}
                    picture={picture}
                    edges={edges}
                    onChange={(next) => patch({ room: next })}
                    onPick={() => {
                      if (frames.scope.kind === 'selection') frames.setScope({ kind: 'picked', ids: picked.map((l) => l.id) });
                      setPicking(true);
                    }}
                  />
                )}
              </>
            )}
          </div>
          <Footer meta={busy ? `${Math.min(task.state.done + 1, task.state.total)} of ${task.state.total}` : ''}>
            {busy ? (
              <Button onClick={task.stop}>Stop</Button>
            ) : (
              <>
                <Button icon="save" title="Keeps the designs and sizes, to run again from Saved exports" disabled={count === 0} onClick={() => setSaving(true)}>
                  {editing ? 'Update' : 'Save setup'}
                </Button>
                <Button title="Puts this design on the canvas in every size, as frames you can edit" disabled={count === 0 || placing} onClick={place}>
                  Place
                </Button>
              </>
            )}
            <Button variant="primary" disabled={busy || count === 0} onClick={run}>
              {count === 0 ? 'Export' : `Export ${count}`}
            </Button>
          </Footer>
        </>
      )}
    </>
  );
}
