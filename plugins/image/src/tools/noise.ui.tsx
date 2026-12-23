// Noise, UI side: the tile on one side of a split stage and the tile laid over a sample on the other.
// The kind is picked from small live previews; the tile is added to the selection or downloaded.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, Footer, IconButton, Notice, Segmented, Select, Slider, Toggle, saveFile, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour } from '../components/Colour';
import { PresetPicker, Thumb } from '../components/PresetPicker';
import { SplitStage, StageAction } from '../components/SplitStage';
import { cover, errorText, paint, pixelsAt, pngBytes, toBlend } from '../components/canvas';
import { useShown } from '../components/sample';
import { DEFAULT_NOISE, cleanNoise, isCloudy, renderNoise, tileOptions, type NoiseBlend, type NoiseDirection, type NoiseKind, type NoiseSettings } from '../lib/noise';
import { luma } from '../lib/raster';
import { NOISE_PRESETS, noisePresetOf } from '../presets/noise';

const KINDS: ReadonlyArray<Option<NoiseKind>> = [
  { value: 'gaussian', label: 'Film grain' },
  { value: 'uniform', label: 'Rough grain' },
  { value: 'even', label: 'Even specks' },
  { value: 'halftone', label: 'Halftone dots' },
  { value: 'clouds', label: 'Clouds' },
  { value: 'ridges', label: 'Ridges' },
  { value: 'lines', label: 'Lines' },
];
const DIRECTIONS: ReadonlyArray<Option<NoiseDirection>> = [
  { value: 'x', label: 'Across' },
  { value: 'y', label: 'Down' },
  { value: 'both', label: 'Woven' },
];
const SIZES: ReadonlyArray<Option<'128' | '256' | '512'>> = [
  { value: '128', label: '128 px' },
  { value: '256', label: '256 px' },
  { value: '512', label: '512 px' },
];
const BLENDS: ReadonlyArray<Option<NoiseBlend>> = [
  { value: 'OVERLAY', label: 'Overlay' },
  { value: 'SOFT_LIGHT', label: 'Soft light' },
  { value: 'MULTIPLY', label: 'Multiply' },
  { value: 'SCREEN', label: 'Screen' },
];
const BLEND_CSS: Record<NoiseBlend, string> = { OVERLAY: 'overlay', SOFT_LIGHT: 'soft-light', MULTIPLY: 'multiply', SCREEN: 'screen' };
const MODES: ReadonlyArray<Option<'layer' | 'fill'>> = [
  { value: 'layer', label: 'New layer on top' },
  { value: 'fill', label: 'Extra fill' },
];

