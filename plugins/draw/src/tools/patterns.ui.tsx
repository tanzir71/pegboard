// Patterns, UI side: the tiled pattern on the stage, ten small tiles to choose from, then its measures and colours.
// It goes on the canvas as vectors, or as one repeating tile in the fill of the selected layers.
import { useMemo, useState } from 'preact/hooks';
import { Body, Button, Cell, Cells, Footer, Notice, NumberField, PropertyRow, Segmented, Slider, Stage, canvasToBytes, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { hexToRgb, luminance, pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour, OptionalColour } from '../components/Colour';
import { SWATCHES } from '../components/patternSwatches';
import { DEFAULT_PATTERN, MAX_MARKS, PATTERNS, buildTile, fillMarks, fillSvg, previewSvg, snapQuarter, tidyPattern, tileSvg, type PatternOptions } from '../lib/patterns';
import { fluidSvg } from '../lib/previews';

interface PatternSettings {
  options: PatternOptions;
  /** The background colour to go back to when the background is switched on again. */
  lastBg: string;
  width: number;
  height: number;
  /** Pixels per unit for the image tile. */
  scale: number;
}

const SCALES: ReadonlyArray<Option<string>> = [
  { value: '1', label: '1x' },
  { value: '2', label: '2x' },
  { value: '4', label: '4x' },
];
const DEFAULTS: PatternSettings = { options: DEFAULT_PATTERN, lastBg: '#FFFFFF', width: 800, height: 600, scale: 2 };
const STAGE = 168;

/** Draw one tile on a canvas at a whole number of pixels and return it as PNG bytes. */
function rasterise(svg: string, width: number, height: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('This browser could not draw the tile.'));
        return;
      }
      // Stretching to whole pixels keeps the edges of the tile on pixel edges, so the repeat has no seam.
      ctx.drawImage(image, 0, 0, width, height);
      canvasToBytes(canvas, 'image/png').then(resolve, reject);
    };
    image.onerror = () => reject(new Error('The tile could not be drawn.'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

export function Patterns() {
  const toast = useToast();
  const selection = useSelection();
  const [s, setS] = useStored<PatternSettings>('patterns.settings', DEFAULTS);
  const [busy, setBusy] = useState(false);
  const options = useMemo(() => tidyPattern(s.options), [s.options]);
  const patch = (next: Partial<PatternOptions>) => setS({ ...s, options: { ...s.options, ...next } });
  const info = PATTERNS.filter((p) => p.kind === options.kind)[0];

  const preview = useMemo(() => fluidSvg(previewSvg(options, 336, STAGE), STAGE), [options]);
  const fill = useMemo(() => fillMarks(options, s.width, s.height), [options, s.width, s.height]);
  const quarter = snapQuarter(options.rotation) * 90;
  // A clear pattern needs a ground its ink shows on, whatever theme the panel is in.
  const ink = hexToRgb(options.fg);
  const ground = options.bg === null ? (ink && luminance(ink) > 0.4 ? ' is-dark' : ' is-light') : '';
  const marks = fill.capped ? `${MAX_MARKS} of ${fill.total} marks` : pluralize(fill.total, 'mark');

  const fail = (err: Error) => {
    setBusy(false);
    toast(err.message, true);
  };
  const insertVectors = () => {
    setBusy(true);
    const out = fillSvg(options, s.width, s.height);
    client.call('patterns.insert', { svg: out.svg, name: `${info.label} pattern`, width: s.width, height: s.height, background: options.bg }).then((res) => {
      setBusy(false);
      toast(out.capped ? `Inserted the first ${res.marks} of about ${out.total} marks` : `Inserted ${pluralize(res.marks, 'mark')}`);
    }, fail);
  };
  const applyTile = () => {
    setBusy(true);
    const tile = buildTile(options, snapQuarter(options.rotation));
    const width = Math.max(1, Math.round(tile.w * s.scale));
    const height = Math.max(1, Math.round(tile.h * s.scale));
    rasterise(tileSvg(options), width, height)
      .then((bytes) => client.call('patterns.applyTile', { bytes, scale: s.scale, name: `${info.label} pattern`, width: s.width, height: s.height }))
      .then((res) => {
        setBusy(false);
        if (res.created) toast('Made a rectangle filled with the pattern');
        else if (res.applied === 0) toast('None of the selected layers can take a fill', true);
        else toast(`Filled ${pluralize(res.applied, 'layer')}${res.skipped > 0 ? `, ${res.skipped} skipped` : ''}`);
      }, fail);
  };

  return (
    <>
      <Body>
        <div class={`draw-stage is-bleed${ground}`}>
          <Stage svg={preview} height={STAGE} checker={options.bg === null} />
        </div>
        <div class="draw-cells">
          <Cells columns={5}>
            {SWATCHES.map((item) => (
              <Cell key={item.kind} selected={item.kind === options.kind} title={item.label} onClick={() => patch({ kind: item.kind })}>
                <span dangerouslySetInnerHTML={{ __html: item.svg }} />
              </Cell>
            ))}
          </Cells>
        </div>
        {fill.capped && (
          <Notice kind="warn">
            This size needs about {fill.total} marks and one insert makes {MAX_MARKS} at most, so part of the frame would stay empty. Widen the spacing, make the frame smaller, or use it
            as a fill.
          </Notice>
        )}
        <div class="draw-props">
          <Slider label="Spacing" value={options.tile} min={4} max={128} suffix=" px" onInput={(tile) => patch({ tile })} />
          {info.usesMark && <Slider label="Mark size" value={options.mark} min={1} max={options.tile} step={0.5} suffix=" px" onInput={(mark) => patch({ mark })} />}
          {info.usesStroke && <Slider label="Thickness" value={options.stroke} min={0.5} max={Math.min(24, options.tile / 2)} step={0.5} suffix=" px" onInput={(stroke) => patch({ stroke })} />}
          <Slider label="Rotation" value={options.rotation} min={0} max={180} step={5} suffix="°" onInput={(rotation) => patch({ rotation })} />
          <Colour label="Colour" value={options.fg} onChange={(fg) => patch({ fg })} />
          <OptionalColour
            label="Background"
            value={options.bg}
            off="Clear"
            onChange={(bg) => setS({ ...s, lastBg: bg, options: { ...s.options, bg } })}
            onToggle={(on) => patch({ bg: on ? s.lastBg : null })}
          />
          <PropertyRow label="Frame">
            <NumberField value={s.width} min={8} max={8000} suffix="W" onInput={(width) => setS({ ...s, width })} />
            <NumberField value={s.height} min={8} max={8000} suffix="H" onInput={(height) => setS({ ...s, height })} />
          </PropertyRow>
          <Segmented label="Fill detail" value={String(s.scale)} options={SCALES} onChange={(raw) => setS({ ...s, scale: parseInt(raw, 10) })} />
        </div>
        <span class="k-muted">
          Insert pattern makes a frame of vectors.{' '}
          {selection.count > 0 ? `A fill replaces the fill of ${selection.count === 1 ? 'the selected layer' : `the ${selection.count} selected layers`} with one repeating image tile.` : 'With nothing selected, a fill goes on a new rectangle of the same size, as one repeating image tile.'}
          {quarter !== options.rotation ? ` Figma turns image tiles in quarter turns only, so a fill sits at ${quarter}°, not ${options.rotation}°.` : ''}
        </span>
      </Body>
      <Footer meta={fill.capped ? marks : `${info.label} · ${marks}`}>
        <Button disabled={busy} onClick={applyTile}>
          {selection.count > 0 ? `Fill ${pluralize(selection.count, 'layer')}` : 'Apply as fill'}
        </Button>
        <Button variant="primary" disabled={busy || fill.marks.length === 0} onClick={insertVectors}>
          Insert pattern
        </Button>
      </Footer>
    </>
  );
}
