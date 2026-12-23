// Mesh gradients, UI side: the gradient with its draggable colour points is the panel. Under it, the points as
// swatches, presets with a small picture each, and softness. The full-size image is rendered on apply.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, Cell, Cells, Field, Footer, Icon, IconButton, NumberField, Progress, PropertyRow, Segmented, Slider, Stage, Swatch, saveFile, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour } from '../components/Colour';
import { PresetPicker, PresetTile, Thumb } from '../components/PresetPicker';
import { breathe, errorText, paint, pixelsAt, pngBytes } from '../components/canvas';
import { useShown } from '../components/sample';
import { DEFAULT_MESH, MAX_OUTPUT, MAX_POINTS, MIN_POINTS, cleanMesh, cleanSavedMeshes, colourAt, grainRows, outputSize, planMesh, randomMesh, renderMesh, renderMeshRows, saveMesh, softnessToPower, suggestPoint, type MeshPoint, type MeshSettings, type SavedMesh } from '../lib/mesh';
import { meshFromImage } from '../lib/mesh-image';
import { fitWithin, rowsPerSlice } from '../lib/raster';
import { MESH_PRESETS, meshPresetOf, samePoints, type MeshPreset } from '../presets/mesh';
import type { MeshTarget } from './mesh.main';

const SIZE_MODES: ReadonlyArray<Option<'match' | 'custom'>> = [
  { value: 'match', label: 'Match the layer' },
  { value: 'custom', label: 'Custom' },
];

/** Height of the editor, and the room kept around the gradient so points on its edge stay whole. */
const STAGE = 208;
const INSET = 10;
/** Long side of the preview: small while a point is dragged, larger once it is let go. */
const DRAG_SIDE = 72;
const REST_SIDE = 220;
/** Long side of the preview when it shows grain, which has to be drawn finer than the gradient. */
const GRAIN_SIDE = 640;

