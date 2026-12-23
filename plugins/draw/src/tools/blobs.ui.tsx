// Blobs and waves, UI side: the shape on the stage with a dice for a new one, a strip of nearby shapes to pick from,
// then what bends it. The canvas gets exactly the SVG the stage shows.
import { useMemo, useState } from 'preact/hooks';
import { Body, Button, Cell, Cells, Footer, IconButton, NumberField, PropertyRow, Segmented, Slider, Stage, Toggle, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour } from '../components/Colour';
import { blobPath, ringPaths, shapeSvg, wavePaths, type ShapeLayer } from '../lib/blobs';
import { fluidSvg } from '../lib/previews';
import { clampSeed } from '../lib/random';

type Kind = 'blob' | 'wave' | 'ring';

interface BlobSettings {
  kind: Kind;
  seed: number;
  /** Shared by the three shapes. The colour is content drawn on the canvas, not plugin UI. */
  fill: string;
  complexity: number;
  /** 0 to 100. */
  contrast: number;
  size: number;
  width: number;
  height: number;
  layers: number;
  amplitude: number;
  frequency: number;
  rings: number;
  outline: boolean;
}

const KINDS: ReadonlyArray<Option<Kind>> = [
  { value: 'blob', label: 'Blob' },
  { value: 'wave', label: 'Waves' },
  { value: 'ring', label: 'Rings' },
];
const NAMES: Record<Kind, string> = { blob: 'Blob', wave: 'Waves', ring: 'Blob ring' };
const DEFAULTS: BlobSettings = {
  kind: 'blob',
  seed: 7,
  fill: '#6A4366',
  complexity: 6,
  contrast: 50,
  size: 400,
  width: 1200,
  height: 320,
  layers: 3,
  amplitude: 40,
  frequency: 3,
  rings: 4,
  outline: false,
};
const STAGE = 200;
/** Seeds shown in the strip at once. */
const STRIP = 6;

/** The shape as it will land on the canvas: its size and its paths, back to front. */
function build(s: BlobSettings): { width: number; height: number; layers: ShapeLayer[] } {
  const blob = { seed: s.seed, complexity: s.complexity, contrast: s.contrast / 100, size: s.size };
  if (s.kind === 'wave') {
    return { width: s.width, height: s.height, layers: wavePaths({ seed: s.seed, width: s.width, height: s.height, layers: s.layers, amplitude: s.amplitude, frequency: s.frequency }) };
  }
  if (s.kind === 'ring') return { width: s.size, height: s.size, layers: ringPaths({ ...blob, rings: s.rings }) };
  return { width: s.size, height: s.size, layers: [{ d: blobPath(blob), opacity: 1 }] };
}

function draw(s: BlobSettings, strokeWidth = 2): string {
  const shape = build(s);
  return shapeSvg(shape.width, shape.height, shape.layers, { fill: s.fill, outline: s.kind === 'ring' && s.outline, strokeWidth });
}

