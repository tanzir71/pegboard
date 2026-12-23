// Isometric, UI side, in three tabs. Plane puts the selected layers on one plane, shown with the layer itself. Box joins
// three layers at their edges. Grid inserts lines to draw on.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  Body,
  Button,
  Footer,
  Notice,
  NumberField,
  PropertyRow,
  Segmented,
  Select,
  Slider,
  Stage,
  Tabs,
  TilePicker,
  Toggle,
  selectionLabel,
  useSelection,
  useStored,
  useToast,
  type Option,
  type TileOption,
} from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour, OptionalColour } from '../components/Colour';
import { CubeGlyph } from '../components/glyphs';
import { boxPreview, layerPreview, plainBox, slabPreview, type ShownLayer } from '../components/isoPreview';
import { pngUri } from '../components/logoFile';
import { DIMETRIC, ISOMETRIC, boxFaces, boxFrom, cover, gridPath, gridSvg, type Plane } from '../lib/iso';
import { fluidSvg } from '../lib/previews';
import type { IsoInspect, IsoParams } from './isometric.main';

type Tab = 'plane' | 'box' | 'grid';

interface BoxSettings {
  equal: boolean;
  shadow: boolean;
}

interface GridSettings {
  width: number;
  height: number;
  spacing: number;
  upright: boolean;
  /** The line colour is content drawn on the canvas, not plugin UI. */
  colour: string;
  weight: number;
  locked: boolean;
}

interface Shown extends ShownLayer {
  id: string;
  name: string;
}

const TABS: ReadonlyArray<Option<Tab>> = [
  { value: 'plane', label: 'Plane' },
  { value: 'box', label: 'Box' },
  { value: 'grid', label: 'Grid' },
];
const PLANES: ReadonlyArray<TileOption<Plane>> = [
  { value: 'top', label: 'Top', preview: <CubeGlyph plane="top" /> },
  { value: 'left', label: 'Left', preview: <CubeGlyph plane="left" /> },
  { value: 'right', label: 'Right', preview: <CubeGlyph plane="right" /> },
];
const ANGLES: ReadonlyArray<Option<string>> = [
  { value: String(ISOMETRIC), label: 'Isometric 30°' },
  { value: String(DIMETRIC), label: 'Pixel 2:1' },
];
const EDGES: ReadonlyArray<Option<'layers' | 'equal'>> = [
  { value: 'layers', label: 'From the layers' },
  { value: 'equal', label: 'All equal' },
];
const SLOTS = ['Top', 'Left', 'Right'];
const DEFAULTS: IsoParams = { plane: 'top', angle: ISOMETRIC, extrude: true, depth: 24, keepCopy: false, sides: null };
const GRID: GridSettings = { width: 1200, height: 800, spacing: 40, upright: true, colour: '#9AA7B5', weight: 1, locked: true };
const NOTHING: IsoInspect = { count: 0, projected: 0, autoLayout: 0, instance: 0 };
const STAGE = 200;
const WIDTH = 312;
/** The most layers offered for the faces of a box. */
const CHOICES = 6;

