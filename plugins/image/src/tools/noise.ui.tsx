// Noise, UI side: the tile on one side of a split stage and the tile laid over a sample on the other.
// The kind is picked from small live previews; the tile is added to the selection or downloaded.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Footer, IconButton, Segmented, Select, Slider, TilePicker, Toggle, saveFile, useSelection, useStored, useToast, type Option, type TileOption } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Mini } from '../components/Mini';
import { SplitStage, StageAction } from '../components/SplitStage';
import { errorText, paint, pngBytes } from '../components/canvas';
import { MESH_PRESETS, renderMesh, softnessToPower } from '../lib/mesh';
import { DEFAULT_NOISE, cleanNoise, renderNoise, tileOptions, type NoiseBlend, type NoiseKind, type NoiseSettings } from '../lib/noise';

const KINDS: Array<{ value: NoiseKind; label: string }> = [
  { value: 'uniform', label: 'Uniform' },
  { value: 'gaussian', label: 'Gaussian' },
  { value: 'clouds', label: 'Clouds' },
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

/** The soft gradient the tile is shown over: one of the mesh presets, so the sample has light and mid tones. */
const sample = () => ({ data: renderMesh(MESH_PRESETS[0].points, 84, 51, softnessToPower(60)), width: 84, height: 51 });

export function Noise() {
  const toast = useToast();
  const selection = useSelection();
  const [stored, setStored] = useStored<NoiseSettings>('noise.settings', DEFAULT_NOISE);
  const settings = useMemo(() => cleanNoise(stored), [stored]);
  const [tileUrl, setTileUrl] = useState('');
  const [busy, setBusy] = useState(false);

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

  // Each kind drawn small with the current grain, so the choice is made by eye.
  const miniKey = JSON.stringify([settings.colour, settings.intensity, settings.scale, settings.contrast, settings.octaves, settings.seed]);
  const kinds: Array<TileOption<NoiseKind>> = KINDS.map((kind) => ({
    value: kind.value,
    label: kind.label,
    preview: <Mini tile width={88} height={30} watch={`${kind.value}${miniKey}`} draw={() => ({ data: renderNoise({ ...options, kind: kind.value, size: 128, base: 'mid', intensity: Math.max(60, options.intensity) }), width: 128, height: 128 })} />,
  }));

  const clouds = settings.kind === 'clouds';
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
              <Mini class="image-noise-sample" watch="sample" draw={sample} />
              <div class="image-noise-tile" style={{ ...tile, mixBlendMode: BLEND_CSS[settings.blend], opacity: settings.opacity / 100 }} />
            </>
          }
          beforeTag="Tile"
          afterTag="On a layer"
        >
          <StageAction>
            <IconButton icon="dice" label={`New seed (now ${settings.seed})`} onClick={() => change({ seed: Math.floor(Math.random() * 100000) })} />
          </StageAction>
        </SplitStage>

        <TilePicker value={settings.kind} options={kinds} columns={3} onChange={(kind) => change({ kind })} />

        <div class="image-group">
          <Slider label="Amount" value={settings.intensity} min={0} max={100} suffix="%" onInput={(intensity) => change({ intensity })} />
          <Slider label={clouds ? 'Cloud size' : 'Grain size'} value={settings.scale} min={1} max={16} onInput={(scale) => change({ scale })} />
          {clouds && <Slider label="Octaves" value={settings.octaves} min={1} max={6} onInput={(octaves) => change({ octaves })} />}
          <Slider label="Contrast" value={settings.contrast} min={-100} max={100} onInput={(contrast) => change({ contrast })} />
          <Slider label="Opacity" value={settings.opacity} min={0} max={100} suffix="%" onInput={(opacity) => change({ opacity })} />
          <Toggle label="Colour grain" checked={settings.colour} onChange={(colour) => change({ colour })} />
        </div>
        <Select label="Blend" value={settings.blend} options={BLENDS} onChange={(blend) => change({ blend })} />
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
