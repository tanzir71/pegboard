// Placeholders, UI side: choose photos from picsum.photos for the selected layers, or draw wireframe boxes with no network.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  Badge,
  Body,
  Button,
  Cell,
  Chips,
  ColorField,
  Empty,
  Field,
  Footer,
  Icon,
  IconButton,
  Notice,
  Progress,
  Row,
  SectionHeader,
  Segmented,
  Slider,
  Stage,
  Toggle,
  useStored,
  useToast,
  type ChipOption,
  type Option,
} from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { errorText, useDebounced, useTargets } from '../components/hooks';
import { usePhotoThumbs } from '../components/usePhotoThumbs';
import { WireBox } from '../components/WireBox';
import { hexOr } from '../lib/hex';
import { DEFAULT_TINT, MAX_BLUR, layerSeed, photoSize, randomSeed, wireframeSpec } from '../lib/placeholders';
import { isAborted } from '../net/http';
import { loadPhoto } from '../net/photos';
import type { Target, Targets } from '../sandbox/targets';

type Mode = 'photos' | 'wireframe';

const MODES: ReadonlyArray<Option<Mode>> = [
  { value: 'photos', label: 'Photos' },
  { value: 'wireframe', label: 'Wireframe' },
];
/** Photo requests in flight at once. */
const LANES = 3;

const skippedNote = (targets: Targets) =>
  targets.skipped > 0 ? `${pluralize(targets.skipped, 'selected layer')} cannot take a fill (text, groups or lines) and will be left alone.` : '';

export function Placeholders() {
  const [mode, setMode, ready] = useStored<Mode>('placeholders.tab', 'photos');
  const targets = useTargets('placeholders.targets');
  const top = <Segmented value={mode} options={MODES} onChange={setMode} />;
  return mode === 'photos' ? <Photos targets={targets} ready={ready} top={top} onWireframe={() => setMode('wireframe')} /> : <Wireframe targets={targets} top={top} />;
}

interface PhotoPrefs {
  seed: string;
  grayscale: boolean;
  blur: number;
}

type Look = 'colour' | 'grey' | 'soft';

const LOOKS: ReadonlyArray<ChipOption<Look>> = [
  { value: 'colour', label: 'Colour' },
  { value: 'grey', label: 'Greyscale' },
  { value: 'soft', label: 'Soft blur' },
];
const LOOK_PREFS: Record<Look, Pick<PhotoPrefs, 'grayscale' | 'blur'>> = {
  colour: { grayscale: false, blur: 0 },
  grey: { grayscale: true, blur: 0 },
  soft: { grayscale: false, blur: 4 },
};
const lookOf = (prefs: PhotoPrefs): Look => (prefs.grayscale ? 'grey' : prefs.blur > 0 ? 'soft' : 'colour');

/** Photos on offer: at least four rows of three, and one per layer while that stays a short list. */
const MIN_CHOICES = 12;
const MAX_CHOICES = 24;

/** A layer and the number of the photo it gets. A retry fetches the same photo. */
interface Job {
  layer: Target;
  index: number;
}

interface PhotoReport {
  filled: number;
  /** Fetches that failed and can be tried again. */
  failed: Job[];
  /** Layers Figma would not fill. */
  refused: number;
  reason: string;
  stopped: boolean;
}

