// Filters, UI side: the image split before | after, looks as pictures, and the effects in use, one line each.
// The preview runs on a small copy; the full image is processed when the result is applied.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, Empty, Field, Footer, IconButton, Notice, Progress, SectionHeader, Segmented, copyText, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { EffectPicker } from '../components/EffectPicker';
import { EffectRow } from '../components/EffectRow';
import { PresetPicker, Thumb } from '../components/PresetPicker';
import { SplitStage } from '../components/SplitStage';
import { decode, errorText, paint, pictureKey, pixelsAt, pngBytes, runSliced } from '../components/canvas';
import { useImages } from '../components/hooks';
import { applyStack, cleanStack, createFilter, createPass, mixOf, numberOf, paramsOf, placeFilter, refit, specOf, type Filter, type FilterKind } from '../lib/filters';
import { fitWithin, rowsPerSlice } from '../lib/raster';
import { cleanSaved, clipText, readClip, readRecipe, sameStack, saveLook, stackFor, type Recipe, type SavedLook } from '../lib/recipe';
import type { Preset } from '../presets/preset';
import { LOOKS, REFERENCE_SIDE, buildLook, fitStack, lookOf, type Look } from '../presets/filters';

/** Long side of the live preview. */
const PREVIEW_SIDE = 480;
/** Long side of the picture on a look's tile. */
const THUMB_SIDE = 152;
/** Figma takes images up to this many pixels a side. */
const MAX_SIDE = 4096;
/** How large sizes in px are drawn on a tile. Dots drawn true to scale would turn to plain grey, bends drawn at half size would tear the picture. */
const TILE_ZOOM: Record<string, number> = { 'Glass and lens': 0.22, Warped: 0.22, Pieces: 0.42 };
const MAX_UNDO = 60;

const DEFAULT_STACK = buildLook(LOOKS[1]);
const OWN_GROUP = 'Yours';
const RESULTS: ReadonlyArray<Option<'replace' | 'layer'>> = [
  { value: 'replace', label: 'Replace fill' },
  { value: 'layer', label: 'New layer above' },
];

const count = (n: number) => n.toLocaleString('en-US');
/** All that decides what a filter does to pixels. */
const workOf = (f: Filter) => JSON.stringify([f.kind, f.values, mixOf(f)]);

/** A tile of the looks strip: a ready-made look, or one the person saved. */
interface LookTile extends Preset {
  look?: Look;
  saved?: SavedLook;
}
const READY: LookTile[] = LOOKS.map((look) => ({ id: look.id, label: look.label, group: look.group, note: look.note, look }));

