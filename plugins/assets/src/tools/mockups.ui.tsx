// Mockups, UI side: the selected frame shown inside a device, then built on the canvas as native layers.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, ColorField, Footer, Notice, Progress, Segmented, Slider, Stage, TilePicker, Toggle, useSelection, useStored, useToast, type Option, type TileOption } from '@ofp/kit';
import { num } from '@ofp/shared';
import { client } from '../client';
import { DeviceGlyph, DevicePreview } from '../components/DevicePreview';
import { errorText } from '../components/hooks';
import { DEFAULT_BACKDROP, DEFAULT_CUSTOM_SHELL, DEVICES, deviceDef, deviceGeometry, screenSize, shellHex, type DeviceKind, type FitMode, type ShellChoice } from '../lib/devices';
import { hexOr } from '../lib/hex';
import { MAX_TILT, tiltedBounds } from '../lib/tilt';
import type { SourceInfo } from './mockups.main';

interface Prefs {
  device: DeviceKind;
  shell: ShellChoice;
  custom: string;
  fit: FitMode;
  live: boolean;
  backdrop: boolean;
  backdropColor: string;
  tilt: number;
}

type Content = 'snapshot' | 'live';

const DEFAULTS: Prefs = { device: 'phone', shell: 'dark', custom: DEFAULT_CUSTOM_SHELL, fit: 'frame', live: false, backdrop: false, backdropColor: DEFAULT_BACKDROP, tilt: 0 };
const NO_SOURCE: SourceInfo = { ok: false, id: '', name: '', width: 0, height: 0, reason: 'Select the frame to put in the device.' };
const DEVICE_TILES: ReadonlyArray<TileOption<DeviceKind>> = DEVICES.map((d) => ({ value: d.kind, label: d.label, preview: <DeviceGlyph kind={d.kind} /> }));
const SHELLS: ReadonlyArray<Option<ShellChoice>> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'custom', label: 'Custom' },
];
const FITS: ReadonlyArray<Option<FitMode>> = [
  { value: 'frame', label: 'Frame size' },
  { value: 'device', label: 'Device shape' },
];
const CONTENTS: ReadonlyArray<Option<Content>> = [
  { value: 'snapshot', label: 'Snapshot' },
  { value: 'live', label: 'Live copy' },
];

export function Mockups() {
  const toast = useToast();
  const selection = useSelection();
  const [prefs, setPrefs] = useStored<Prefs>('mockups.prefs', DEFAULTS);
  const [source, setSource] = useState<SourceInfo>(NO_SOURCE);
  const [picture, setPicture] = useState<{ id: string; url: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [report, setReport] = useState('');
  const patch = (next: Partial<Prefs>) => setPrefs({ ...prefs, ...next });

  useEffect(() => {
    let alive = true;
    client.call('mockups.source').then(
      (next) => alive && setSource(next),
      () => alive && setSource(NO_SOURCE),
    );
    return () => {
      alive = false;
    };
  }, [selection]);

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
        setPicture(shot ? { id: shot.id, url } : null);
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
  const frame = source.ok ? { width: source.width, height: source.height } : deviceDef(prefs.device).sample;
  const geometry = useMemo(() => {
    const screen = screenSize(prefs.device, frame.width, frame.height, prefs.fit);
    return deviceGeometry(prefs.device, screen.width, screen.height);
  }, [prefs.device, prefs.fit, frame.width, frame.height]);
  const shell = shellHex(prefs.shell, prefs.custom);
  const backdrop = prefs.backdrop ? hexOr(prefs.backdropColor, DEFAULTS.backdropColor) : null;
  const bounds = tiltedBounds(geometry.width, geometry.height, prefs.tilt);
  const pad = backdrop ? Math.round(Math.max(bounds.width, bounds.height) * 0.1) * 2 : 0;
  const outer = `${Math.ceil(bounds.width) + pad} × ${Math.ceil(bounds.height) + pad}`;

  const build = async () => {
    if (progress !== null || !source.ok) return;
    setReport('');
    setProgress(0.05);
    try {
      const res = await client.call('mockups.build', { device: prefs.device, shell, fit: prefs.fit, live: prefs.live, backdrop, tilt: prefs.tilt });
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
      <Body>
        <Stage height={224}>
          <DevicePreview geometry={geometry} shell={shell} backdrop={backdrop} tilt={prefs.tilt} frame={picture && picture.id === source.id ? { src: picture.url, size: frame } : null} />
        </Stage>
        {progress !== null && <Progress value={progress} />}
        {report && <Notice kind="warn">{report}</Notice>}
        <TilePicker value={prefs.device} options={DEVICE_TILES} columns={DEVICE_TILES.length} onChange={(device) => patch({ device })} />

        <div class="k-stack">
          <Segmented label="Shell" value={prefs.shell} options={SHELLS} onChange={(next) => patch({ shell: next })} />
          {prefs.shell === 'custom' && <ColorField label="Shell colour" value={prefs.custom} onInput={(custom) => patch({ custom })} />}
          <Segmented label="Screen" value={prefs.fit} options={FITS} onChange={(fit) => patch({ fit })} />
          <Segmented label="Contents" value={prefs.live ? 'live' : 'snapshot'} options={CONTENTS} onChange={(content) => patch({ live: content === 'live' })} />
          <Slider label="Tilt" value={prefs.tilt} min={-MAX_TILT} max={MAX_TILT} step={1} suffix="°" onInput={(tilt) => patch({ tilt })} />
          <Toggle label="Backdrop" checked={prefs.backdrop} onChange={(on) => patch({ backdrop: on })} />
          {prefs.backdrop && <ColorField label="Backdrop colour" value={prefs.backdropColor} onInput={(backdropColor) => patch({ backdropColor })} />}
        </div>

        <span class="k-muted">
          {prefs.fit === 'frame' ? 'The screen takes the size of your frame, so nothing is cropped.' : 'Your frame fills the screen from the top. The rest is cropped.'}{' '}
          {prefs.live ? 'A live copy keeps the layers editable.' : 'A snapshot is a PNG taken at 2x.'}
          {prefs.tilt !== 0 ? ' Tilt is a flat skew, not true perspective, which plugins cannot draw.' : ''}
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