export function Isometric() {
  const toast = useToast();
  const selection = useSelection();
  const [tab, setTab] = useStored<Tab>('isometric.tab', 'plane');
  const [stored, setParams] = useStored<IsoParams>('isometric.params', DEFAULTS);
  const params = useMemo(() => ({ ...DEFAULTS, ...stored }), [stored]);
  const [box, setBox] = useStored<BoxSettings>('isometric.box', { equal: false, shadow: true });
  const [grid, setGrid] = useStored<GridSettings>('isometric.grid', GRID);
  const [lastSides, setLastSides] = useState('#3B4A5E');
  const [seen, setSeen] = useState<IsoInspect>(NOTHING);
  const [layers, setLayers] = useState<Shown[]>([]);
  /** Which layer goes on the top, left and right. '' follows the order of the selection. */
  const [slots, setSlots] = useState(['', '', '']);
  const [busy, setBusy] = useState(false);
  // A sheared layer has no flat picture any more, so the last one taken of it is kept.
  const pictures = useRef<Record<string, string>>({});
  const asked = useRef(0);
  const patch = (next: Partial<IsoParams>) => setParams({ ...params, ...next });
  const patchGrid = (next: Partial<GridSettings>) => setGrid({ ...grid, ...next });

  const fail = (err: Error) => {
    setBusy(false);
    toast(err.message, true);
  };
  const inspect = () => {
    const turn = ++asked.current;
    client.call('isometric.inspect').then(setSeen, fail);
    if (tab === 'grid') return;
    client.call('isometric.layers', { most: tab === 'box' ? CHOICES : 1 }).then((found) => {
      // The selection may have changed again while the pictures were made.
      if (turn !== asked.current) return;
      const kept: Record<string, string> = {};
      const next = found.map((l) => {
        const uri = l.bytes ? pngUri(l.bytes) : pictures.current[l.id] || '';
        kept[l.id] = uri;
        return { id: l.id, name: l.name, w: l.w, h: l.h, fill: l.fill, uri, lean: l.lean, round: l.round };
      });
      if (next.length > 0) pictures.current = kept;
      setLayers(next);
    }, fail);
  };
  useEffect(() => {
    inspect();
    return client.on('selection', inspect);
  }, [tab]);

  // One layer covers all three sides, two or three are dealt out in order.
  const faces = SLOTS.map((_, i) => layers.filter((l) => l.id === slots[i])[0] || layers[Math.min(i, layers.length - 1)]);
  const edges = layers.length > 0 ? boxFrom(faces[1], faces[2], box.equal) : null;
  const cropped = edges ? boxFaces(edges, params.angle).map((face, i) => cover(faces[i], face).cropped) : [];
  const worst = cropped.reduce((best, v, i) => (v > cropped[best] ? i : best), 0);

  const preview = useMemo(() => {
    const high = STAGE - 24;
    if (tab === 'grid') return gridSvg({ width: WIDTH, height: high, spacing: Math.max(4, grid.spacing / 2), angle: params.angle, upright: grid.upright }, grid.colour, grid.weight / 2);
    if (tab === 'box') return edges ? boxPreview(faces, edges, params.angle, box.shadow, WIDTH, high) : plainBox(params.angle, WIDTH, high);
    if (layers.length > 0 && layers[0].uri) return layerPreview(layers[0], params.plane, params.angle, params.extrude, params.depth, params.sides ?? null, WIDTH, high);
    return slabPreview(params.plane, params.angle, params.extrude, params.depth, WIDTH, high);
  }, [tab, params, grid, box, layers, slots]);
  const example = tab === 'box' ? layers.length === 0 : tab === 'plane' && !(layers.length > 0 && layers[0].uri);

  const blocked = seen.autoLayout + seen.instance;
  const free = seen.count - blocked;

  const apply = () => {
    setBusy(true);
    client.call('isometric.apply', params).then((res) => {
      setBusy(false);
      inspect();
      const skipped = res.autoLayout + res.instance + res.failed;
      if (res.applied === 0) {
        toast(res.reason || 'None of the selected layers can be transformed', true);
        return;
      }
      const parts = [`${pluralize(res.applied, 'layer')} on the ${params.plane} plane`];
      if (res.extruded > 0) parts.push(`${res.extruded} extruded`);
      if (skipped > 0) parts.push(`${skipped} skipped`);
      toast(parts.join(', '));
    }, fail);
  };
  const reset = () => {
    setBusy(true);
    client.call('isometric.reset').then((res) => {
      setBusy(false);
      inspect();
      if (res.restored === 0) toast('Nothing to reset: these layers were not projected by this tool');
      else toast(`${pluralize(res.restored, 'layer')} put back${res.untouched > 0 ? `, ${res.untouched} left alone` : ''}`);
    }, fail);
  };
  const build = () => {
    if (!edges) return;
    setBusy(true);
    client.call('isometric.box', { faces: faces.map((l) => l.id), box: edges, angle: params.angle, shadow: box.shadow }).then(() => {
      setBusy(false);
      toast('Box added from copies of the layers');
    }, fail);
  };
  const insertGrid = () => {
    setBusy(true);
    client
      .call('isometric.grid', { svg: gridSvg({ width: grid.width, height: grid.height, spacing: grid.spacing, angle: params.angle, upright: grid.upright }, grid.colour, grid.weight), locked: grid.locked })
      .then((res) => {
        setBusy(false);
        toast(res.locked ? 'Grid added and locked' : 'Grid added');
      }, fail);
  };

  const angle = <Segmented label="Angle" value={String(params.angle)} options={ANGLES} onChange={(raw) => patch({ angle: parseFloat(raw) })} />;
  return (
    <>
      <Tabs value={tab} tabs={TABS} onChange={setTab} />
      <Body>
        <div class="draw-stage">
          <Stage svg={fluidSvg(preview, STAGE - 24)} height={STAGE} tag={example ? 'Example' : undefined} />
        </div>
        {tab === 'plane' && (
          <>
            <TilePicker value={params.plane} options={PLANES} columns={3} onChange={(plane) => patch({ plane })} />
            <div class="draw-props">
              {angle}
              <Toggle label="Extrude with two side faces" checked={params.extrude} onChange={(extrude) => patch({ extrude })} />
              {params.extrude && <Slider label="Depth" value={params.depth} min={4} max={200} step={2} suffix=" px" onInput={(depth) => patch({ depth })} />}
              {params.extrude && (
                <OptionalColour
                  label="Side colour"
                  value={params.sides ?? null}
                  off="Darker shades of the layer"
                  onChange={(sides) => {
                    setLastSides(sides);
                    patch({ sides });
                  }}
                  onToggle={(on) => patch({ sides: on ? lastSides : null })}
                />
              )}
              <Toggle label="Keep a flat copy underneath" checked={params.keepCopy} onChange={(keepCopy) => patch({ keepCopy })} />
            </div>
            {seen.autoLayout > 0 && (
              <Notice kind="warn">
                {pluralize(seen.autoLayout, 'layer sits', 'layers sit')} in an auto layout frame, which fixes position and angle. Set it to absolute position or move it out, then
                apply again.
              </Notice>
            )}
            {seen.instance > 0 && <Notice kind="warn">{pluralize(seen.instance, 'layer is', 'layers are')} inside a component instance and cannot be sheared there. Select the whole instance instead.</Notice>}
            {seen.projected > 0 && <Notice>{pluralize(seen.projected, 'layer is', 'layers are')} already projected. Applying again starts from the flat original; Reset puts it back.</Notice>}
            <span class="k-muted">
              {params.extrude && seen.loose
                ? 'Sides follow the box around a layer, so text, groups and free shapes keep a gap to them.'
                : 'Layers are sheared, not flattened, so text and shapes stay editable.'}
            </span>
          </>
        )}
        {tab === 'box' && (
          <>
            <div class="draw-props">
              {layers.length > 0 &&
                SLOTS.map((name, i) => (
                  <Select
                    key={name}
                    label={name}
                    value={faces[i].id}
                    options={layers.map((l) => ({ value: l.id, label: l.name }))}
                    onChange={(id) => setSlots(faces.map((l, k) => (k === i ? id : l.id)))}
                  />
                ))}
              {angle}
              <Segmented label="Edges" value={box.equal ? 'equal' : 'layers'} options={EDGES} onChange={(value) => setBox({ ...box, equal: value === 'equal' })} />
              <Toggle label="Shade the two sides" checked={box.shadow} onChange={(shadow) => setBox({ ...box, shadow })} />
            </div>
            {edges && cropped[worst] >= 0.02 && (
              <Notice>
                {faces[worst].name} has other proportions than the {SLOTS[worst].toLowerCase()} face, so {Math.round(cropped[worst] * 100)}% of it is cropped.
              </Notice>
            )}
            <span class="k-muted">{layers.length === 0 ? 'Select one to three layers. One layer covers all sides.' : 'The box is made of copies. Your layers stay where they are.'}</span>
          </>
        )}
        {tab === 'grid' && (
          <div class="draw-props">
            {angle}
            <Slider label="Cell edge" value={grid.spacing} min={8} max={200} step={2} suffix=" px" onInput={(spacing) => patchGrid({ spacing })} />
            <Slider label="Line weight" value={grid.weight} min={0.5} max={4} step={0.5} suffix=" px" onInput={(weight) => patchGrid({ weight })} />
            <Colour label="Colour" value={grid.colour} onChange={(colour) => patchGrid({ colour })} />
            <PropertyRow label="Size">
              <NumberField value={grid.width} min={16} max={8000} suffix="W" onInput={(width) => patchGrid({ width })} />
              <NumberField value={grid.height} min={16} max={8000} suffix="H" onInput={(height) => patchGrid({ height })} />
            </PropertyRow>
            <Toggle label="Upright lines" checked={grid.upright} onChange={(upright) => patchGrid({ upright })} />
            <Toggle label="Lock it, so it stays put while you draw" checked={grid.locked} onChange={(locked) => patchGrid({ locked })} />
          </div>
        )}
      </Body>
      {tab === 'plane' && (
        <Footer meta={seen.count === 0 ? 'Select layers to project' : selectionLabel(selection)}>
          <Button disabled={busy || seen.projected === 0} onClick={reset}>
            Reset
          </Button>
          <Button variant="primary" disabled={busy || free <= 0} onClick={apply}>
            {free > 0 ? `Apply to ${pluralize(free, 'layer')}` : 'Apply'}
          </Button>
        </Footer>
      )}
      {tab === 'box' && (
        <Footer meta={edges ? `${Math.round(edges.w)} × ${Math.round(edges.d)} × ${Math.round(edges.h)}` : 'No layers selected'}>
          <Button variant="primary" disabled={busy || !edges} onClick={build}>
            Build box
          </Button>
        </Footer>
      )}
      {tab === 'grid' && (
        <Footer meta={pluralize(gridPath({ ...grid, angle: params.angle }).lines, 'line')}>
          <Button variant="primary" disabled={busy} onClick={insertGrid}>
            Insert grid
          </Button>
        </Footer>
      )}
    </>
  );
}
