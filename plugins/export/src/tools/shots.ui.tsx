// Portfolio shots, UI side: a large preview of the picture, the layouts to tick, and the sites to make them for.
import { Body, Button, Checkbox, Chip, Footer, Icon, IconButton, Notice, Progress, Segmented, Select, cx, useBoot, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { client } from '../client';
import { BackdropPicker, LayerPicker } from '../components/BackdropPicker';
import { Outcome, savedText } from '../components/Outcome';
import { SaveSheet } from '../components/SaveSheet';
import { InsideNotice, NoFrames, ScopeBar } from '../components/ScopeBar';
import { sideways } from '../components/sideways';
import { fileBase } from '../lib/paths';
import { lostNote } from '../lib/saved';
import { SITES, drawnAs, layoutOf, layoutsFor, planShot, planShots, siteOf, type FrameStyle, type LayoutId, type Shot, type SiteId } from '../lib/shots';
import type { LayerInfo } from '../lib/types';
import { context, encode, newCanvas } from '../ui/canvas';
import { useEditing, useFrameSet } from '../ui/frameset';
import { useTask } from '../ui/hooks';
import type { JobResult } from '../ui/jobs/job';
import { SHOT_DEFAULTS, layoutsToMake, loadBackdrop, portableShots, runShots, shotOptions, type ShotOptions } from '../ui/jobs/shots';
import { usePeeks } from '../ui/peeks';
import { behindShot, colorsOf, drawShot, type Behind, type Look, type Pictures } from '../ui/shotart';
import { saveAll } from '../ui/zip';

const FRAMES: ReadonlyArray<Option<FrameStyle>> = [
  { value: 'none', label: 'No frame' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** The big preview and one tile, in CSS px. */
const BIG = { width: 336, height: 252 };
const TILE = 69;

/** A canvas that draws a shot as large as fits. `round` changes when the pictures did. */
function ShotCanvas(props: { shot: Shot; pictures: Pictures; look: Look; behind: Behind; round: string; width: number; height: number }) {
  const { shot, pictures, look, behind, width, height } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  // A whole page is shown from its top.
  const k = Math.min(width / shot.width, height / Math.min(shot.height, shot.width * 1.25));
  const w = Math.round(shot.width * k);
  const h = Math.round(Math.min(height, shot.height * k));
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const sharp = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    canvas.width = Math.round(w * sharp);
    canvas.height = Math.round(h * sharp);
    drawShot(context(canvas), shot, pictures, look, behind, (w * sharp) / shot.width);
  }, [shot, props.round, look.frame, look.shadow, behind, w, h]);
  return <canvas ref={ref} style={{ width: `${w}px`, height: `${h}px` }} />;
}

export function Shots() {
  const toast = useToast();
  const boot = useBoot();
  const editing = useEditing();
  const selection = useSelection();
  const [stored, setStored] = useStored<Partial<ShotOptions>>('shots.settings', SHOT_DEFAULTS);
  const [edited, setEdited] = useState(() => shotOptions(editing ? editing.options : null));
  // A layer behind the screens, and which screens come first, belong to this file, so they are not kept for the next one.
  const [own, setOwn] = useState<Partial<Pick<ShotOptions, 'from' | 'backdrop'>>>({});
  const options = useMemo(() => (editing ? edited : { ...portableShots(shotOptions(stored)), ...own }), [edited, stored, own]);
  const patch = (next: Partial<ShotOptions>) => {
    const all: ShotOptions = { ...options, ...next };
    if (editing) {
      setEdited(all);
      return;
    }
    setOwn(all.backdrop.kind === 'layer' ? { from: all.from, backdrop: all.backdrop } : { from: all.from });
    setStored(portableShots(all));
  };

  const task = useTask();
  const { busy } = task.state;
  const frames = useFrameSet('box', { hold: busy });
  const { picked, pages, list } = frames;
  const { pictures, round } = usePeeks(picked);
  // Other screens start from the first again.
  const screens = picked.map((l) => l.id).join('|');
  useEffect(() => {
    if (!editing) setOwn((o) => (o.from ? { ...o, from: {} } : o));
  }, [screens]);
  const [view, setView] = useState<LayoutId | ''>('');
  const [shape, setShape] = useState<SiteId | ''>('');
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [done, setDone] = useState<{ key: string; result: JobResult } | null>(null);
  const [layer, setLayer] = useState<HTMLCanvasElement | null>(null);

  const usable = useMemo(() => layoutsFor(picked, options.sites), [picked, options.sites]);
  const ticked = useMemo(() => layoutsToMake(options, picked), [options, picked]);
  const seen = usable.some((l) => l.id === view) ? (view as LayoutId) : ticked[0];
  // A whole page is only made for sites that take tall pictures, so it is only shown for those.
  const shapes = options.sites.filter((id) => seen !== 'whole' || siteOf(id).tall);
  const site = siteOf(shape !== '' && shapes.indexOf(shape) !== -1 ? shape : shapes[0] || options.sites[0]);
  const colors = useMemo(() => colorsOf(pictures), [pictures]);
  const look: Look = { frame: options.frame, shadow: options.shadow };
  const plan = useMemo(() => planShots(picked, { ...options, layouts: ticked }), [picked, options, ticked]);
  /** The shots of the site in view, for the canvas. */
  const shotsHere = (layers: ReadonlyArray<LayerInfo>) => planShots(layers, { ...options, sites: [site.id], layouts: ticked }).filter((s) => !s.cover);
  const placeable = useMemo(() => shotsHere(picked).length, [picked, options, ticked, site]);
  const { backdrop } = options;

  useEffect(() => {
    let alive = true;
    setLayer(null);
    loadBackdrop(backdrop, 900).then(
      (picture) => alive && setLayer(picture),
      () => alive && backdrop.kind === 'layer' && toast(`"${backdrop.name}" is no longer in this file.`, true),
    );
    return () => {
      alive = false;
    };
  }, [backdrop.kind === 'layer' ? backdrop.id : '']);

  const shotFor = (id: LayoutId, at = site) => planShot(at, id, picked, options);
  const big = useMemo(() => (seen ? shotFor(seen) : null), [seen, site, picked, options]);
  const tiles = useMemo(() => usable.map((l) => ({ layout: l, shot: shotFor(l.id, siteOf('dribbble')) })), [usable, picked, options]);
  const behindOf = (shot: Shot): Behind => behindShot(backdrop, colors, shot, pictures, layer);
  const bigBehind = useMemo(() => (big ? behindOf(big) : ''), [big, colors, layer, round]);
  const tileBehind = useMemo(() => tiles.map(({ shot }) => (shot ? behindOf(shot) : '')), [tiles, colors, layer, round]);

  const key = JSON.stringify([options, picked.map((p) => [p.id, p.width, p.height])]);
  const result = done && done.key === key ? done.result : null;

  const toggleLayout = (id: LayoutId) => {
    const next = ticked.indexOf(id) === -1 ? ticked.concat(id) : ticked.filter((x) => x !== id);
    // Ticks for other kinds of screens are kept for the next selection that has them.
    if (next.length > 0) patch({ layouts: options.layouts.filter((x) => !usable.some((l) => l.id === x)).concat(next) });
  };
  const toggleSite = (id: SiteId) => {
    const on = options.sites.indexOf(id) !== -1;
    if (on && options.sites.length === 1) return;
    patch({ sites: SITES.map((s) => s.id).filter((s) => (s === id ? !on : options.sites.indexOf(s) !== -1)) });
    setShape(on ? '' : id);
  };
  const others = () => seen && patch({ from: { ...options.from, [seen]: (options.from[seen] || 0) + 1 } });

  const run = async () => {
    if (busy || plan.length === 0) return;
    setDone(null);
    task.start(plan.length, 'Looking at the screens');
    try {
      const { layers, lost } = await frames.again();
      const made = await runShots({ layers, options, fileName: boot.fileName, run: 1, steps: task });
      if (task.stopped()) return;
      if (made.files.length === 0) {
        toast(made.failed[0] || 'Nothing could be exported.', true);
        return;
      }
      if (lost.length > 0) made.notes.push(lostNote(lost));
      saveAll(`${fileBase(boot.fileName, 'shots')} shots.zip`, made.files);
      setDone({ key, result: made });
      toast(...savedText(made, pluralize(made.files.length, 'picture'), 'shot'));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      task.finish();
    }
  };

  /** The shots of the site in view, as frames in Figma. */
  const place = async () => {
    if (placing || busy) return;
    setPlacing(true);
    try {
      const { layers, lost } = await frames.again();
      const shots = shotsHere(layers);
      const placed = [];
      for (const shot of shots) {
        const behind = behindOf(shot);
        let picture: Uint8Array | null = null;
        if (typeof behind !== 'string') {
          // Figma takes pictures of up to 4096 px a side, and a whole page can be taller.
          const k = Math.min(1, 1600 / shot.width, 4096 / shot.height);
          const canvas = newCanvas(shot.width * k, shot.height * k);
          drawShot(context(canvas), { ...shot, items: [] }, pictures, look, behind, k);
          picture = await encode(canvas, 'jpg', 0.92);
        }
        placed.push({
          name: `${site.label} ${shot.path}`,
          width: shot.width,
          height: shot.height,
          behind: picture ? { bytes: picture } : { hex: behind as string },
          items: shot.items.map((item) => ({ ...item, id: shot.screens[item.screen].id, kind: drawnAs(shot.layout, shot.screens[item.screen]) })),
        });
      }
      const count = await client.call('shots.place', { shots: placed, frame: options.frame, shadow: options.shadow });
      toast(`${pluralize(count, 'shot')} on the canvas. ${lost.length > 0 ? lostNote(lost) : `The screens in ${count === 1 ? 'it' : 'them'} can be edited.`}`, lost.length > 0);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setPlacing(false);
    }
  };

  /** Holds on to the screens, so another layer can be selected for the backdrop. */
  const startPicking = () => {
    if (frames.scope.kind === 'selection') frames.setScope({ kind: 'picked', ids: picked.map((l) => l.id) });
    setPicking(true);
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
        <NoFrames frames={frames} title="Select the screens to show" hint="Phone screens, desktop pages or both. They are put in ready-made layouts at the sizes Dribbble and Behance ask for." />
      </>
    );
  }

  const files = plan.length;

  return (
    <>
      {header}
      <Body>
        {big && (
          <div class="export-shot">
            <button type="button" class="export-shot-big" title="Click to show other screens in it" disabled={busy} onClick={others} style={{ height: `${BIG.height}px` }}>
              <ShotCanvas shot={big} pictures={pictures} look={look} behind={bigBehind} round={round} width={BIG.width} height={BIG.height} />
            </button>
            <div class="k-line k-between export-shot-name">
              <span class="k-clip">
                {layoutOf(seen)?.label}{' '}
                <span class="k-muted">
                  {big.width} {'\u00d7'} {big.height}
                </span>
              </span>
              <span class="k-line">
                {shapes.length > 1 && (
                  <span class="export-mid">
                    <Select hint="Preview the size for" value={site.id} options={shapes.map((id) => ({ value: id, label: siteOf(id).label }))} onChange={setShape} />
                  </span>
                )}
                <IconButton icon="shuffle" label="Show other screens" disabled={busy || picked.length < 2} onClick={others} />
              </span>
            </div>
          </div>
        )}
        <div class="export-layouts" onWheel={sideways}>
          {tiles.map(
            ({ layout, shot }, i) =>
              shot && (
                <div key={layout.id} class={cx('export-layout', layout.id === seen && 'is-seen', ticked.indexOf(layout.id) !== -1 && 'is-on')}>
                  <button type="button" class="export-layout-view" title={layout.label} aria-label={`Show ${layout.label}`} disabled={busy} onClick={() => (setView(layout.id), ticked.indexOf(layout.id) === -1 && toggleLayout(layout.id))}>
                    <ShotCanvas shot={shot} pictures={pictures} look={look} behind={tileBehind[i]} round={round} width={TILE} height={TILE * 0.75} />
                  </button>
                  <button type="button" role="checkbox" class="export-layout-tick" aria-checked={ticked.indexOf(layout.id) !== -1} aria-label={`Make ${layout.label}`} disabled={busy} onClick={() => toggleLayout(layout.id)}>
                    <Icon name="check" size={10} />
                  </button>
                </div>
              ),
          )}
        </div>
        <InsideNotice frames={frames} />
        {result && <Outcome result={result} noun="shot" />}
        {frames.error && <Notice kind="warn">{frames.error}</Notice>}
      </Body>
      {saving ? (
        <SaveSheet frames={frames} tool="shots" options={options} suggestion={`${boot.fileName} shots`} onClose={() => setSaving(false)} />
      ) : picking ? (
        <LayerPicker
          selection={selection}
          onCancel={() => setPicking(false)}
          onPick={(found) => {
            patch({ backdrop: found });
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
                <div class="k-chips">
                  {SITES.map((s) => (
                    <Chip key={s.id} selected={options.sites.indexOf(s.id) !== -1} title={s.hint} onClick={() => toggleSite(s.id)}>
                      {s.label}
                    </Chip>
                  ))}
                </div>
                <BackdropPicker value={backdrop} colors={colors} picture={big ? pictures.get(big.screens[0].id) : undefined} onChange={(next) => patch({ backdrop: next })} onPick={startPicking} />
                <div class="export-pair is-wide">
                  <Segmented value={options.frame} options={FRAMES} onChange={(frame) => patch({ frame })} />
                  <Checkbox checked={options.shadow} onChange={(shadow) => patch({ shadow })}>
                    Shadow
                  </Checkbox>
                </div>
              </>
            )}
          </div>
          <Footer meta={busy ? `${Math.min(task.state.done + 1, task.state.total)} of ${task.state.total} \u00b7 ${task.state.label}` : ''}>
            {busy ? (
              <Button onClick={task.stop}>Stop</Button>
            ) : (
              <>
                <Button icon="save" title="Keeps the screens, layouts and sites, to run again from Saved exports" disabled={files === 0} onClick={() => setSaving(true)}>
                  {editing ? 'Update' : 'Save setup'}
                </Button>
                <Button title={placeable === 0 ? `None of the ticked layouts can be made for ${site.label}` : `Puts the ${site.label} shots on the canvas as frames you can edit`} disabled={placeable === 0 || placing} onClick={place}>
                  Place
                </Button>
              </>
            )}
            <Button variant="primary" disabled={busy || files === 0} onClick={run}>
              {files === 0 ? 'Export' : `Export ${files}`}
            </Button>
          </Footer>
        </>
      )}
    </>
  );
}
