// The 3D mockup: a device with the person's frame on it, turned in the preview and placed as a picture.
import { useMemo, useState } from 'preact/hooks';
import { Body, Button, ColorField, Footer, Notice, Progress, SectionHeader, Segmented, Select, Slider, Toggle, saveFile, useToast, type Option } from '@ofp/kit';
import { num } from '@ofp/shared';
import { client } from '../../client';
import { deviceDef, mockupName, type FitMode } from '../../lib/devices';
import { hexOr } from '../../lib/hex';
import { DEFAULT_SOLID, PICTURE_SHAPES, PICTURE_SIZES, cameraFor, pictureSize, type Body as DeviceBody, type PictureShape, type SolidLook } from '../../lib/mockupPlan';
import { stanceOf } from '../../lib/render/models';
import { viewCamera, viewInfo, type LightSide } from '../../lib/render/scene';
import type { FrameInfo, PlacedInfo } from '../../tools/mockups.main';
import { errorText } from '../hooks';
import { useFramePictures } from '../pictures';
import { SolidStage } from '../SolidStage';
import { sceneOf, studio, toPng } from '../gl/studio';
import { GONE, makeSolid } from './make';
import { DevicePicker, FinishPicker, ViewPicker } from './Pickers';

const FITS: ReadonlyArray<Option<FitMode>> = [
  { value: 'frame', label: 'Frame shape' },
  { value: 'device', label: 'Device shape' },
];
const LIGHTS: ReadonlyArray<Option<LightSide>> = [
  { value: 'left', label: 'Left' },
  { value: 'top', label: 'Above' },
  { value: 'right', label: 'Right' },
];
const SHAPES: ReadonlyArray<Option<PictureShape>> = PICTURE_SHAPES.map((s) => ({ value: s.id, label: s.label }));

export interface SolidPanelProps {
  body: DeviceBody;
  look: SolidLook;
  onBody: (next: Partial<DeviceBody>) => void;
  onLook: (next: Partial<SolidLook>) => void;
  frames: ReadonlyArray<FrameInfo>;
  /** What to select, when there is no frame. */
  reason: string;
  /** The placed mockup these settings belong to, or null for a new one. */
  editing: PlacedInfo | null;
  /** The frame is exported again when this changes. */
  stamp: unknown;
  onDone: () => void;
}

