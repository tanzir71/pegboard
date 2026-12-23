// Vision, UI side: the selected frame against how it is seen, every simulation at once, and the colours that merge.
// The pixels are worked out here, on small copies for the panel and at full size for the canvas.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Footer, Icon, Progress, PropertyRow, Readout, Row, SectionHeader, Segmented, Slider, Stage, TilePicker, canvasToBytes, useSelection, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { num, pluralize, rgbToHex } from '@ofp/shared';
import { client } from '../client';
import { keyColours } from '../components/model';
import { Strip } from '../components/parts';
import { Compare, Picture, decodeImage, shrink, simulateNow, simulateSlowly } from '../components/pictures';
import { confusedPairs, pairLayers, type ConfusedPair, type FrameColours } from '../lib/confuse';
import type { LowOptions } from '../lib/lowvision';
import { blurSize } from '../lib/lowvision';
import { thousands } from '../lib/scope';
import { COLOUR_SIMS, LOW_SIMS, SIMULATIONS, isColourSim, simInfo, simLabel, simulateColor, strengthOf, type ColourSim, type SimId } from '../lib/vision';

type View = 'compare' | 'all' | 'pairs';

interface Loaded {
  id: string;
  name: string;
  width: number;
  height: number;
  reduced: boolean;
  image: ImageData;
  /** For the stage, and for the grid and the tiles. */
  small: ImageData;
  thumb: ImageData;
}

interface Work {
  label: string;
  value: number;
}

const FIRST_PICK: SimId[] = COLOUR_SIMS.map((s) => s.value);

/** The two colours as drawn on top, and as seen below. */
function PairTile(props: { pair: ConfusedPair }) {
  const { a, b, aSeen, bSeen } = props.pair;
  return (
    <span class="audit-merge" aria-hidden="true">
      {[a.hex, b.hex, aSeen, bSeen].map((c, i) => (
        <span key={i} style={{ background: c }} />
      ))}
    </span>
  );
}