function Photos(props: { targets: Targets; ready: boolean; top: ComponentChildren; onWireframe: () => void }) {
  const toast = useToast();
  const layers = props.targets.layers;
  const [prefs, setPrefs, loaded] = useStored<PhotoPrefs>('placeholders.photos', { seed: 'pegboard', grayscale: false, blur: 0 });
  const [picked, setPicked] = useState<number[]>([]);
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const [report, setReport] = useState<PhotoReport | null>(null);
  const abort = useRef<AbortController | null>(null);
  const patch = (next: Partial<PhotoPrefs>) => setPrefs({ ...prefs, ...next });

  // Leaving the panel stops a run in flight.
  useEffect(() => () => abort.current?.abort(), []);

  const count = Math.min(MAX_CHOICES, Math.max(MIN_CHOICES, Math.ceil(layers.length / 3) * 3));
  // Previews wait for typing or dragging to pause. Fills always use the values on screen.
  const seed = useDebounced(prefs.seed, 400);
  const blur = useDebounced(prefs.blur, 400);
  const seeds = Array.from({ length: count }, (_x, i) => layerSeed(seed, i));
  const thumbs = usePhotoThumbs(seeds, { grayscale: prefs.grayscale, blur }, props.ready && loaded && seed === prefs.seed && blur === prefs.blur);

  // Picks belong to one seed: another seed is another set of photos.
  useEffect(() => setPicked([]), [prefs.seed]);
  const toggle = (i: number) => setPicked(picked.indexOf(i) !== -1 ? picked.filter((p) => p !== i) : picked.concat(i));

  // With nothing picked, the first layer gets photo 1, the second photo 2 and so on. Picked photos are dealt out in turn.
  const jobs: Job[] = layers.map((layer, i) => ({ layer, index: picked.length > 0 ? picked[i % picked.length] : i }));
  const layersFor = (index: number) => jobs.filter((job) => job.index === index);
  const used = picked.length > 0 ? picked.length : Math.min(layers.length, count);

  const start = async (todo: Job[]) => {
    if (run || todo.length === 0) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setReport(null);
    setRun({ done: 0, total: todo.length });
    const result: PhotoReport = { filled: 0, failed: [], refused: 0, reason: '', stopped: false };
    let cursor = 0;
    let done = 0;
    const lane = async () => {
      while (cursor < todo.length && !ctrl.signal.aborted) {
        const job = todo[cursor++];
        try {
          const size = photoSize(job.layer.width, job.layer.height);
          const bytes = await loadPhoto({ seed: layerSeed(prefs.seed, job.index), width: size.width, height: size.height, grayscale: prefs.grayscale, blur: prefs.blur }, ctrl.signal);
          const res = await client.call('placeholders.fill', { id: job.layer.id, bytes });
          if (res.ok) result.filled++;
          else {
            result.refused++;
            result.reason = result.reason || res.reason;
          }
        } catch (err) {
          if (isAborted(err)) return;
          result.failed.push(job);
          result.reason = result.reason || errorText(err);
        }
        done++;
        setRun({ done, total: todo.length });
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(LANES, todo.length) }, lane));
      if (result.filled > 0) await client.call('placeholders.commit');
      result.stopped = ctrl.signal.aborted;
      setReport(result);
      if (result.filled > 0) toast(`Filled ${pluralize(result.filled, 'layer')}`);
      else if (!result.stopped) toast(result.reason || 'No layer was filled.', true);
    } catch (err) {
      toast(errorText(err), true);
    } finally {
      abort.current = null;
      setRun(null);
    }
  };

  const note = skippedNote(props.targets);
  const offline = thumbs.failed === count;
  return (
    <>
      <Body>
        {props.top}
        <div class="k-line k-between">
          <Chips value={lookOf(prefs)} options={LOOKS} onChange={(look) => patch(LOOK_PREFS[look])} />
          <IconButton icon="dice" label="Show other photos" disabled={!!run} onClick={() => patch({ seed: randomSeed(Math.random) })} />
        </div>
        {run ? <Progress value={run.total > 0 ? run.done / run.total : 0} /> : thumbs.loading && <Progress />}

        {report && report.stopped && <Notice>Filled {pluralize(report.filled, 'layer')}, then stopped.</Notice>}
        {report && report.failed.length > 0 && (
          <div class="k-stack">
            <Notice kind="warn">
              {pluralize(report.failed.length, 'photo')} did not load. {report.reason}
            </Notice>
            <Button block icon="refresh" disabled={!!run} onClick={() => start(report.failed)}>
              Try {pluralize(report.failed.length, 'photo')} again
            </Button>
          </div>
        )}
        {report && report.refused > 0 && (
          <Notice kind="warn">
            {pluralize(report.refused, 'layer')} left as {report.refused === 1 ? 'it was' : 'they were'}. {report.reason}
          </Notice>
        )}

        {offline ? (
          <Empty icon="offline" title="Photos need a connection" hint={`${thumbs.reason} Wireframe boxes work without one.`}>
            <div class="k-line assets-actions">
              <Button size="s" icon="refresh" onClick={thumbs.retry}>
                Try again
              </Button>
              <Button size="s" icon="frame" onClick={props.onWireframe}>
                Use wireframe boxes
              </Button>
            </div>
          </Empty>
        ) : (
          <div class="k-stack">
            <div class="assets-photos">
              {thumbs.photos.map((photo, i) => {
                const mine = layersFor(i);
                const on = picked.indexOf(i) !== -1;
                const goes = mine.length === 0 ? '' : mine.length === 1 ? `, goes to ${mine[0].layer.name}` : `, goes to ${mine.length} layers`;
                return (
                  <Cell key={i} selected={on} title={`Photo ${i + 1}${goes}`} onClick={() => toggle(i)}>
                    {photo.src ? <img class="assets-photo" src={photo.src} alt="" /> : <Icon name={photo.failed ? 'offline' : 'image'} size={18} class="assets-wait" />}
                    {on && (
                      <span class="assets-pick">
                        <Icon name="check" size={12} />
                      </span>
                    )}
                  </Cell>
                );
              })}
            </div>
            {thumbs.failed > 0 && (
              <div class="k-line k-between">
                <span class="k-muted">{pluralize(thumbs.failed, 'photo')} did not load.</span>
                <Button size="s" icon="refresh" onClick={thumbs.retry}>
                  Try again
                </Button>
              </div>
            )}
            <span class="k-muted">
              {layers.length === 0
                ? 'Pick the photos you want, then select the layers to fill.'
                : picked.length > 0
                  ? `${pluralize(used, 'picked photo')} for ${pluralize(layers.length, 'layer')}, in reading order.`
                  : `The first ${layers.length === 1 ? 'photo goes' : `${layers.length} photos go`} to your ${layers.length === 1 ? 'layer' : 'layers in reading order'}. Click photos to choose others.`}
            </span>
          </div>
        )}

        <div class="k-stack">
          <Slider label="Blur" value={prefs.blur} min={0} max={MAX_BLUR} step={1} onInput={(next) => patch({ blur: next })} />
          <Field label="Seed" mono value={prefs.seed} placeholder="pegboard" onInput={(next) => patch({ seed: next })} />
        </div>
        {note && <span class="k-muted">{note}</span>}
        <span class="k-muted">
          Photos by Unsplash contributors, from picsum.photos. The same seed always gives the same photos. Only the seed and the size are sent.
        </span>
      </Body>
      <Footer meta={layers.length > 0 ? `${pluralize(layers.length, 'layer')} selected` : 'Select the layers to fill'}>
        {run && <Button onClick={() => abort.current?.abort()}>Stop</Button>}
        <Button variant="primary" disabled={!!run || layers.length === 0} onClick={() => start(jobs)}>
          Fill {layers.length > 0 ? pluralize(layers.length, 'layer') : 'layers'}
        </Button>
      </Footer>
    </>
  );
}

