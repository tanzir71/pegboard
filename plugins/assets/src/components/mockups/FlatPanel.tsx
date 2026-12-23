// The flat mockup: the selected frame inside a device seen from straight on, built on the canvas as native layers.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, ColorField, Footer, Notice, Progress, Segmented, Slider, Toggle, useToast, type Option } from '@ofp/kit';
import { num } from '@ofp/shared';
import { client } from '../../client';
import { deviceDef, deviceGeometry, screenSize, shellHex, type FitMode } from '../../lib/devices';
import { hexOr } from '../../lib/hex';
import type { Body as DeviceBody } from '../../lib/mockupPlan';
import { MAX_TILT, tiltedBounds } from '../../lib/tilt';
import type { SourceInfo } from '../../tools/mockups.main';
import { DevicePreview } from '../DevicePreview';
import { errorText } from '../hooks';
import { DevicePicker, FinishPicker } from './Pickers';

export interface FlatLook {
  live: boolean;
  backdrop: boolean;
  backdropColor: string;
  tilt: number;
}

type Content = 'snapshot' | 'live';

const FITS: ReadonlyArray<Option<FitMode>> = [
  { value: 'frame', label: 'Frame size' },
  { value: 'device', label: 'Device shape' },
];
const CONTENTS: ReadonlyArray<Option<Content>> = [
  { value: 'snapshot', label: 'Snapshot' },
  { value: 'live', label: 'Live copy' },
];

export function FlatPanel(props: { body: DeviceBody; flat: FlatLook; source: SourceInfo; onBody: (next: Partial<DeviceBody>) => void; onFlat: (next: Partial<FlatLook>) => void }) {
  const toast = useToast();
  const { body, flat, source } = props;
  const [picture, setPicture] = useState<{ id: string; url: string; ground?: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [report, setReport] = useState('');

  // The picture comes after the size, so the device appears at once and fills in when the export is ready.
  useEffect(() => {
    if (!source.ok) {
      setPicture(null);
      return;
    }
    let alive = true;
    let url = '';
    client.call('mockups.thumb').then(
      (shot) => {
        if (!alive) return;
        if (shot) url = URL.createObjectURL(new Blob([new Uint8Array(shot.bytes) as BlobPart], { type: 'image/png' }));
        setPicture(shot ? { id: shot.id, url, ground: shot.ground } : null);
      },
      () => alive && setPicture(null),
    );
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [source]);

  useEffect(() => client.on<{ value: number }>('mockups.progress', (p) => setProgress((prev) => (prev === null ? prev : p.value))), []);

  // The preview uses the selected frame's size, or the device's usual screen when nothing fits yet.
  const frame = source.ok ? { width: source.width, height: source.height } : deviceDef(body.device).sample;
  // A round watch has a round screen, whatever the frame.
  const fit: FitMode = body.device === 'watch-round' ? 'device' : body.fit;
  const geometry = useMemo(() => {
    const screen = screenSize(body.device, frame.width, frame.height, fit);
    return deviceGeometry(body.device, screen.width, screen.height);
  }, [body.device, fit, frame.width, frame.height]);
  const shell = shellHex(body.shell, body.custom);
  const backdrop = flat.backdrop ? hexOr(flat.backdropColor, '#F1F3F5') : null;
  const bounds = tiltedBounds(geometry.width, geometry.height, flat.tilt);
  const pad = backdrop ? Math.round(Math.max(bounds.width, bounds.height) * 0.1) * 2 : 0;
  const outer = `${Math.ceil(bounds.width) + pad} × ${Math.ceil(bounds.height) + pad}`;

  const shown = picture && picture.id === source.id ? { src: picture.url, size: frame, ground: picture.ground } : null;

  const build = async () => {
    if (progress !== null || !source.ok) return;
    setReport('');
    setProgress(0.05);
    try {
      const res = await client.call('mockups.build', { device: body.device, shell, fit, live: flat.live, backdrop, tilt: flat.tilt, recipe: JSON.stringify({ v: 1, mode: 'flat', body }) });
      if (res.snapshotScale > 0 && res.snapshotScale < 1) {
        setReport(`The snapshot was exported at ${num(res.snapshotScale, 2)}x, because Figma images stop at 4096 px a side. Use a live copy to keep it sharp.`);
      }
      toast(`Built ${res.name}, ${res.width} × ${res.height}`);
    } catch (err) {
      toast(errorText(err), true);
    } finally {
      setProgress(null);
    }
  };

  return (
    <>
      <div class="assets-pin">
        <div class="assets-turn is-still" style={{ height: '224px' }}>
          <DevicePreview geometry={geometry} shell={shell} backdrop={backdrop} tilt={flat.tilt} frame={shown} />
        </div>
        {progress !== null && <Progress value={progress} />}
      </div>
      <Body>
        {report && <Notice kind="warn">{report}</Notice>}
        <DevicePicker value={body.device} flat={{ shell, frame: shown }} onChange={(device) => props.onBody({ device })} />
        <div class="k-stack">
          <FinishPicker shell={body.shell} custom={body.custom} onChange={props.onBody} />
          {body.device !== 'watch-round' && <Segmented label="Screen" value={body.fit} options={FITS} onChange={(next) => props.onBody({ fit: next })} />}
          <Segmented label="Contents" value={flat.live ? 'live' : 'snapshot'} options={CONTENTS} onChange={(content) => props.onFlat({ live: content === 'live' })} />
          <Slider label="Tilt" value={flat.tilt} min={-MAX_TILT} max={MAX_TILT} step={1} suffix="°" onInput={(tilt) => props.onFlat({ tilt })} />
          <Toggle label="Backdrop" checked={flat.backdrop} onChange={(on) => props.onFlat({ backdrop: on })} />
          {flat.backdrop && <ColorField label="Backdrop colour" value={flat.backdropColor} onInput={(backdropColor) => props.onFlat({ backdropColor })} />}
        </div>
        <span class="k-muted">
          {fit === 'frame' ? 'The screen takes the size of your frame, so nothing is cropped.' : 'Your frame fills the screen from the top. The rest is cropped.'}{' '}
          {flat.live ? 'A live copy keeps the layers editable.' : 'A snapshot is a PNG taken at 2x.'}
          {flat.tilt !== 0 ? ' Native layers can only be skewed. For real perspective use 3D.' : ''}
        </span>
      </Body>
      <Footer meta={source.ok ? `${source.name} · ${outer}` : source.reason}>
        <Button variant="primary" disabled={!source.ok || progress !== null} onClick={build}>
          Build mockup
        </Button>
      </Footer>
    </>
  );
}