export function Vision() {
  const toast = useToast();
  const sel = useSelection();
  const [view, setView] = useStored<View>('vision.view', 'compare');
  const [stored, setMode] = useStored<string>('vision.mode', 'deuteranopia');
  const [levels, setLevels] = useStored<Partial<Record<SimId, number>>>('vision.levels', {});
  const [picked, setPicked] = useStored<SimId[]>('vision.picked', FIRST_PICK);
  const [gaze, setGaze] = useState({ x: 0.5, y: 0.5 });
  const [source, setSource] = useState<Loaded | null>(null);
  const [colours, setColours] = useState<FrameColours | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [locked, setLocked] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  // Older versions could store "original" here. Anything that is not a simulation starts from the most common one.
  const mode: SimId = SIMULATIONS.some((s) => s.value === stored) ? (stored as SimId) : 'deuteranopia';
  const info = simInfo(mode);
  const strength = strengthOf(mode, levels);
  const optionsFor = (id: SimId, image: ImageData, src: Loaded): LowOptions => ({ strength: strengthOf(id, levels) / 100, scale: image.width / src.width, gaze });

  const read = (quiet: boolean) => {
    if (locked) return;
    setLocked(true);
    setWork({ label: 'Rendering the frame', value: 0 });
    client
      .call('vision.read', { id: null })
      .then(async (src) => {
        const image = await decodeImage(src.bytes);
        setHint(null);
        setOpen(null);
        setColours(null);
        setSource({ id: src.id, name: src.name, width: src.width, height: src.height, reduced: src.reduced, image, small: shrink(image, 672, 672), thumb: shrink(image, 212, 460) });
        // The colours come from the layers, not the picture, so each one can lead back to where it is used.
        client.call('vision.colours', { id: src.id }).then(setColours, () => setColours({ colours: [], more: 0 }));
      })
      .catch((err: Error) => {
        setHint(err.message);
        if (!quiet) toast(err.message, true);
      })
      .then(() => {
        setLocked(false);
        setWork(null);
      });
  };

  // Try the current selection when the panel opens. A wrong selection is explained in the empty state, not shouted.
  useEffect(() => read(true), []);

  // Still empty: read the frame as soon as one is selected, without a click.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current && !source && sel.count === 1) read(true);
    opened.current = true;
  }, [sel]);

  const after = useMemo(() => (source ? simulateNow(source.small, mode, optionsFor(mode, source.small, source)) : null), [source, mode, strength, gaze]);
  const thumbs = useMemo(() => {
    const out = new Map<SimId, ImageData>();
    if (source) for (const s of view === 'all' ? SIMULATIONS : view === 'compare' ? LOW_SIMS : []) out.set(s.value, simulateNow(source.thumb, s.value, optionsFor(s.value, source.thumb, source)));
    return out;
  }, [source, view, levels, gaze]);
  // Each colour tile previews the frame's own main colours as that kind of vision sees them.
  const palette = useMemo(() => (source ? keyColours(source.thumb.data, source.thumb.width, source.thumb.height, 6) : []), [source]);

  const pairs = useMemo(() => {
    const out = new Map<ColourSim, ConfusedPair[]>();
    if (colours) for (const s of COLOUR_SIMS) out.set(s.value, confusedPairs(colours.colours, (c) => simulateColor(c, s.value, strengthOf(s.value, levels) / 100)));
    return out;
  }, [colours, levels]);

  const wanted: SimId[] = view === 'all' ? SIMULATIONS.map((s) => s.value).filter((id) => picked.indexOf(id) !== -1) : [mode];

  const place = async () => {
    if (!source || locked || wanted.length === 0) return;
    setLocked(true);
    try {
      const scratch = document.createElement('canvas');
      scratch.width = source.image.width;
      scratch.height = source.image.height;
      const ctx = scratch.getContext('2d');
      if (!ctx) throw new Error('Canvas is not available');
      const items: Array<{ label: string; bytes: Uint8Array }> = [];
      for (let i = 0; i < wanted.length; i++) {
        const label = simLabel(wanted[i], strengthOf(wanted[i], levels));
        const out = await simulateSlowly(source.image, wanted[i], optionsFor(wanted[i], source.image, source), (part) => setWork({ label: `Preparing ${label.toLowerCase()}`, value: (i + part) / wanted.length }));
        ctx.putImageData(out, 0, 0);
        items.push({ label, bytes: await canvasToBytes(scratch, 'image/png') });
      }
      setWork({ label: 'Placing on the canvas', value: 1 });
      const res = await client.call('vision.place', { id: source.id, items });
      toast(`Placed ${pluralize(res.placed, 'copy', 'copies')} beside ${source.name}`);
    } catch (err) {
      toast((err as Error).message, true);
    }
    setWork(null);
    setLocked(false);
  };

  if (!source && !locked) {
    return (
      <>
        <Body>
          <Empty icon="eye" title="Select a frame" hint={sel.count > 0 && hint ? hint : 'Select one frame to see it with colour blindness and low vision. It is rendered on this machine and never uploaded.'}>
            <Button size="s" onClick={() => read(false)}>
              Read selection
            </Button>
          </Empty>
        </Body>
        <Footer meta={sel.count === 1 ? sel.names[0] : 'Select one frame'} />
      </>
    );
  }

  const shownSim: ColourSim = isColourSim(mode) ? mode : 'deuteranopia';
  const list = pairs.get(shownSim) || [];
  const views: ReadonlyArray<Option<View>> = [
    { value: 'compare', label: 'Compare' },
    { value: 'all', label: 'All 16' },
    { value: 'pairs', label: 'Merging colours' },
  ];
  const togglePick = (id: SimId) => setPicked(picked.indexOf(id) === -1 ? picked.concat(id) : picked.filter((p) => p !== id));

  const focus = (pair: ConfusedPair, key: string) => {
    setOpen(key);
    client.call('audit.focus', { ids: pairLayers(pair) }).then(
      (count) => count === 0 && toast('Those layers are no longer in the file. Read the frame again.', true),
      (err: Error) => toast(err.message, true),
    );
  };

  const grid = (title: string, sims: typeof SIMULATIONS) => {
    const on = sims.filter((s) => picked.indexOf(s.value) !== -1).length;
    const ids = sims.map((s) => s.value);
    return (
      <>
        <SectionHeader title={title}>
          <Button size="s" variant="quiet" onClick={() => setPicked(on === ids.length ? picked.filter((p) => ids.indexOf(p) === -1) : picked.concat(ids.filter((p) => picked.indexOf(p) === -1)))}>
            {on === ids.length ? 'Untick all' : 'Tick all'}
          </Button>
        </SectionHeader>
        <div class="audit-sims">
          {sims.map((s) => {
            const image = thumbs.get(s.value);
            const ticked = picked.indexOf(s.value) !== -1;
            return (
              <div key={s.value} class="audit-sim">
                <button
                  type="button"
                  class="audit-sim-picture"
                  title={`Compare ${s.name.toLowerCase()} with the original`}
                  onClick={() => {
                    setMode(s.value);
                    setView('compare');
                  }}
                >
                  {image && <Picture image={image} />}
                </button>
                <label class="k-check" title={s.name}>
                  <input type="checkbox" checked={ticked} onChange={() => togglePick(s.value)} />
                  <span class="k-box">
                    <Icon name="check" size={12} />
                  </span>
                  <span class="k-grow k-clip">{s.name}</span>
                </label>
              </div>
            );
          })}
        </div>
      </>
    );
  };

  return (
    <>
      <Body>
        <Segmented value={view} options={views} onChange={setView} />
        {work && <Progress value={work.label === 'Rendering the frame' ? undefined : work.value} />}
        {!source && <Stage height={210} />}

        {source && after && view === 'compare' && (
          <>
            <div class="audit-stage">
              <Compare before={source.small} after={after} label={info.name} onPick={info.gaze ? (x, y) => setGaze({ x, y }) : undefined} />
            </div>
            <div>
              {info.strength === null ? (
                <PropertyRow label="Strength" value="Complete" />
              ) : (
                <Slider label="Strength" value={strength} min={10} max={100} step={5} suffix="%" onInput={(v) => setLevels({ ...levels, [mode]: v })} />
              )}
              <span class="k-muted">
                {info.note}
                {mode === 'blur' ? ` Now a blur of ${num(blurSize(strength / 100), 1)} px at 100% zoom.` : ''}
              </span>
            </div>
            <TilePicker value={mode} columns={4} onChange={setMode} options={COLOUR_SIMS.map((s) => ({ value: s.value as SimId, label: s.short, preview: <Strip colors={palette.map((c) => rgbToHex(simulateColor(c, s.value, strengthOf(s.value, levels) / 100)))} /> }))} />
            <TilePicker
              value={mode}
              columns={4}
              onChange={setMode}
              options={LOW_SIMS.map((s) => {
                const image = thumbs.get(s.value);
                return { value: s.value as SimId, label: s.short, preview: image && <Picture image={image} class="audit-tilepic" /> };
              })}
            />
            <span class="k-muted">
              A guide to what gets lost, not one person's exact sight.
              {source.reduced ? ' This frame is rendered below full size so neither side passes 2048 px. Copies on the canvas keep its size.' : ''}
            </span>
          </>
        )}

        {source && view === 'all' && (
          <>
            {grid('Colour vision', COLOUR_SIMS)}
            {grid('Low vision', LOW_SIMS)}
          </>
        )}

        {source && view === 'pairs' && (
          <>
            <Readout value={thousands(list.length)} caption={`${list.length === 1 ? 'pair of colours looks' : 'pairs of colours look'} alike with ${simLabel(shownSim, strengthOf(shownSim, levels)).toLowerCase()}`} tone={colours && colours.colours.length > 0 && list.length === 0 ? 'success' : undefined} />
            <Chips value={shownSim} options={COLOUR_SIMS.map((s): ChipOption<ColourSim> => ({ value: s.value, label: s.short, count: (pairs.get(s.value) || []).length }))} onChange={setMode} />
            {!colours && <Progress />}
            {colours && colours.colours.length < 2 && <Empty icon="droplet" title="Too few colours" hint="This frame has fewer than two solid colours in its layers. Pictures and gradients cannot be traced back to a layer." />}
            {colours && colours.colours.length >= 2 && list.length === 0 && <Empty icon="circle-check" title="Every colour stays apart" hint={`${colours.colours.length} colours compared, two at a time.`} />}
            <div>
              {list.slice(0, 200).map((pair) => {
                const key = `${pair.a.hex}${pair.b.hex}`;
                return (
                  <Row
                    key={key}
                    lead={<PairTile pair={pair} />}
                    title={`${pair.a.names[0]} and ${pair.b.names[0]}`}
                    sub={`${pair.a.hex} and ${pair.b.hex} · ${num(pair.before, 0)} apart, seen as ${num(pair.after, 1)}`}
                    hint={`${pair.a.hex}: ${pair.a.names.join(', ')} (${pluralize(pair.a.layers, 'layer')})\n${pair.b.hex}: ${pair.b.names.join(', ')} (${pluralize(pair.b.layers, 'layer')})`}
                    selected={open === key}
                    trail={<Badge kind={pair.level === 'merge' ? 'fail' : 'warn'}>{pair.level === 'merge' ? 'Merge' : 'Close'}</Badge>}
                    onClick={() => focus(pair, key)}
                  />
                );
              })}
            </div>
            {colours && colours.colours.length >= 2 && (
              <span class="k-muted">
                Distances are CIEDE2000: under 5 reads as one colour, under 10 is easy to mix up. Click a pair to select its layers. Give one of the two a label, an icon or a different lightness.
                {colours.more > 0 ? ` ${pluralize(colours.more, 'rarely used colour')} left out.` : ''}
              </span>
            )}
          </>
        )}
      </Body>
      <Footer meta={work && source ? work.label : source ? source.name : sel.count === 1 ? sel.names[0] : 'Select one frame'}>
        <Button disabled={locked} onClick={() => read(false)}>
          Use selection
        </Button>
        <Button variant="primary" title={wanted.length === 0 ? 'Tick the simulations to place' : undefined} disabled={locked || !source || wanted.length === 0} onClick={place}>
          {wanted.length > 0 ? `Place ${pluralize(wanted.length, 'copy', 'copies')}` : 'Place'}
        </Button>
      </Footer>
    </>
  );
}