interface WirePrefs {
  tint: string;
  cross: boolean;
  label: boolean;
}

/** Shown in the preview when nothing is selected. */
const SAMPLE_BOX = { width: 320, height: 200 };

function Wireframe(props: { targets: Targets; top: ComponentChildren }) {
  const toast = useToast();
  const layers = props.targets.layers;
  const [prefs, setPrefs] = useStored<WirePrefs>('placeholders.wireframe', { tint: DEFAULT_TINT, cross: true, label: true });
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState('');
  const [shown, setShown] = useState(0);
  const patch = (next: Partial<WirePrefs>) => setPrefs({ ...prefs, ...next });
  const look = { tint: hexOr(prefs.tint, DEFAULT_TINT), cross: prefs.cross, label: prefs.label };

  const draw = async () => {
    if (busy) return;
    setBusy(true);
    setReport('');
    try {
      const res = await client.call('placeholders.wireframe', look);
      const parts: string[] = [];
      if (res.tintOnly > 0) parts.push(`${pluralize(res.tintOnly, 'layer')} inside an instance got the tint only: nothing can be added there.`);
      if (res.skipped > 0) parts.push(`${pluralize(res.skipped, 'layer')} skipped: they cannot take a fill.`);
      setReport(parts.join(' '));
      toast(`Drew ${pluralize(res.drawn + res.tintOnly, 'box', 'boxes')}`);
    } catch (err) {
      toast(errorText(err), true);
    } finally {
      setBusy(false);
    }
  };

  const note = skippedNote(props.targets);
  const index = Math.min(shown, Math.max(0, layers.length - 1));
  const box = layers[index] || SAMPLE_BOX;
  return (
    <>
      <Body>
        {props.top}
        <Stage height={168}>
          <div class="assets-fit">
            <WireBox width={box.width} height={box.height} {...look} />
          </div>
        </Stage>
        <div class="k-stack">
          <ColorField label="Tint" value={prefs.tint} onInput={(tint) => patch({ tint })} />
          <Toggle label="Diagonal cross" checked={prefs.cross} onChange={(cross) => patch({ cross })} />
          <Toggle label="Size label" checked={prefs.label} onChange={(label) => patch({ label })} />
        </div>
        {report && <Notice kind="warn">{report}</Notice>}
        {layers.length > 0 ? (
          <div>
            <SectionHeader title="Boxes" meta={layers.length} />
            {layers.map((layer, i) => {
              const spec = wireframeSpec(layer.width, layer.height);
              return (
                <Row
                  key={layer.id}
                  compact
                  selected={i === index && layers.length > 1}
                  lead={
                    <span class="assets-wire">
                      <WireBox width={layer.width} height={layer.height} tint={look.tint} cross={look.cross} label={false} />
                    </span>
                  }
                  title={layer.name}
                  trail={prefs.label && !spec.showLabel ? <Badge>Too small for a label</Badge> : <span class="k-data">{spec.label}</span>}
                  onClick={() => setShown(i)}
                />
              );
            })}
          </div>
        ) : (
          <Empty icon="frame" title="Select the shapes to turn into boxes" hint="Each one keeps its size and gets the tint, the cross and the label as real layers." />
        )}
        {note && <span class="k-muted">{note}</span>}
        <span class="k-muted">Works without a network. Run it again after resizing to redraw.</span>
      </Body>
      <Footer meta={layers.length > 0 ? `${pluralize(layers.length, 'layer')} selected` : 'No shapes selected'}>
        <Button variant="primary" disabled={busy || layers.length === 0} onClick={draw}>
          Draw {layers.length > 0 ? pluralize(layers.length, 'box', 'boxes') : 'boxes'}
        </Button>
      </Footer>
    </>
  );
}
