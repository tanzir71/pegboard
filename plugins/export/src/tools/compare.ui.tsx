// Compare, UI side: the selected frame against a dropped screenshot, or two selected frames against each other.
import type { SelectionInfo } from '@ofp/shared';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Body, Button, Card, DropZone, Empty, Footer, IconButton, Notice, Progress, Readout, Row, Segmented, Slider, Stage, Thumb, readBytes, saveFile, useStored, useToast, type Option } from '@ofp/kit';
import { client } from '../client';
import { percentLabel, sizeNote, toleranceFromPercent } from '../lib/diff';
import { fileBase } from '../lib/paths';
import { MAX_SIDE, containRect } from '../lib/scale';
import type { LayerInfo, LayerList } from '../lib/types';
import { asBytes } from '../ui/bytes';
import { decode, encode, redraw } from '../ui/canvas';
import { diffPair, makePair, type DiffPicture, type Pair } from '../ui/compare';
import { useObjectUrl, useOnSelection } from '../ui/hooks';
import { useThumbs } from '../ui/thumbs';

type View = 'side' | 'overlay' | 'diff';

interface Options {
  view: View;
  /** How strongly the build shows over the design in the overlay, 0 to 100. */
  opacity: number;
  /** How far a pixel may be off before it counts, 0 to 50 percent. */
  tolerance: number;
}

const DEFAULTS: Options = { view: 'side', opacity: 50, tolerance: 5 };

const VIEWS: ReadonlyArray<Option<View>> = [
  { value: 'side', label: 'Side by side' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'diff', label: 'Difference' },
];

const sizeText = (size: { width: number; height: number }) => `${Math.round(size.width)} \u00d7 ${Math.round(size.height)}`;

interface Shot {
  name: string;
  canvas: HTMLCanvasElement;
}

interface Loaded {
  designId: string;
  designName: string;
  buildName: string;
  pair: Pair;
  note: string;
}

/** Room for the pictures, px. A taller page scrolls inside its stage. */
const STAGE = { width: 336, pad: 8, caption: 20, min: 140, max: 280 };
const NO_LAYERS: LayerInfo[] = [];