const count = (n: number) => n.toLocaleString('en-US');
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function Mesh() {
  const toast = useToast();
  const selection = useSelection();
  const [stored, setStored] = useStored<MeshSettings>('mesh.settings', DEFAULT_MESH);
  const settings = useMemo(() => cleanMesh(stored), [stored]);
  const [keptMeshes, setKeptMeshes] = useStored<SavedMesh[]>('mesh.saved', []);
  const saved = useMemo(() => cleanSavedMeshes(keptMeshes), [keptMeshes]);
  const [naming, setNaming] = useState<string | null>(null);
  const [target, setTarget] = useState<MeshTarget | null>(null);
  // Points while one is being dragged. Written to storage when the drag ends, not on every move.
  const [draft, setDraft] = useState<MeshPoint[] | null>(null);
  const [selected, setSelected] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragging = useRef(-1);
  const run = useRef(0);

  useEffect(() => {
    let alive = true;
    client.call('mesh.target').then(
      (found) => alive && setTarget(found),
      () => alive && setTarget(null),
    );
    return () => {
      alive = false;
    };
  }, [selection]);

  // The colours of the selected layer, as one more gradient to start from.
  const shown = useShown();
  const own = useMemo(() => (shown && shown.name ? meshFromImage(pixelsAt(shown.canvas, 60)) : null), [shown ? shown.canvas : null, shown ? shown.name : '']);

  const points = draft || settings.points;
  const active = Math.min(selected, points.length - 1);
  const matching = settings.sizeMode === 'match' && target !== null;
  const out = matching && target ? outputSize(target.width, target.height) : { width: settings.width, height: settings.height };
  const power = softnessToPower(settings.softness);

  useEffect(() => {
    const fit = fitWithin(out.width, out.height, draft ? DRAG_SIDE : REST_SIDE);
    const canvas = canvasRef.current;
    paint(canvas, renderMesh(points, fit.width, fit.height, power), fit.width, fit.height);
    if (!canvas || draft || settings.grain === 0) return;
    const large = fitWithin(out.width, out.height, GRAIN_SIDE);
    const small = document.createElement('canvas');
    small.width = large.width;
    small.height = large.height;
    const ctx = small.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, large.width, large.height);
    const { data } = ctx.getImageData(0, 0, large.width, large.height);
    grainRows(data, large.width, 0, large.height, settings.grain, settings.seed);
    paint(canvas, data, large.width, large.height);
  }, [points, power, out.width, out.height, draft !== null, settings.grain, settings.seed]);

  const change = (patch: Partial<MeshSettings>) => setStored({ ...settings, ...patch });
  const setPoints = (next: MeshPoint[]) => change({ points: next });

  const moveTo = (index: number, e: PointerEvent) => {
    const box = boxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.round(clamp01((e.clientX - rect.left) / rect.width) * 1000) / 1000;
    const y = Math.round(clamp01((e.clientY - rect.top) / rect.height) * 1000) / 1000;
    setDraft(points.map((p, i) => (i === index ? { ...p, x, y } : p)));
  };
  const startDrag = (index: number, e: PointerEvent) => {
    setSelected(index);
    dragging.current = index;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const endDrag = () => {
    if (dragging.current === -1) return;
    dragging.current = -1;
    if (draft) setPoints(draft);
    setDraft(null);
  };

  const addPoint = () => {
    if (points.length >= MAX_POINTS) return;
    setPoints(points.concat([suggestPoint(points)]));
    setSelected(points.length);
  };
  /** A point where the gradient was double-clicked, in the colour that is there already, so nothing jumps. */
  const dropPoint = (e: MouseEvent) => {
    const box = boxRef.current;
    if (!box || e.target !== canvasRef.current) return;
    if (points.length >= MAX_POINTS) {
      toast(`A gradient takes up to ${MAX_POINTS} points`, true);
      return;
    }
    const rect = box.getBoundingClientRect();
    const x = Math.round(clamp01((e.clientX - rect.left) / rect.width) * 1000) / 1000;
    const y = Math.round(clamp01((e.clientY - rect.top) / rect.height) * 1000) / 1000;
    setPoints(points.concat([{ x, y, color: colourAt(points, x, y, power, out.width / out.height) }]));
    setSelected(points.length);
  };
  const removePoint = (index = active) => {
    if (points.length <= MIN_POINTS) return;
    setPoints(points.filter((_p, i) => i !== index));
    setSelected(Math.max(0, index - 1));
  };
  /** Delete takes a point out; the arrows move it by 1%, or 5% with Shift. */
  const pointKey = (index: number, e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const move = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number] | undefined>)[e.key];
    if (move) setPoints(points.map((p, i) => (i === index ? { ...p, x: Math.round(clamp01(p.x + move[0]) * 1000) / 1000, y: Math.round(clamp01(p.y + move[1]) * 1000) / 1000 } : p)));
    else if (e.key === 'Delete' || e.key === 'Backspace') removePoint(index);
    else return;
    e.preventDefault();
  };
  const save = () => {
    const name = (naming || '').trim();
    if (!name) return;
    setKeptMeshes(saveMesh(saved, name, settings));
    setNaming(null);
    toast(`Saved ${name}`);
  };
  const randomise = () => {
    const seed = Math.floor(Math.random() * 100000);
    change({ seed, points: randomMesh(seed, points.length, MESH_PRESETS.map((p) => p.points.map((q) => q.color))) });
  };

  /** The gradient at full size as a PNG, rendered a few rows at a time. Null when a newer render took over. */
  const renderFull = async (): Promise<Uint8Array | null> => {
    const id = ++run.current;
    setProgress(0);
    const plan = planMesh(points, out.width, out.height, power);
    const data = new Uint8ClampedArray(out.width * out.height * 4);
    const slice = rowsPerSlice(out.width, 60000);
    for (let y = 0; y < out.height; y += slice) {
      const to = Math.min(out.height, y + slice);
      renderMeshRows(plan, data, y, to);
      // Grain is one px on a picture shown at half its size, and grows with larger ones.
      grainRows(data, out.width, y, to, settings.grain, settings.seed, Math.max(1, Math.round(Math.max(out.width, out.height) / 1600)));
      setProgress(Math.min(1, (y + slice) / out.height));
      await breathe();
      if (run.current !== id) return null;
    }
    return pngBytes(data, out.width, out.height);
  };

  const download = async () => {
    try {
      const bytes = await renderFull();
      if (bytes) saveFile(`mesh-gradient-${out.width}x${out.height}.png`, bytes, 'image/png');
    } catch (e) {
      toast(errorText(e), true);
    }
    setProgress(null);
  };

  const apply = async (mode: 'fill' | 'rect') => {
    try {
      const bytes = await renderFull();
      if (bytes) {
        // A new rectangle takes the selected layer's size when matching it, otherwise one unit per pixel.
        const size = matching && target ? { width: target.width, height: target.height } : out;
        const done = await client.call('mesh.apply', { bytes, mode, width: size.width, height: size.height });
        if (mode === 'rect') toast(`Added a ${count(Math.round(size.width))} × ${count(Math.round(size.height))} rectangle`);
        else toast(`Filled ${pluralize(done.applied, 'layer')}${done.skipped > 0 ? `, ${done.skipped} skipped because ${done.skipped === 1 ? 'it' : 'they'} cannot take a fill` : ''}`);
      }
    } catch (e) {
      toast(errorText(e), true);
    }
    setProgress(null);
  };

  const working = progress !== null;
  // The editor keeps the image's proportions, within reason: a very wide or tall image is shown less extreme.
  const ratio = Math.min(3, Math.max(1 / 3, out.width / out.height));
  const point = points[active];
  const presets = useMemo<MeshPreset[]>(() => saved.map((s): MeshPreset => ({ id: s.id, label: s.name, group: 'Yours', note: s.name, points: s.points, softness: s.softness })).concat(MESH_PRESETS), [saved]);
  const mine = saved.filter((s) => samePoints(s.points, points) && s.softness === settings.softness && s.grain === settings.grain)[0];

  return (
    <>
      <Body>
        <Stage height={STAGE}>
          <div ref={boxRef} class="image-mesh-box" title={points.length < MAX_POINTS ? 'Double-click to add a point' : undefined} onDblClick={dropPoint} style={{ width: `min(calc(100% - ${INSET * 2}px), ${Math.round((STAGE - INSET * 2) * ratio)}px)`, aspectRatio: String(ratio) }}>
            <canvas ref={canvasRef} />
            {points.map((p, i) => (
              <button
                key={i}
                type="button"
                class={i === active ? 'image-mesh-point is-selected' : 'image-mesh-point'}
                aria-label={`Colour point ${i + 1}`}
                style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, background: p.color }}
                onPointerDown={(e) => startDrag(i, e)}
                onPointerMove={(e) => dragging.current === i && moveTo(i, e)}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onFocus={() => setSelected(i)}
                onKeyDown={(e) => pointKey(i, e)}
              />
            ))}
          </div>
        </Stage>
        {working && <Progress value={progress || 0} />}

        <Cells columns={9}>
          {points.map((p, i) => (
            <Cell key={i} selected={i === active} title={`Point ${i + 1}, ${p.color}`} onClick={() => setSelected(i)}>
              <Swatch color={p.color} size={16} round />
            </Cell>
          ))}
          {points.length < MAX_POINTS && (
            <Cell title="Add a point" onClick={addPoint}>
              <Icon name="plus" size={14} />
            </Cell>
          )}
        </Cells>
        <div class="k-line">
          <div class="k-grow">
            <Colour label={`Point ${active + 1} of ${points.length}`} value={point.color} onInput={(color) => setPoints(points.map((p, i) => (i === active ? { ...p, color } : p)))} />
          </div>
          <IconButton icon="trash" label={points.length <= MIN_POINTS ? `A gradient needs ${MIN_POINTS} points` : `Remove point ${active + 1}`} disabled={points.length <= MIN_POINTS} onClick={() => removePoint()} />
          <IconButton icon="save" label="Save this gradient" active={naming !== null} onClick={() => setNaming(naming === null ? '' : null)} />
        </div>

        {naming !== null && (
          <div class="image-naming">
            <Field value={naming} placeholder="Name this gradient" onInput={setNaming} onEnter={save} />
            <Button size="s" disabled={!naming.trim()} onClick={save}>
              Save
            </Button>
          </div>
        )}

        <PresetPicker
          noun="gradients"
          presets={presets}
          value={mine ? mine.id : meshPresetOf(points)}
          onPick={(preset) => {
            const own = saved.filter((s) => s.id === preset.id)[0];
            change({ points: preset.points, softness: preset.softness, ...(own ? { grain: own.grain } : {}) });
            setSelected(0);
          }}
          removable={(preset) => preset.group === 'Yours'}
          onRemove={(preset) => setKeptMeshes(saved.filter((s) => s.id !== preset.id))}
          picture={(preset) => <Thumb watch={`${preset.id} ${preset.label}`} draw={(canvas) => paint(canvas, renderMesh(preset.points, 76, 56, softnessToPower(preset.softness)), 76, 56)} />}
        >
          {own && (
            <PresetTile
              label="Your image"
              title={`Colours taken from ${shown ? shown.name : 'the image'}`}
              selected={samePoints(own, points)}
              onClick={() => {
                change({ points: own, softness: 70 });
                setSelected(0);
              }}
            >
              <Thumb watch={JSON.stringify(own)} draw={(canvas) => paint(canvas, renderMesh(own, 76, 56, softnessToPower(70)), 76, 56)} />
            </PresetTile>
          )}
          <PresetTile label="Random" title={`Colours of one preset in a new arrangement (seed ${settings.seed})`} onClick={randomise}>
            <Icon name="dice" size={18} />
          </PresetTile>
        </PresetPicker>

        <div class="image-group">
          <Slider label="Softness" value={settings.softness} min={0} max={100} onInput={(softness) => change({ softness })} />
          <Slider label="Grain" value={settings.grain} min={0} max={100} suffix="%" onInput={(grain) => change({ grain })} />
          <Segmented label="Size" value={settings.sizeMode} options={SIZE_MODES} onChange={(sizeMode) => change({ sizeMode })} />
          {!matching && (
            <PropertyRow label="Pixels">
              <div class="k-grow">
                <NumberField value={settings.width} min={16} max={MAX_OUTPUT} step={1} suffix="W" onInput={(width) => change({ width })} />
              </div>
              <div class="k-grow">
                <NumberField value={settings.height} min={16} max={MAX_OUTPUT} step={1} suffix="H" onInput={(height) => change({ height })} />
              </div>
            </PropertyRow>
          )}
        </div>
        <span class="k-muted">
          {settings.sizeMode === 'match' ? (target ? `Made at twice the size of ${target.name}, up to ${count(MAX_OUTPUT)} px a side. ` : 'Nothing is selected, so the custom size is used. ') : ''}
          This makes an image. It does not use Figma's native mesh feature.
        </span>
      </Body>
      <Footer meta={`${count(out.width)} × ${count(out.height)} px`}>
        <IconButton icon="download" label="Download as PNG" disabled={working} onClick={download} />
        {selection.count > 0 ? (
          <>
            <Button variant="secondary" disabled={working} title="Add it as a new rectangle" onClick={() => apply('rect')}>
              Insert
            </Button>
            <Button variant="primary" disabled={working} onClick={() => apply('fill')}>
              {`Fill ${pluralize(selection.count, 'layer')}`}
            </Button>
          </>
        ) : (
          <Button variant="primary" disabled={working} onClick={() => apply('rect')}>
            Insert rectangle
          </Button>
        )}
      </Footer>
    </>
  );
}
