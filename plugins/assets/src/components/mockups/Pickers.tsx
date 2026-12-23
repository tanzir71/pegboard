// What a mockup is chosen from: the view, the device and the colour of its body. In the 3D panel every tile is a small render
// of the person's own frame, so a choice looks the way it will turn out.
import { useState } from 'preact/hooks';
import { Chips, ColorField, Icon, TilePicker } from '@ofp/kit';
import { DEVICES, DEVICE_GROUPS, FINISHES, deviceDef, shellHex, type DeviceGroup, type DeviceKind, type ShellChoice } from '../../lib/devices';
import { DEFAULT_SOLID, type Body, type SolidLook } from '../../lib/mockupPlan';
import { stanceOf } from '../../lib/render/models';
import { VIEWS, viewCamera, viewLabel, type ViewId } from '../../lib/render/scene';
import { DeviceTile, type DevicePreviewProps } from '../DevicePreview';
import { SolidThumb } from '../SolidStage';
import type { Picture } from '../gl/renderer';
import { sceneOf } from '../gl/studio';

/** Inside its group a device needs only the word that tells it apart. */
const SHORT: { [kind in DeviceKind]: string } = {
  phone: 'Slim',
  'phone-pill': 'Pill',
  'phone-notch': 'Notch',
  'phone-punch': 'Punch hole',
  'phone-home': 'Home key',
  'fold-open': 'Fold, open',
  'fold-closed': 'Fold, closed',
  tablet: 'Classic',
  'tablet-slim': 'Slim',
  'tablet-home': 'Home key',
  laptop: 'Laptop',
  'laptop-slim': 'Slim laptop',
  monitor: 'Monitor',
  'monitor-wide': 'Ultrawide',
  desktop: 'Desktop',
  watch: 'Square',
  'watch-round': 'Round',
  tv: 'TV',
  browser: 'Address bar',
  'browser-tabs': 'Tabs',
  'browser-minimal': 'Minimal',
  poster: 'Poster',
  'poster-frame': 'Framed',
  book: 'Book cover',
  card: 'Card',
  billboard: 'Billboard',
};

let count = 0;
const numbers = new WeakMap<Picture, number>();
/** A number for a picture, so a tile knows when it shows another one. */
function stampOf(pictures: ReadonlyArray<Picture>): string {
  return pictures
    .map((p) => {
      if (!numbers.has(p)) numbers.set(p, ++count);
      return numbers.get(p);
    })
    .join();
}

export interface SolidContent {
  body: Body;
  look: SolidLook;
  frame: { width: number; height: number };
  pictures: ReadonlyArray<Picture>;
}

const TILE = { width: 68, height: 52 };

const calm = (view: ViewId, device: DeviceKind): SolidLook => ({ ...DEFAULT_SOLID, view, camera: viewCamera(view, stanceOf(device)), shadow: 45 });

export function ViewPicker(props: SolidContent & { onChange: (view: ViewId) => void }) {
  const { body, frame, pictures } = props;
  const stance = stanceOf(body.device);
  const what = `${body.device}/${shellHex(body.shell, body.custom)}/${body.fit}/${frame.width}x${frame.height}/${stampOf(pictures)}`;
  const options = VIEWS.map((v) => ({
    value: v.id,
    label: viewLabel(v.id, stance),
    preview: <SolidThumb id={`${v.id}/${what}`} width={TILE.width} height={TILE.height} make={() => sceneOf(body, calm(v.id, body.device), frame, pictures)} />,
  }));
  return <TilePicker value={props.look.view} options={options} columns={4} onChange={props.onChange} />;
}

/** The devices of one group at a time. With `solid` the tiles are 3D renders, with `flat` they are drawn from the front. */
export function DevicePicker(props: { value: DeviceKind; solid?: SolidContent; flat?: { shell: string; frame: DevicePreviewProps['frame'] }; onChange: (kind: DeviceKind) => void }) {
  const own = deviceDef(props.value).group;
  const [open, setOpen] = useState<{ group: DeviceGroup; from: DeviceKind }>({ group: own, from: props.value });
  // A device chosen elsewhere (from storage, or by selecting a mockup) opens its own group.
  const group = open.from === props.value ? open.group : own;
  const solid = props.solid;
  const options = DEVICES.filter((d) => d.group === group).map((d) => {
    let preview = <DeviceTile kind={d.kind} shell={props.flat ? props.flat.shell : '#1F2328'} frame={props.flat ? props.flat.frame : null} />;
    if (solid) {
      const body = { ...solid.body, device: d.kind };
      const id = `${d.kind}/${shellHex(body.shell, body.custom)}/${body.fit}/${solid.frame.width}x${solid.frame.height}/${stampOf(solid.pictures)}`;
      preview = <SolidThumb id={id} width={TILE.width} height={TILE.height} make={() => sceneOf(body, calm('left', d.kind), solid.frame, solid.pictures)} />;
    }
    return { value: d.kind, label: SHORT[d.kind], preview };
  });
  return (
    <div class="k-stack">
      <Chips value={group} options={DEVICE_GROUPS.map((g) => ({ value: g.id, label: g.label }))} onChange={(g) => setOpen({ group: g, from: props.value })} />
      <TilePicker value={props.value} options={options} columns={4} onChange={(kind) => { setOpen({ group, from: kind }); props.onChange(kind); }} />
    </div>
  );
}

export function FinishPicker(props: { shell: ShellChoice; custom: string; onChange: (next: { shell?: ShellChoice; custom?: string }) => void }) {
  const swatch = (id: ShellChoice, label: string, hex: string) => (
    <button key={id} type="button" role="radio" aria-checked={props.shell === id} aria-label={label} title={label} class={props.shell === id ? 'is-selected' : ''} onClick={() => props.onChange({ shell: id })}>
      {id === 'custom' ? <Icon name="pipette" size={14} /> : <span style={{ background: hex }} />}
    </button>
  );
  return (
    <div class="k-stack">
      <div class="k-prop">
        <span class="k-label">Body</span>
        <div class="assets-finishes" role="radiogroup" aria-label="Body colour">
          {FINISHES.map((f) => swatch(f.id, f.label, f.hex))}
          {swatch('custom', 'Your own colour', shellHex('custom', props.custom))}
        </div>
      </div>
      {props.shell === 'custom' && <ColorField label="Own colour" value={props.custom} onInput={(custom) => props.onChange({ custom })} />}
    </div>
  );
}
