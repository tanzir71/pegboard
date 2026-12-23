// Isometric, UI side: an example layer on the chosen plane, the plane as three cube tiles, then angle, depth and copy.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Footer, Notice, Segmented, Slider, Stage, TilePicker, Toggle, selectionLabel, useSelection, useStored, useToast, type Option, type TileOption } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { CubeGlyph } from '../components/glyphs';
import { slabPreview } from '../components/isoPreview';
import { DIMETRIC, ISOMETRIC, type Plane } from '../lib/iso';
import { fluidSvg } from '../lib/previews';
import type { IsoInspect, IsoParams } from './isometric.main';

const PLANES: ReadonlyArray<TileOption<Plane>> = [
  { value: 'top', label: 'Top', preview: <CubeGlyph plane="top" /> },
  { value: 'left', label: 'Left', preview: <CubeGlyph plane="left" /> },
  { value: 'right', label: 'Right', preview: <CubeGlyph plane="right" /> },
];
const ANGLES: ReadonlyArray<Option<string>> = [
  { value: String(ISOMETRIC), label: 'Isometric 30°' },
  { value: String(DIMETRIC), label: 'Pixel 2:1' },
];
const DEFAULTS: IsoParams = { plane: 'top', angle: ISOMETRIC, extrude: true, depth: 24, keepCopy: false };
const NOTHING: IsoInspect = { count: 0, projected: 0, autoLayout: 0, instance: 0 };
const STAGE = 168;

export function Isometric() {
  const toast = useToast();
  const selection = useSelection();
  const [params, setParams] = useStored<IsoParams>('isometric.params', DEFAULTS);
  const [seen, setSeen] = useState<IsoInspect>(NOTHING);
  const [busy, setBusy] = useState(false);
  const patch = (next: Partial<IsoParams>) => setParams({ ...params, ...next });

  const inspect = () => {
    client.call('isometric.inspect').then(setSeen, (err: Error) => toast(err.message, true));
  };
  useEffect(() => {
    inspect();
    return client.on('selection', inspect);
  }, []);

  const preview = useMemo(() => fluidSvg(slabPreview(params.plane, params.angle, params.extrude, params.depth, 312, STAGE - 24), STAGE - 24), [params.plane, params.angle, params.extrude, params.depth]);
  const blocked = seen.autoLayout + seen.instance;
  const free = seen.count - blocked;

  const fail = (err: Error) => {
    setBusy(false);
    toast(err.message, true);
  };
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

  return (
    <>
      <Body>
        <div class="draw-stage">
          <Stage svg={preview} height={STAGE} tag="Example" />
        </div>
        <TilePicker value={params.plane} options={PLANES} columns={3} onChange={(plane) => patch({ plane })} />
        <div class="draw-props">
          <Segmented label="Angle" value={String(params.angle)} options={ANGLES} onChange={(raw) => patch({ angle: parseFloat(raw) })} />
          <Toggle label="Extrude with two side faces" checked={params.extrude} onChange={(extrude) => patch({ extrude })} />
          {params.extrude && <Slider label="Depth" value={params.depth} min={4} max={200} step={2} suffix=" px" onInput={(depth) => patch({ depth })} />}
          <Toggle label="Keep a flat copy underneath" checked={params.keepCopy} onChange={(keepCopy) => patch({ keepCopy })} />
        </div>
        {seen.autoLayout > 0 && (
          <Notice kind="warn">
            {pluralize(seen.autoLayout, 'layer sits', 'layers sit')} in an auto layout frame, which fixes position and angle. Set it to absolute position or move it out, then apply
            again.
          </Notice>
        )}
        {seen.instance > 0 && <Notice kind="warn">{pluralize(seen.instance, 'layer is', 'layers are')} inside a component instance and cannot be sheared there. Select the whole instance instead.</Notice>}
        {seen.projected > 0 && <Notice>{pluralize(seen.projected, 'layer is', 'layers are')} already projected. Applying again starts from the flat original; Reset puts it back.</Notice>}
        <span class="k-muted">Layers are sheared, not flattened, so text and shapes stay editable. Side faces are rectangles in darker shades of the layer's first solid fill.</span>
      </Body>
      <Footer meta={seen.count === 0 ? 'Select layers to project' : selectionLabel(selection)}>
        <Button disabled={busy || seen.projected === 0} onClick={reset}>
          Reset
        </Button>
        <Button variant="primary" disabled={busy || free <= 0} onClick={apply}>
          {free > 0 ? `Apply to ${pluralize(free, 'layer')}` : 'Apply'}
        </Button>
      </Footer>
    </>
  );
}