export function SolidPanel(props: SolidPanelProps) {
  const toast = useToast();
  const { body, look, frames, editing } = props;
  const [progress, setProgress] = useState<number | null>(null);
  const def = deviceDef(body.device);
  const frame = frames[0] || def.sample;
  const shown = viewInfo(look.view).devices;
  const wanted = useMemo(() => frames.slice(0, 3), [frames]);
  const pictures = useFramePictures(wanted, props.stamp);
  const clean = { ...look, backdropColor: hexOr(look.backdropColor, DEFAULT_SOLID.backdropColor) };
  const background = look.backdrop ? clean.backdropColor : null;
  const size = pictureSize(look.shape, look.size);
  const stance = stanceOf(body.device);
  const engine = studio();

  const spec = useMemo(() => sceneOf(body, look, frame, pictures), [body.device, body.shell, body.custom, body.fit, look, frame.width, frame.height, pictures]);
  const content = { body, look, frame, pictures };

  const work = async (job: (canvas: HTMLCanvasElement) => Promise<void>) => {
    if (progress !== null) return;
    setProgress(0.02);
    try {
      await job(await makeSolid(body, clean, wanted.slice(0, shown), setProgress));
    } catch (err) {
      toast(errorText(err), true);
    } finally {
      setProgress(null);
    }
  };

  const recipe = () => JSON.stringify({ v: 1, mode: 'solid', body, solid: clean });
  const name = mockupName(body.device, frames.length > 0 ? frames[0].name : 'Blank');

  const place = () =>
    work(async (canvas) => {
      const image = await toPng(canvas);
      if (editing) {
        const res = await client.call('mockups.swap', { id: editing.id, image, width: canvas.width, height: canvas.height, recipe: recipe() });
        await client.call('mockups.commit');
        toast(res.ok ? `Updated ${editing.name}` : res.reason, !res.ok);
      } else {
        const res = await client.call('mockups.place', { image, width: canvas.width / 2, height: canvas.height / 2, name, recipe: recipe(), sources: wanted.slice(0, shown).map((f) => f.id) });
        toast(`Placed ${res.name}, ${res.width} × ${res.height}`);
      }
      props.onDone();
    });

  const save = () => work(async (canvas) => saveFile(`${name.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s*-\s*/g, '-')}.png`, await toPng(canvas), 'image/png'));

  if (typeof engine === 'string') {
    return (
      <Body>
        <Notice kind="warn">{engine}</Notice>
      </Body>
    );
  }

  const stuck = editing && editing.sources.length === 0;
  const meta = frames.length === 0 ? (editing ? GONE : props.reason) : `${size.width} × ${size.height}`;
  return (
    <>
      <div class="assets-pin">
        <SolidStage
          spec={spec}
          aspect={size.width / size.height}
          height={224}
          background={background}
          onCamera={(camera) => props.onLook({ camera })}
          onReset={() => props.onLook({ camera: viewCamera(look.view, stance) })}
        />
        {progress !== null && <Progress value={progress} />}
      </div>
      <Body>
        <ViewPicker {...content} onChange={(view) => props.onLook({ view, camera: viewCamera(view, stance) })} />
        {shown > 1 && wanted.length < shown && !editing && <span class="k-muted">{`Select ${shown} frames to show a different one on each device.`}</span>}
        <DevicePicker value={body.device} solid={content} onChange={(device) => { props.onBody({ device }); props.onLook({ camera: cameraFor(look, body.device, device) }); }} />
        <div class="k-stack">
          <FinishPicker shell={body.shell} custom={body.custom} onChange={props.onBody} />
          <Segmented label="Screen" value={body.fit} options={FITS} onChange={(fit) => props.onBody({ fit })} />
          {stance === 'slab' && <Slider label="Thickness" value={look.thickness} min={25} max={300} step={5} suffix="%" onInput={(thickness) => props.onLook({ thickness })} />}
        </div>

        <div class="k-stack">
          <SectionHeader title="Light" />
          <Segmented label="From" value={look.light} options={LIGHTS} onChange={(light) => props.onLook({ light })} />
          <Slider label="Shadow" value={look.shadow} min={0} max={100} suffix="%" onInput={(shadow) => props.onLook({ shadow })} />
          <Slider label="Softness" value={look.softness} min={0} max={100} suffix="%" onInput={(softness) => props.onLook({ softness })} />
          <Slider label="Floor mirror" value={look.reflection} min={0} max={100} suffix="%" onInput={(reflection) => props.onLook({ reflection })} />
          <Slider label="Screen glare" value={look.glare} min={0} max={100} suffix="%" onInput={(glare) => props.onLook({ glare })} />
        </div>

        <div class="k-stack">
          <SectionHeader title="Camera" />
          <Slider label="Perspective" value={look.camera.lens} min={0} max={100} suffix="%" onInput={(lens) => props.onLook({ camera: { ...look.camera, lens } })} />
          <Slider label="Zoom" value={look.zoom} min={50} max={300} step={5} suffix="%" onInput={(zoom) => props.onLook({ zoom })} />
          <Slider label="Turn" value={Math.round(look.camera.yaw)} min={-180} max={180} suffix="°" onInput={(yaw) => props.onLook({ camera: { ...look.camera, yaw } })} />
          <Slider label="Height" value={Math.round(look.camera.pitch)} min={-60} max={90} suffix="°" onInput={(pitch) => props.onLook({ camera: { ...look.camera, pitch } })} />
          <Slider label="Lean" value={Math.round(look.camera.roll)} min={-180} max={180} suffix="°" onInput={(roll) => props.onLook({ camera: { ...look.camera, roll } })} />
        </div>

        <div class="k-stack">
          <SectionHeader title="Picture" />
          <Select label="Shape" value={look.shape} options={SHAPES} onChange={(shape) => props.onLook({ shape })} />
          <Segmented label="Longest side" value={String(look.size)} options={PICTURE_SIZES.map((s) => ({ value: String(s), label: num(s, 0) }))} onChange={(s) => props.onLook({ size: Number(s) })} />
          <Toggle label="Background" checked={look.backdrop} onChange={(backdrop) => props.onLook({ backdrop })} />
          {look.backdrop && <ColorField label="Colour" value={look.backdropColor} onInput={(backdropColor) => props.onLook({ backdropColor })} />}
        </div>
      </Body>
      <Footer meta={meta}>
        <Button disabled={progress !== null || frames.length === 0} onClick={save}>
          Save PNG
        </Button>
        <Button variant="primary" disabled={progress !== null || frames.length === 0 || !!stuck} onClick={place}>
          {editing ? 'Update mockup' : 'Place mockup'}
        </Button>
      </Footer>
    </>
  );
}