export function Filters() {
  const toast = useToast();
  const images = useImages();
  const { state, list } = images;
  const source = state.status === 'ready' ? state.source : null;
  const [stored, setStored, stackReady] = useStored<Filter[]>('filters.stack', DEFAULT_STACK);
  const stack = useMemo(() => cleanStack(stored), [stored]);
  const [side, setSide, sideReady] = useStored<number>('filters.side', 0);
  const [wanted, setWanted] = useStored<'replace' | 'layer'>('filters.result', 'replace');
  const [clip, setClip] = useStored<Recipe | null>('filters.clipboard', null);
  const [keptLooks, setKeptLooks] = useStored<SavedLook[]>('filters.saved', []);
  const saved = useMemo(() => cleanSaved(keptLooks), [keptLooks]);
  const [open, setOpen] = useStored<number>('filters.open', 0);

  const [picking, setPicking] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [lifted, setLifted] = useState(0);
  const [work, setWork] = useState<{ share: number; label: string } | null>(null);
  const beforeRef = useRef<HTMLCanvasElement>(null);
  const afterRef = useRef<HTMLCanvasElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const applyRun = useRef(0);

  // A small copy for the preview, and how small it is next to the image that gets applied.
  const base = useMemo(() => {
    if (!source) return null;
    const image = pixelsAt(source.canvas, PREVIEW_SIDE);
    const full = fitWithin(source.canvas.width, source.canvas.height, MAX_SIDE);
    const tones = new Uint32Array(256);
    for (let i = 0; i < image.data.length; i += 4) tones[Math.round(0.2126 * image.data[i] + 0.7152 * image.data[i + 1] + 0.0722 * image.data[i + 2])]++;
    return { image, tones, thumb: pixelsAt(source.canvas, THUMB_SIDE), key: String(pictureKey(source.canvas)), scale: image.width / full.width, fullWidth: full.width, fullHeight: full.height, side: Math.max(full.width, full.height) };
  }, [source]);
  const full = base ? base.side : REFERENCE_SIDE;

  // ---------- Changes to the stack, with a way back ----------

  const latest = useRef(stack);
  latest.current = stack;
  const past = useRef<Filter[][]>([]);
  const last = useRef({ setting: '', at: 0 });
  /** `setting` names what is being dragged: one drag is one step back. */
  const change = (next: Filter[], setting = '') => {
    const now = Date.now();
    if (!setting || setting !== last.current.setting || now - last.current.at > 1000) past.current = past.current.concat([latest.current]).slice(-MAX_UNDO);
    last.current = { setting, at: now };
    latest.current = next;
    setStored(next);
  };
  const undo = () => {
    const before = past.current.pop();
    last.current = { setting: '', at: 0 };
    if (before) setStored(before);
  };

  useEffect(() => {
    if (!base || !source || !stackReady || !sideReady) return;
    past.current = [];
    // A layer filtered before brings its own effects back. Otherwise the ones in use are fitted to the new picture.
    const recipe = source.fromOriginal ? readRecipe(source.recipe) : null;
    if (recipe) setStored(stackFor(recipe, base.side));
    else if (side > 0 && side !== base.side) setStored(fitStack(stack, side, base.side));
    setSide(base.side);
  }, [base, stackReady, sideReady]);

  // ---------- Live preview ----------

  useEffect(() => {
    // Another picture: show it untouched on both sides until its first preview is ready, and drop any apply still running.
    applyRun.current++;
    setWork(null);
    if (!base || picking) return;
    paint(beforeRef.current, base.image.data, base.image.width, base.image.height);
    paint(afterRef.current, base.image.data, base.image.width, base.image.height);
  }, [base, picking]);

  const shownBase = useRef(base);
  shownBase.current = base;
  const loop = useRef({ running: false, dirty: false });
  /** What the picture looks like after each effect, so that moving one slider only redoes what comes after it. */
  const steps = useRef<{ base: typeof base; items: Array<{ work: string; data: Uint8ClampedArray }> }>({ base: null, items: [] });
  useEffect(() => {
    if (!base || picking) return;
    loop.current.dirty = true;
    if (loop.current.running) return;
    loop.current.running = true;
    void (async () => {
      while (loop.current.dirty) {
        loop.current.dirty = false;
        const at = shownBase.current;
        if (!at) break;
        const { image, scale } = at;
        const active = latest.current.filter((f) => f.on);
        const done = steps.current.base === at ? steps.current.items : [];
        const items: typeof done = [];
        for (const filter of active) {
          const wish = workOf(filter);
          const k = items.length;
          if (done[k] && done[k].work === wish && done.slice(0, k).every((d, i) => d === items[i])) {
            items.push(done[k]);
            continue;
          }
          const data = new Uint8ClampedArray(k > 0 ? items[k - 1].data : image.data);
          const finished = await runSliced(createPass(data, image.width, image.height, filter, scale), rowsPerSlice(image.width), () => undefined, () => shownBase.current !== at);
          if (!finished) break;
          items.push({ work: wish, data });
        }
        if (shownBase.current !== at) {
          loop.current.dirty = true;
          continue;
        }
        steps.current = { base: at, items };
        paint(afterRef.current, items.length > 0 ? items[items.length - 1].data : image.data, image.width, image.height);
      }
      loop.current.running = false;
    })();
  }, [base, stack, picking]);

  // ---------- Looks, copying and saving ----------

  const tiles = useMemo(() => saved.map((s): LookTile => ({ id: s.id, label: s.name, group: OWN_GROUP, note: s.stack.map((f) => specOf(f.kind).label).join(', '), saved: s })).concat(READY), [saved]);
  const inUse = useMemo(() => {
    const own = saved.filter((s) => sameStack(stackFor(s, full), stack))[0];
    return own ? own.id : lookOf(stack, full);
  }, [saved, stack, full]);
  const pick = (tile: LookTile) => {
    change(tile.saved ? stackFor(tile.saved, full) : tile.look ? buildLook(tile.look, full) : []);
    setOpen(0);
  };

  const copy = () => {
    const recipe: Recipe = { stack, side: full };
    setClip(recipe);
    copyText(clipText(recipe));
    toast(`Copied ${pluralize(stack.length, 'effect')}`);
  };
  const paste = (recipe: Recipe) => {
    change(stackFor(recipe, full));
    setOpen(0);
    toast(`Pasted ${pluralize(recipe.stack.length, 'effect')}`);
  };
  const pasteRef = useRef(paste);
  pasteRef.current = paste;
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const recipe = readClip(e.clipboardData && e.clipboardData.getData('text/plain'));
      if (!recipe) return;
      e.preventDefault();
      pasteRef.current(recipe);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  const save = () => {
    const name = (naming || '').trim();
    if (!name) return;
    setKeptLooks(saveLook(saved, name, { stack, side: full }));
    setNaming(null);
    toast(`Saved ${name}`);
  };

  // ---------- Effects ----------

  const add = (kind: FilterKind) => {
    const id = stack.reduce((max, f) => Math.max(max, f.id), 0) + 1;
    change(stack.concat(refit([createFilter(kind, id)], REFERENCE_SIDE, full)));
    setOpen(id);
    added.current = id;
    setPicking(false);
  };

  const grip = (id: number) => (e: PointerEvent) => {
    e.preventDefault();
    setLifted(id);
    setOpen(0);
    const move = (at: PointerEvent) => {
      const box = rowsRef.current;
      if (!box) return;
      const now = latest.current;
      const from = now.findIndex((f) => f.id === id);
      const above = Array.from(box.children).filter((row, i) => {
        const rect = row.getBoundingClientRect();
        return i !== from && at.clientY > rect.top + rect.height / 2;
      }).length;
      if (from !== -1 && above !== from) change(placeFilter(now, from, above), `move ${id}`);
    };
    const drop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', drop);
      last.current = { setting: '', at: 0 };
      setLifted(0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
  };

  // A new effect opens at the end of the list: bring it into view.
  const added = useRef(0);
  useEffect(() => {
    const id = added.current;
    if (picking || !id || !rowsRef.current) return;
    added.current = 0;
    const row = rowsRef.current.querySelector(`[data-id="${id}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
  }, [picking, stack]);

  // ---------- Applying ----------

  const isFill = source !== null && source.kind === 'fill';
  const mode: 'replace' | 'layer' = isFill && wanted !== 'layer' ? 'replace' : 'layer';
  const active = stack.filter((f) => f.on);

  /** The picture at full size through the whole stack, as a PNG file. Null when it is no longer wanted. */
  const render = async (canvas: HTMLCanvasElement, tick: (share: number) => void, stale: () => boolean): Promise<{ bytes: Uint8Array; recipe: Recipe } | null> => {
    const image = pixelsAt(canvas, MAX_SIDE);
    const own = fitStack(stack, full, Math.max(image.width, image.height));
    const run = own.filter((f) => f.on);
    for (let i = 0; i < run.length; i++) {
      const pass = createPass(image.data, image.width, image.height, run[i], 1);
      if (!(await runSliced(pass, rowsPerSlice(image.width), (share) => tick((i + share) / run.length), stale))) return null;
    }
    const bytes = await pngBytes(image.data, image.width, image.height);
    return stale() ? null : { bytes, recipe: { stack: own, side: Math.max(image.width, image.height) } };
  };

  const apply = async () => {
    if (!source) return;
    const id = ++applyRun.current;
    const stale = () => applyRun.current !== id;
    const targets = list.length > 1 ? list.map((layer) => ({ nodeId: layer.nodeId, name: layer.name })) : [{ nodeId: source.nodeId, name: source.name }];
    const done: string[] = [];
    let failed = '';
    let covers = 0;
    let drawnShare = -1;
    for (let i = 0; i < targets.length && !stale(); i++) {
      const { nodeId, name } = targets[i];
      const label = targets.length > 1 ? `${i + 1} of ${targets.length} · ${name}` : name;
      const tick = (share: number) => {
        const all = (i + share) / targets.length;
        if (all - drawnShare < 0.01 && share > 0) return;
        drawnShare = all;
        setWork({ share: all, label });
      };
      tick(0);
      try {
        const canvas = nodeId === source.nodeId ? source.canvas : (await decode((await client.call('filters.read', { nodeId })).bytes)).canvas;
        const result = await render(canvas, tick, stale);
        if (!result) break;
        const applied = await client.call('filters.apply', { nodeId, bytes: result.bytes, mode, recipe: result.recipe, commit: false });
        done.push(nodeId);
        if (applied.covers) covers++;
        if (targets.length === 1) toast(mode === 'replace' ? `Replaced the image on ${name}` : `Added ${applied.name} ${applied.place} ${name}${applied.covers ? '. It hides the layers inside, because nothing can be added in an instance' : ''}`);
      } catch (e) {
        failed = errorText(e);
        if (targets.length === 1) toast(failed, true);
      }
    }
    if (done.length > 0) {
      await client.call('filters.commit');
      if (mode === 'replace') images.mark(done, true);
    }
    if (targets.length > 1) {
      const missed = targets.length - done.length;
      const words = mode === 'replace' ? `Replaced ${pluralize(done.length, 'image')}` : `Added ${pluralize(done.length, 'layer')}${covers > 0 ? `, ${covers} over the contents of an instance` : ''}`;
      toast(stale() ? `Stopped after ${done.length} of ${targets.length}` : missed > 0 ? `${words}. ${missed} failed: ${failed}` : words, missed > 0 && !stale());
    }
    if (!stale()) setWork(null);
  };
  const stop = () => {
    applyRun.current++;
    setWork(null);
  };

  const filtered = list.filter((layer) => layer.filtered);
  const restore = async () => {
    try {
      const nodeIds = filtered.map((layer) => layer.nodeId);
      const result = await client.call('filters.restore', { nodeIds });
      images.mark(nodeIds, false);
      change([]);
      toast(result.restored === 1 ? 'Put the original image back' : `Put ${pluralize(result.restored, 'original image')} back`);
    } catch (e) {
      toast(errorText(e), true);
    }
  };

  // ---------- The panel ----------

  if (!source || !base) {
    return (
      <>
        <Body>
          {state.status === 'error' ? (
            <Notice kind="warn">{state.message}</Notice>
          ) : state.status === 'loading' ? (
            <Empty icon="image" title="Reading the layer" hint="Getting its pixels from Figma." />
          ) : (
            <Empty icon="image" title="Select an image" hint="Select several to change them together. A layer without an image fill is captured as a picture first." />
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

  if (picking) return <EffectPicker image={base.thumb} imageKey={base.key} onPick={add} onClose={() => setPicking(false)} />;

  const many = list.length > 1;
  const opened = stack.filter((f) => f.id === open)[0];
  const keys = opened ? paramsOf(opened).map((p) => p.key) : [];
  const point =
    opened && opened.on && keys.indexOf('cx') !== -1 && keys.indexOf('cy') !== -1
      ? {
          x: numberOf(opened, 'cx'),
          y: numberOf(opened, 'cy'),
          ratio: base.image.width / base.image.height,
          label: `Drag to move the centre of ${specOf(opened.kind).label}`,
          onMove: (cx: number, cy: number) => change(latest.current.map((f) => (f.id === opened.id ? { ...f, values: { ...f.values, cx, cy } } : f)), `centre ${opened.id}`),
        }
      : null;

  return (
    <>
      <Body>
        <div class="image-sticky">
          <SplitStage height={184} hold point={point} before={<canvas ref={beforeRef} class="image-fit" />} after={<canvas ref={afterRef} class="image-fit" />} beforeTag="Before" afterTag="After">
            {many && (
              <span class="image-pager" onPointerDown={(e) => e.stopPropagation()}>
                <IconButton size="s" icon="chevron-left" label="Show the previous image" disabled={images.index === 0} onClick={() => images.show(images.index - 1)} />
                {`${images.index + 1} of ${list.length}`}
                <IconButton size="s" icon="chevron-right" label="Show the next image" disabled={images.index === list.length - 1} onClick={() => images.show(images.index + 1)} />
              </span>
            )}
            {work && (
              <div class="image-stage-progress">
                <Progress value={work.share} />
              </div>
            )}
          </SplitStage>
        </div>
        {!isFill && <Notice>This layer has no image fill, so it was captured as a picture. The result goes on a new layer above it.</Notice>}

        <PresetPicker
          noun="looks"
          presets={tiles}
          value={inUse}
          onPick={pick}
          removable={(tile) => tile.saved !== undefined}
          onRemove={(tile) => setKeptLooks(saved.filter((s) => s.id !== tile.id))}
          picture={(tile) => (
            <Thumb
              cache
              watch={`look ${tile.saved ? JSON.stringify(tile.saved.stack) : tile.id} ${base.key}`}
              draw={(canvas) => {
                const { data, width, height } = base.thumb;
                const tileStack = tile.saved ? stackFor(tile.saved, REFERENCE_SIDE) : tile.look ? buildLook(tile.look) : [];
                paint(canvas, applyStack(data, width, height, tileStack, TILE_ZOOM[tile.group] || 0.5), width, height);
              }}
            />
          )}
        />

        <div>
          <SectionHeader title="Effects">
            <IconButton size="s" icon="undo" label="Undo the last change" disabled={past.current.length === 0} onClick={undo} />
            <Button size="s" variant="quiet" disabled={stack.length === 0} onClick={copy}>
              Copy
            </Button>
            <Button size="s" variant="quiet" disabled={!readRecipe(clip)} onClick={() => clip && readRecipe(clip) && paste(readRecipe(clip) as Recipe)}>
              Paste
            </Button>
            <Button size="s" variant="quiet" disabled={stack.length === 0} onClick={() => setNaming(naming === null ? '' : null)}>
              Save
            </Button>
          </SectionHeader>
          {naming !== null && (
            <div class="image-naming">
              <Field value={naming} placeholder="Name this look" onInput={setNaming} onEnter={save} />
              <Button size="s" disabled={!naming.trim()} onClick={save}>
                Save look
              </Button>
            </div>
          )}
          <div ref={rowsRef} class={lifted ? 'image-group is-moving' : 'image-group'}>
            {stack.map((filter, index) => (
              <EffectRow
                key={filter.id}
                filter={filter}
                open={filter.id === open}
                lifted={filter.id === lifted}
                tones={base.tones}
                onToggle={() => setOpen(filter.id === open ? 0 : filter.id)}
                onChange={(next, setting) => change(stack.map((f) => (f.id === filter.id ? next : f)), `${setting} ${filter.id}`)}
                onRemove={() => change(stack.filter((f) => f.id !== filter.id))}
                onGrip={grip(filter.id)}
                onStep={(delta) => change(placeFilter(stack, index, index + delta))}
              />
            ))}
          </div>
          <div class="image-add">
            <Button block size="s" icon="plus" onClick={() => setPicking(true)}>
              Add effect
            </Button>
          </div>
        </div>
        {isFill && <Segmented label="Result" value={mode} options={RESULTS} onChange={setWanted} />}
      </Body>
      <Footer
        meta={
          work
            ? work.label
            : many
              ? images.others > 0
                ? `${pluralize(images.others, 'other layer')} left out`
                : `${count(base.fullWidth)} × ${count(base.fullHeight)}`
              : `${source.name} · ${count(base.fullWidth)} × ${count(base.fullHeight)}`
        }
      >
        {work ? (
          <Button onClick={stop}>Stop</Button>
        ) : (
          <>
            {filtered.length > 0 ? (
              <Button onClick={restore}>Restore original</Button>
            ) : (
              <Button disabled={stack.length === 0} onClick={() => change([])}>
                Reset
              </Button>
            )}
            <Button variant="primary" disabled={active.length === 0} onClick={apply}>
              {many ? `Apply to ${list.length} images` : mode === 'replace' ? 'Replace fill' : 'Add layer'}
            </Button>
          </>
        )}
      </Footer>
    </>
  );
}