export function Blobs() {
  const toast = useToast();
  const [s, setS] = useStored<BlobSettings>('blobs.settings', DEFAULTS);
  const [busy, setBusy] = useState(false);
  const patch = (next: Partial<BlobSettings>) => setS({ ...s, ...next });

  const svg = useMemo(() => draw(s), [s]);
  // The strip holds still while you pick from it: it shows the block of six seeds the current one belongs to.
  const strip = useMemo(() => {
    const first = s.seed - ((s.seed - 1) % STRIP);
    return Array.from({ length: STRIP }, (_, i) => {
      const seed = clampSeed(first + i);
      // A thumbnail is about a tenth of the size, so an outline needs a heavier line to show at all.
      const small = draw({ ...s, seed }, s.size / 40);
      // Waves fill their cell from the bottom up and are cropped at the sides.
      return { seed, svg: s.kind === 'wave' ? fluidSvg(small, 44).replace('<svg ', '<svg preserveAspectRatio="xMidYMax slice" ') : fluidSvg(small, 36) };
    });
  }, [s]);

  const insert = () => {
    setBusy(true);
    client.call('blobs.insert', { svg, name: NAMES[s.kind] }).then(
      (res) => {
        setBusy(false);
        toast(`Inserted ${pluralize(res.layers, 'vector')}`);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };

  const size = s.kind === 'wave' ? `${s.width} × ${s.height}` : `${s.size} × ${s.size}`;
  const action = s.kind === 'blob' ? 'Insert blob' : `Insert ${s.kind === 'wave' ? pluralize(s.layers, 'wave') : pluralize(s.rings, 'ring')}`;

  return (
    <>
      <Body>
        <div class="draw-stage">
          <Stage svg={fluidSvg(svg, STAGE - 24)} height={STAGE}>
            <span class="draw-corner">
              <IconButton icon="dice" label="Another shape" onClick={() => patch({ seed: clampSeed(Math.floor(Math.random() * 99999) + 1) })} />
            </span>
          </Stage>
        </div>
        <Segmented value={s.kind} options={KINDS} onChange={(kind) => patch({ kind })} />
        <div class={s.kind === 'wave' ? 'draw-shapes is-wide' : 'draw-shapes'}>
          <Cells columns={s.kind === 'wave' ? 3 : STRIP}>
            {strip.map((item) => (
              <Cell key={item.seed} selected={item.seed === s.seed} title={`Seed ${item.seed}`} onClick={() => patch({ seed: item.seed })}>
                <span dangerouslySetInnerHTML={{ __html: item.svg }} />
              </Cell>
            ))}
          </Cells>
        </div>
        <div class="draw-props">
          {s.kind === 'wave' ? (
            <>
              <Slider label="Waves" value={s.layers} min={1} max={5} onInput={(layers) => patch({ layers })} />
              <Slider label="Crests" value={s.frequency} min={1} max={10} onInput={(frequency) => patch({ frequency })} />
              <Slider label="Crest height" value={s.amplitude} min={4} max={Math.max(8, Math.round(s.height / 2))} suffix=" px" onInput={(amplitude) => patch({ amplitude })} />
            </>
          ) : (
            <>
              {s.kind === 'ring' && <Slider label="Rings" value={s.rings} min={2} max={8} onInput={(rings) => patch({ rings })} />}
              <Slider label="Points" value={s.complexity} min={3} max={14} onInput={(complexity) => patch({ complexity })} />
              <Slider label="Contrast" value={s.contrast} min={0} max={100} suffix="%" onInput={(contrast) => patch({ contrast })} />
            </>
          )}
          {s.kind === 'ring' && <Toggle label="Outlines instead of fills" checked={s.outline} onChange={(outline) => patch({ outline })} />}
          <Colour label="Colour" value={s.fill} onChange={(fill) => patch({ fill })} />
          <PropertyRow label="Size">
            {s.kind === 'wave' ? (
              <>
                <NumberField value={s.width} min={16} max={8000} suffix="W" onInput={(width) => patch({ width })} />
                <NumberField value={s.height} min={16} max={4000} suffix="H" onInput={(height) => patch({ height })} />
              </>
            ) : (
              <NumberField value={s.size} min={16} max={4000} suffix="px" onInput={(next) => patch({ size: next })} />
            )}
          </PropertyRow>
          <PropertyRow label="Seed">
            <NumberField value={s.seed} min={1} max={99999} onInput={(seed) => patch({ seed: clampSeed(seed) })} />
          </PropertyRow>
        </div>
        <span class="k-muted">{s.kind === 'wave' ? 'Each wave is a closed shape down to the bottom edge, more solid toward the front. ' : ''}The same seed and settings always draw the same shape.</span>
      </Body>
      <Footer meta={size}>
        <Button variant="primary" disabled={busy} onClick={insert}>
          {action}
        </Button>
      </Footer>
    </>
  );
}