export function Noise() {
  const toast = useToast();
  const selection = useSelection();
  const [stored, setStored] = useStored<NoiseSettings>('noise.settings', DEFAULT_NOISE);
  const settings = useMemo(() => cleanNoise(stored), [stored]);
  const [tileUrl, setTileUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = useShown();
  const picture = shown ? shown.canvas : null;
  const sampleRef = useRef<HTMLCanvasElement>(null);

  // The layer the grain will go on, or the sample photo, filling the stage.
  useEffect(() => {
    if (picture && sampleRef.current) cover(sampleRef.current, picture);
  }, [picture]);

  // Overlay and soft light change nothing on pure white or black. Say so before someone wonders where the grain went.
  const extreme = useMemo(() => {
    if (!shown || !shown.name) return '';
    const { data } = pixelsAt(shown.canvas, 16);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += luma(data[i], data[i + 1], data[i + 2]);
    const mean = (sum * 4) / data.length;
    return mean > 240 ? 'white' : mean < 14 ? 'black' : '';
  }, [picture, shown ? shown.name : '']);

  // Only the tile's own settings redraw it; opacity and how it is applied do not.
  const options = tileOptions(settings);
  const tileKey = JSON.stringify(options);
  useEffect(() => {
    const timer = setTimeout(() => {
      const canvas = document.createElement('canvas');
      paint(canvas, renderNoise(options), options.size, options.size);
      setTileUrl(canvas.toDataURL('image/png'));
    }, 40);
    return () => clearTimeout(timer);
  }, [tileKey]);

  const change = (patch: Partial<NoiseSettings>) => setStored({ ...settings, ...patch });
  const tilePng = () => pngBytes(renderNoise(tileOptions(settings)), settings.size, settings.size);

  const download = async () => {
    try {
      saveFile(`noise-${settings.kind}-${settings.size}-seed-${settings.seed}.png`, await tilePng(), 'image/png');
    } catch (e) {
      toast(errorText(e), true);
    }
  };

  const apply = async () => {
    setBusy(true);
    try {
      const done = await client.call('noise.apply', { bytes: await tilePng(), blend: settings.blend, opacity: settings.opacity / 100, mode: settings.mode, density: settings.density });
      const parts = [`Noise added to ${pluralize(done.applied, 'layer')}`];
      if (done.replaced > 0) parts.push(`${pluralize(done.replaced, 'earlier texture')} replaced`);
      if (done.skipped > 0) parts.push(`${done.skipped} skipped because ${done.skipped === 1 ? 'it' : 'they'} cannot take one`);
      toast(parts.join(', '), done.applied === 0);
    } catch (e) {
      toast(errorText(e), true);
    }
    setBusy(false);
  };

  const clouds = isCloudy(settings.kind);
  const lines = settings.kind === 'lines';
  const dots = settings.kind === 'halftone';
  const free = !lines && !dots && settings.kind !== 'even';
  const inked = settings.blend === 'MULTIPLY' || settings.blend === 'SCREEN';
  const shownSize = settings.size / settings.density;
  const tile = { backgroundImage: tileUrl ? `url(${tileUrl})` : 'none', backgroundSize: `${shownSize}px ${shownSize}px` };

  return (
    <>
      <Body>
        <SplitStage
          height={176}
          before={<div class="image-noise-tile" style={tile} />}
          after={
            <>
              <canvas ref={sampleRef} class="image-noise-sample" width={672} height={352} />
              <div class="image-noise-tile" style={{ ...tile, mixBlendMode: BLEND_CSS[settings.blend], opacity: settings.opacity / 100 }} />
            </>
          }
          beforeTag="Tile"
          afterTag={shown && shown.name ? 'On your layer' : 'On a photo'}
        >
          <StageAction>
            <IconButton icon="dice" label={`New seed (now ${settings.seed})`} onClick={() => change({ seed: Math.floor(Math.random() * 100000) })} />
          </StageAction>
        </SplitStage>

        <PresetPicker
          noun="textures"
          presets={NOISE_PRESETS}
          value={noisePresetOf(settings)}
          onPick={(preset) => change(preset.settings)}
          picture={(preset) => (
            <Thumb
              watch={`${preset.id} ${shown ? shown.name : ''} ${picture ? picture.width : 0}`}
              draw={(canvas) => {
                if (!picture) return;
                canvas.width = 152;
                canvas.height = 112;
                const ctx = preset.ground ? canvas.getContext('2d') : cover(canvas, picture);
                if (ctx && preset.ground) {
                  ctx.fillStyle = preset.ground;
                  ctx.fillRect(0, 0, 152, 112);
                }
                // Grain is shown up close. Clouds need their whole tile, or only a corner of one would show.
                const soft = isCloudy(preset.settings.kind);
                const look = { ...DEFAULT_NOISE, ...preset.settings, size: soft ? 256 : 128, scale: soft ? preset.settings.scale / 2 : preset.settings.scale };
                const small = document.createElement('canvas');
                paint(small, renderNoise(tileOptions(look)), look.size, look.size);
                if (ctx) toBlend(ctx, small, look.blend, look.opacity / 100, soft ? 1 : 2);
              }}
            />
          )}
        />
        {extreme && !inked && (
          <Notice>{`${shown ? shown.name : 'This layer'} is almost ${extreme}, where ${settings.blend === 'OVERLAY' ? 'overlay' : 'soft light'} hardly shows. Use ${extreme === 'white' ? 'Multiply, or the On white texture' : 'Screen, or the On black texture'}.`}</Notice>
        )}
        <Select label="Pattern" value={settings.kind} options={KINDS} onChange={(kind) => change({ kind })} />
        <Select label="Blend" value={settings.blend} options={BLENDS} onChange={(blend) => change({ blend })} />

        <div class="image-group">
          <Slider label="Amount" value={settings.intensity} min={0} max={100} suffix="%" onInput={(intensity) => change({ intensity })} />
          <Slider label={clouds ? 'Cloud size' : lines ? 'Line gap' : dots ? 'Dot size' : 'Grain size'} value={settings.scale} min={1} max={16} onInput={(scale) => change({ scale })} />
          {(clouds || dots) && <Slider label="Fine detail" value={settings.octaves} min={1} max={6} onInput={(octaves) => change({ octaves })} />}
          {inked && !lines && <Slider label="Coverage" value={settings.coverage} min={1} max={100} suffix="%" onInput={(coverage) => change({ coverage })} />}
          {free && <Slider label="Stretch" value={settings.stretch} min={1} max={64} suffix="×" onInput={(stretch) => change({ stretch })} />}
          {clouds && <Slider label="Warp" value={settings.warp} min={0} max={100} suffix="%" onInput={(warp) => change({ warp })} />}
          {!lines && <Slider label="Colour" value={settings.colour} min={0} max={100} suffix="%" onInput={(colour) => change({ colour })} />}
          <Slider label="Contrast" value={settings.contrast} min={-100} max={100} onInput={(contrast) => change({ contrast })} />
          <Slider label="Opacity" value={settings.opacity} min={0} max={100} suffix="%" onInput={(opacity) => change({ opacity })} />
        </div>
        {((free && settings.stretch > 1) || lines) && <Segmented label="Direction" value={settings.direction} options={clouds || lines ? DIRECTIONS.slice(0, 2) : DIRECTIONS} onChange={(direction) => change({ direction })} />}
        {inked && settings.colour === 0 && <Colour label="Tint" value={settings.tint || (settings.blend === 'SCREEN' ? '#FFFFFF' : '#000000')} onInput={(tint) => change({ tint })} />}
        <Segmented label="Tile" value={String(settings.size) as '128' | '256' | '512'} options={SIZES} onChange={(size) => change({ size: Number(size) })} />
        <Segmented label="Apply as" value={settings.mode} options={MODES} onChange={(mode) => change({ mode })} />
        <Toggle label="Half-size tile, for sharp grain in 2x exports" checked={settings.density === 2} onChange={(half) => change({ density: half ? 2 : 1 })} />
        <span class="k-muted">
          {settings.mode === 'layer' ? 'Adds a rectangle named Noise over each layer, clipped inside frames.' : 'Adds the tile as one more fill, so it follows the shape of each layer.'} Figma also has a built-in noise effect. This makes a reusable texture tile you control.
        </span>
      </Body>
      <Footer meta={`${settings.size} px · seed ${settings.seed}`}>
        <Button variant="secondary" icon="download" onClick={download}>
          PNG
        </Button>
        <Button variant="primary" disabled={busy || selection.count === 0} title={selection.count === 0 ? 'Select a layer to cover' : undefined} onClick={apply}>
          {selection.count === 0 ? 'Add noise' : `Add noise to ${pluralize(selection.count, 'layer')}`}
        </Button>
      </Footer>
    </>
  );
}