export function Compare() {
  const toast = useToast();
  const [options, setOptions] = useStored<Options>('compare.settings', DEFAULTS);
  const [round, setRound] = useState(0);
  // Placing the diff selects it on the canvas. That selection must not replace the frames being compared.
  const placed = useRef('');
  const { value: list, error } = useOnSelection<LayerList>(() => client.call('compare.read'), {
    round,
    skip: (selection: SelectionInfo) => placed.current !== '' && selection.count === 1 && selection.names[0] === placed.current,
  });
  const [shot, setShot] = useState<Shot | null>(null);
  const [swapped, setSwapped] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [diff, setDiff] = useState<DiffPicture | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const patch = (next: Partial<Options>) => setOptions({ ...options, ...next });
  const frames = list ? list.layers : NO_LAYERS;
  const thumbs = useThumbs(frames.slice(0, 2), round);
  let design: LayerInfo | null = null;
  let other: LayerInfo | null = null;
  if (shot || frames.length < 2) design = frames[0] || null;
  else {
    design = frames[swapped ? 1 : 0];
    other = frames[swapped ? 0 : 1];
  }
  const ready = !!design && (!!shot || !!other);
  const key = ready && design ? `${design.id}:${design.width}:${design.height}|${other ? `${other.id}:${other.width}:${other.height}` : ''}` : '';

  const addFile = async (file: File) => {
    try {
      setShot({ name: file.name || 'Pasted picture', canvas: await decode(await readBytes(file)) });
      setProblem('');
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  // A screenshot can also be pasted straight from the clipboard.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData ? Array.from(e.clipboardData.items) : [];
      const item = items.find((i) => i.kind === 'file' && i.type.indexOf('image/') === 0);
      const file = item ? item.getAsFile() : null;
      if (file) {
        e.preventDefault();
        addFile(file);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  // Export what is needed and bring both pictures to one width.
  useEffect(() => {
    if (!ready || !design) {
      setLoaded(null);
      setDiff(null);
      setBusy(false);
      return undefined;
    }
    const frame = design;
    const second = other;
    let alive = true;
    setBusy(true);
    setProblem('');
    (async () => {
      let designCanvas: HTMLCanvasElement;
      let buildCanvas: HTMLCanvasElement;
      let buildSize: { width: number; height: number };
      if (shot) {
        // Render the frame at the screenshot's width, so a 2x screenshot is met by a 2x render.
        const file = await client.call('compare.export', { id: frame.id, width: Math.min(shot.canvas.width, MAX_SIDE) });
        designCanvas = await decode(asBytes(file.bytes));
        buildCanvas = shot.canvas;
        buildSize = { width: shot.canvas.width, height: shot.canvas.height };
      } else if (second) {
        const both = await client.call('compare.pair', { design: frame.id, build: second.id });
        designCanvas = await decode(asBytes(both.design.bytes));
        buildCanvas = await decode(asBytes(both.build.bytes));
        buildSize = { width: second.width, height: second.height };
      } else {
        return;
      }
      if (!alive) return;
      const pair = await makePair(designCanvas, buildCanvas);
      if (!alive) return;
      setLoaded({ designId: frame.id, designName: frame.name, buildName: shot ? shot.name : second ? second.name : '', pair, note: sizeNote(frame, buildSize, pair.plan) });
    })()
      .catch((err: Error) => {
        if (!alive) return;
        setLoaded(null);
        setDiff(null);
        setProblem(err.message);
      })
      .then(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [key, shot, round]);

  // The diff follows the tolerance. A short wait keeps a dragged slider from starting a run per pixel of travel.
  useEffect(() => {
    if (!loaded) {
      setDiff(null);
      return undefined;
    }
    let alive = true;
    const timer = setTimeout(() => {
      diffPair(loaded.pair, toleranceFromPercent(options.tolerance), () => alive).then(
        (next) => alive && next && setDiff(next),
        (err: Error) => alive && setProblem(err.message),
      );
    }, 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [loaded, options.tolerance]);

  const aUrl = useObjectUrl(loaded ? loaded.pair.aPng : null, 'image/png');
  const bUrl = useObjectUrl(loaded ? loaded.pair.bPng : null, 'image/png');
  const diffUrl = useObjectUrl(diff ? diff.png : null, 'image/png');

  const download = () => {
    if (!diff || !loaded) return;
    const name = `${fileBase(loaded.designName, 'frame')}-diff.png`;
    saveFile(name, diff.png, 'image/png');
    toast(`Saved ${name}`);
  };

  const place = async () => {
    if (!diff || !loaded) return;
    try {
      let bytes = diff.png;
      // Figma takes pictures up to 4096 px a side. A longer diff is scaled down to fit.
      if (diff.width > MAX_SIDE || diff.height > MAX_SIDE) {
        const fit = containRect(diff.width, diff.height, MAX_SIDE, MAX_SIDE);
        bytes = await encode(redraw(await decode(diff.png), Math.floor(fit.width), Math.floor(fit.height)), 'png');
      }
      placed.current = `${loaded.designName} \u00b7 diff`;
      const result = await client.call('compare.place', { id: loaded.designId, bytes });
      toast(result.replaced ? 'Diff on the canvas replaced' : `Diff placed beside "${loaded.designName}"`);
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  if (list && frames.length === 0) {
    return (
      <Body>
        <Empty icon="git-compare" title="Select the frame to check" hint="Then drop a screenshot of the built page here, or select a second frame to compare the two." />
      </Body>
    );
  }

  const plan = loaded ? loaded.pair.plan : null;
  const ratio = plan && loaded ? loaded.pair.height / plan.width : 0.75;
  const inner = STAGE.width - STAGE.pad * 2;
  const wanted = options.view === 'side' ? ((inner - STAGE.pad) / 2) * ratio + STAGE.caption : inner * ratio;
  const stageHeight = Math.round(Math.min(STAGE.max, Math.max(STAGE.min, wanted + STAGE.pad * 2)));
  const again = <IconButton icon="refresh" label="Compare again after changing a frame" disabled={busy} onClick={() => setRound(round + 1)} />;

  return (
    <>
      <Body>
        {ready && (loaded || busy) && (
          <>
            <Readout
              value={diff ? percentLabel(diff.percent) : 'Comparing'}
              tone={diff && diff.mismatched === 0 ? 'success' : undefined}
              caption={diff ? (diff.mismatched === 0 ? 'No pixel differs at this tolerance' : 'of pixels differ') : 'the two pictures'}
            >
              {diff && loaded && plan && (
                <span class="k-data">
                  {plan.width} {'\u00d7'} {loaded.pair.height} px
                </span>
              )}
            </Readout>
            <Segmented value={options.view} options={VIEWS} onChange={(view) => patch({ view })} />
            <Stage height={stageHeight}>
              {loaded && (
                <div class="export-compare">
                  {options.view === 'side' && (
                    <div class="export-compare-pair">
                      <figure>
                        <figcaption class="k-muted">Design</figcaption>
                        <div class="export-compare-sheet">{aUrl && <img src={aUrl} alt="The design" />}</div>
                      </figure>
                      <figure>
                        <figcaption class="k-muted">Build</figcaption>
                        <div class="export-compare-sheet">{bUrl && <img src={bUrl} alt="The build" />}</div>
                      </figure>
                    </div>
                  )}
                  {options.view === 'overlay' && plan && (
                    <div class="export-compare-pair is-single">
                      <div class="export-compare-sheet" style={{ aspectRatio: `${plan.width} / ${loaded.pair.height}` }}>
                        {aUrl && <img src={aUrl} alt="The design" />}
                        {bUrl && <img src={bUrl} class="is-over" style={{ opacity: String(options.opacity / 100) }} alt="The build over it" />}
                      </div>
                    </div>
                  )}
                  {options.view === 'diff' && (
                    <div class="export-compare-pair is-single">
                      <div class="export-compare-sheet">{diffUrl && <img src={diffUrl} alt="Pixels that differ, marked in one flat colour" />}</div>
                    </div>
                  )}
                </div>
              )}
            </Stage>
            {busy && <Progress />}
          </>
        )}
        {ready && (loaded || busy) && (
          <div class="export-group">
            {options.view === 'overlay' && <Slider label="Build on top" value={options.opacity} min={0} max={100} suffix="%" onInput={(opacity) => patch({ opacity })} />}
            <Slider label="Tolerance" value={options.tolerance} min={0} max={50} suffix="%" onInput={(tolerance) => patch({ tolerance })} />
          </div>
        )}
        {error && <Notice kind="warn">{error}</Notice>}
        {problem && <Notice kind="warn">{problem}</Notice>}
        {loaded && loaded.note && <Notice kind="warn">{loaded.note}</Notice>}
        {design && (
          <Card>
            <Row compact lead={<Thumb src={thumbs[design.id]} icon="frame" size={32} bordered />} title={design.name} sub={`Design \u00b7 ${sizeText(design)}`} trail={ready && again} />
            {shot && (
              <Row
                compact
                lead={<Thumb src={bUrl} icon="image" size={32} bordered />}
                title={shot.name}
                sub={`Build \u00b7 ${sizeText(shot.canvas)}`}
                trail={<IconButton icon="x" label="Remove the screenshot" onClick={() => setShot(null)} />}
              />
            )}
            {!shot && other && (
              <Row
                compact
                lead={<Thumb src={thumbs[other.id]} icon="frame" size={32} bordered />}
                title={other.name}
                sub={`Build \u00b7 ${sizeText(other)}`}
                trail={<IconButton icon="arrow-left-right" label="Swap design and build" onClick={() => setSwapped(!swapped)} />}
              />
            )}
          </Card>
        )}
        {!shot && frames.length > 2 && <Notice>{frames.length} frames are selected. The first two are compared.</Notice>}
        {shot && frames.length > 1 && <Notice>{frames.length} frames are selected. The screenshot is compared with the first.</Notice>}
        {!shot && (
          <DropZone
            accept="image/png,image/jpeg,image/webp"
            title={other ? 'Or drop a screenshot of the build' : 'Drop a screenshot of the build'}
            hint={other ? undefined : 'PNG, JPG or WebP. You can also paste one, or select a second frame.'}
            onFiles={(files) => addFile(files[0])}
          />
        )}
      </Body>
      <Footer meta={diff ? `${diff.mismatched.toLocaleString('en-US')} pixels` : ready ? '' : 'No build yet'}>
        <Button disabled={!diff} onClick={place}>
          Place on canvas
        </Button>
        <Button variant="primary" disabled={!diff} onClick={download}>
          Download diff
        </Button>
      </Footer>
    </>
  );
}
