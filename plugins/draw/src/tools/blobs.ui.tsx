// Blobs and waves, UI side: the shape on the stage with a dice for a new one, a strip of nearby shapes to pick from,
// then what bends it and what it is filled with. The canvas gets exactly the SVG the stage shows.
import { useMemo, useState } from 'preact/hooks';
import {
  Body,
  Button,
  Card,
  Cell,
  Cells,
  DropZone,
  Footer,
  IconButton,
  NumberField,
  PropertyRow,
  Row,
  Segmented,
  Select,
  Slider,
  Stage,
  Thumb,
  Toggle,
  copyText,
  selectionLabel,
  useSelection,
  useStored,
  useToast,
  type Option,
} from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour, OptionalColour } from '../components/Colour';
import { pictureUrl, readPicture, type Picture } from '../components/pictureFile';
import { blobSpline, peakPaths, pictureSvg, rampLayers, ringPaths, scatterPaths, shapeSvg, wavePaths, type ShapeLayer } from '../lib/blobs';
import { splinePath } from '../lib/geometry';
import { fluidSvg } from '../lib/previews';
import { clampSeed } from '../lib/random';

type Kind = 'blob' | 'ring' | 'scatter' | 'wave' | 'peak';

interface BlobSettings {
  kind: Kind;
  seed: number;
  /** Shared by the shapes. The colours are content drawn on the canvas, not plugin UI. */
  fill: string;
  /** The other end of the gradient, or the colour of the layer at the back. */
  second: string | null;
  lastSecond: string;
  /** Direction of a blob's gradient in degrees. */
  angle: number;
  background: string | null;
  lastBackground: string;
  complexity: number;
  /** 0 to 100. */
  contrast: number;
  size: number;
  width: number;
  height: number;
  layers: number;
  amplitude: number;
  frequency: number;
  edge: 'bottom' | 'top';
  rings: number;
  count: number;
  /** The largest blob of a scatter, in percent of the shorter side. */
  largest: number;
  outline: boolean;
  source: 'colour' | 'picture';
}

const KINDS: ReadonlyArray<Option<Kind>> = [
  { value: 'blob', label: 'Blob' },
  { value: 'ring', label: 'Rings' },
  { value: 'scatter', label: 'Scatter' },
  { value: 'wave', label: 'Waves' },
  { value: 'peak', label: 'Peaks' },
];
const SOURCES: ReadonlyArray<Option<BlobSettings['source']>> = [
  { value: 'colour', label: 'Colour' },
  { value: 'picture', label: 'Image' },
];
const EDGES: ReadonlyArray<Option<BlobSettings['edge']>> = [
  { value: 'bottom', label: 'Bottom' },
  { value: 'top', label: 'Top' },
];
const SIZES: ReadonlyArray<Option> = [
  { value: '1440x320', label: 'Section edge, 1440 × 320' },
  { value: '1920x240', label: 'Wide section edge, 1920 × 240' },
  { value: '768x200', label: 'Tablet section edge, 768 × 200' },
  { value: '390x120', label: 'Phone section edge, 390 × 120' },
  { value: '1440x900', label: 'Desktop background, 1440 × 900' },
  { value: '390x844', label: 'Phone background, 390 × 844' },
  { value: '1200x630', label: 'Link preview, 1200 × 630' },
  { value: '1080x1080', label: 'Square post, 1080 × 1080' },
  { value: '1080x1920', label: 'Story, 1080 × 1920' },
];
const NAMES: Record<Kind, string> = { blob: 'Blob', ring: 'Blob ring', scatter: 'Blobs', wave: 'Waves', peak: 'Peaks' };
const DEFAULTS: BlobSettings = {
  kind: 'blob',
  seed: 7,
  fill: '#6A4366',
  second: null,
  lastSecond: '#E3A857',
  angle: 45,
  background: null,
  lastBackground: '#F6EFE6',
  complexity: 6,
  contrast: 50,
  size: 400,
  width: 1200,
  height: 320,
  layers: 3,
  amplitude: 40,
  frequency: 3,
  edge: 'bottom',
  rings: 4,
  count: 9,
  largest: 45,
  outline: false,
  source: 'colour',
};
const STAGE = 200;
/** Seeds shown in the strip at once. */
const STRIP = 6;

/** Whether the shape fills a box of its own width and height, rather than a square. */
const isWide = (kind: Kind) => kind === 'wave' || kind === 'peak' || kind === 'scatter';
const blobOf = (s: BlobSettings) => ({ seed: s.seed, complexity: s.complexity, contrast: s.contrast / 100, size: s.size });

/** The shape as it will land on the canvas: its size and its paths, back to front. */
function build(s: BlobSettings): { width: number; height: number; layers: ShapeLayer[] } {
  if (s.kind === 'blob') return { width: s.size, height: s.size, layers: [{ d: splinePath(blobSpline(blobOf(s)), true), opacity: 1 }] };
  const box = { seed: s.seed, width: s.width, height: s.height };
  const layers =
    s.kind === 'ring'
      ? ringPaths({ ...blobOf(s), rings: s.rings })
      : s.kind === 'scatter'
        ? scatterPaths({ ...box, count: s.count, largest: s.largest / 100, complexity: s.complexity, contrast: s.contrast / 100 })
        : (s.kind === 'wave' ? wavePaths : peakPaths)({ ...box, layers: s.layers, amplitude: s.amplitude, frequency: s.frequency, edge: s.edge });
  return { width: s.kind === 'ring' ? s.size : s.width, height: s.kind === 'ring' ? s.size : s.height, layers: s.second ? rampLayers(layers, s.fill, s.second) : layers };
}

function draw(s: BlobSettings, options: { strokeWidth?: number; shown?: boolean; picture?: string } = {}): string {
  if (s.kind === 'blob' && options.picture) return pictureSvg(s.size, blobSpline(blobOf(s)), options.picture);
  const shape = build(s);
  return shapeSvg(shape.width, shape.height, shape.layers, {
    fill: s.fill,
    outline: !(s.kind === 'wave' || s.kind === 'peak') && s.outline,
    strokeWidth: options.strokeWidth ?? 2,
    gradientTo: s.kind === 'blob' && s.second ? s.second : undefined,
    angle: s.angle,
    // The frame on the canvas brings the background and cuts off the edges. A drawing on its own needs both itself.
    background: options.shown && isWide(s.kind) && s.background ? s.background : undefined,
    clip: options.shown && s.kind === 'scatter',
  });
}

export function Blobs() {
  const toast = useToast();
  const selection = useSelection();
  const [stored, setS] = useStored<BlobSettings>('blobs.settings', DEFAULTS);
  // Settings saved by an earlier version lack the newer fields.
  const s = useMemo(() => ({ ...DEFAULTS, ...stored }), [stored]);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (next: Partial<BlobSettings>) => setS({ ...s, ...next });
  const wide = isWide(s.kind);
  const asPicture = s.kind === 'blob' && s.source === 'picture';
  const url = asPicture && picture ? picture.url : '';

  const svg = useMemo(() => draw(s, { shown: true, picture: url }), [s, url]);
  // The strip holds still while you pick from it: it shows the block of six seeds the current one belongs to.
  const strip = useMemo(() => {
    const first = s.seed - ((s.seed - 1) % STRIP);
    return Array.from({ length: STRIP }, (_, i) => {
      const seed = clampSeed(first + i);
      // A thumbnail is about a tenth of the size, so an outline needs a heavier line to show at all.
      const small = draw({ ...s, seed }, { strokeWidth: (wide ? s.height : s.size) / 40, shown: true, picture: url });
      // Waves and peaks fill their cell from their own edge and are cropped at the sides.
      const keep = s.kind === 'scatter' ? 'xMidYMid' : s.edge === 'top' ? 'xMidYMin' : 'xMidYMax';
      return { seed, svg: wide ? fluidSvg(small, 44).replace('<svg ', `<svg preserveAspectRatio="${keep} slice" `) : fluidSvg(small, 36) };
    });
  }, [s, url]);

  const work = <T,>(job: Promise<T>, done: (result: T) => void) => {
    setBusy(true);
    job.then(
      (result) => {
        setBusy(false);
        done(result);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };
  const pick = (next: Picture) => {
    if (picture) URL.revokeObjectURL(picture.url);
    setPicture(next);
  };
  const insert = () =>
    work(
      client.call('blobs.insert', {
        svg: draw(s),
        name: NAMES[s.kind],
        // A scatter runs over its edges, and a background needs something to sit on, so both come in a frame.
        frame: s.kind === 'scatter' || (wide && s.background) ? { background: s.background } : null,
        picture: asPicture && picture ? { hash: picture.hash, bytes: picture.hash ? null : picture.bytes } : null,
      }),
      (res) => toast(`Inserted ${pluralize(res.layers, 'vector')}`),
    );

  const size = wide ? `${s.width} × ${s.height}` : `${s.size} × ${s.size}`;
  const action = {
    blob: 'Insert blob',
    ring: `Insert ${pluralize(s.rings, 'ring')}`,
    scatter: `Insert ${pluralize(s.count, 'blob')}`,
    wave: `Insert ${pluralize(s.layers, 'wave')}`,
    peak: `Insert ${pluralize(s.layers, 'layer')}`,
  }[s.kind];
  const preset = `${s.width}x${s.height}`;
  const layered = s.kind === 'wave' || s.kind === 'peak';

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
        <div class={wide ? 'draw-shapes is-wide' : 'draw-shapes'}>
          <Cells columns={wide ? 3 : STRIP}>
            {strip.map((item) => (
              <Cell key={item.seed} selected={item.seed === s.seed} title={`Seed ${item.seed}`} onClick={() => patch({ seed: item.seed })}>
                <span dangerouslySetInnerHTML={{ __html: item.svg }} />
              </Cell>
            ))}
          </Cells>
        </div>
        {s.kind === 'blob' && <Segmented label="Fill" value={s.source} options={SOURCES} onChange={(source) => patch({ source })} />}
        {asPicture && (
          <>
            {picture && (
              <Card>
                <Row compact lead={<Thumb src={picture.url} size={28} />} title={picture.name} sub={`${picture.w} × ${picture.h}`} />
              </Card>
            )}
            <Button block icon="image" disabled={busy || selection.count === 0} onClick={() => work(client.call('blobs.picture'), (found) => pick({ ...found, url: pictureUrl(found.bytes) }))}>
              {selection.count === 0 ? 'Select a layer to use its image' : `Use the image in ${selectionLabel(selection)}`}
            </Button>
            <DropZone accept="image/*" title={picture ? 'Drop another image' : 'Drop an image here'} hint="PNG, JPG, GIF or WebP" onFiles={(files) => work(readPicture(files[0]), pick)} />
          </>
        )}
        <div class="draw-props">
          {layered && (
            <>
              <Slider label={s.kind === 'wave' ? 'Waves' : 'Layers'} value={s.layers} min={1} max={5} onInput={(layers) => patch({ layers })} />
              <Slider label={s.kind === 'wave' ? 'Crests' : 'Summits'} value={s.frequency} min={1} max={10} onInput={(frequency) => patch({ frequency })} />
              <Slider
                label={s.kind === 'wave' ? 'Crest height' : 'Summit height'}
                value={s.amplitude}
                min={4}
                max={Math.max(8, Math.round(s.height / 2))}
                suffix=" px"
                onInput={(amplitude) => patch({ amplitude })}
              />
              <Segmented label="Filled to" value={s.edge} options={EDGES} onChange={(edge) => patch({ edge })} />
            </>
          )}
          {!layered && (
            <>
              {s.kind === 'ring' && <Slider label="Rings" value={s.rings} min={2} max={8} onInput={(rings) => patch({ rings })} />}
              {s.kind === 'scatter' && (
                <>
                  <Slider label="Blobs" value={s.count} min={2} max={24} onInput={(count) => patch({ count })} />
                  <Slider label="Largest" value={s.largest} min={10} max={100} suffix="%" onInput={(largest) => patch({ largest })} />
                </>
              )}
              <Slider label="Points" value={s.complexity} min={3} max={14} onInput={(complexity) => patch({ complexity })} />
              <Slider label="Contrast" value={s.contrast} min={0} max={100} suffix="%" onInput={(contrast) => patch({ contrast })} />
            </>
          )}
          {!asPicture && (
            <>
              <Colour label={s.second && s.kind !== 'blob' ? 'Front colour' : 'Colour'} value={s.fill} onChange={(fill) => patch({ fill })} />
              <OptionalColour
                label={s.kind === 'blob' ? 'Gradient to' : 'Back colour'}
                value={s.second}
                off={s.kind === 'blob' ? 'One colour' : s.kind === 'scatter' ? 'See-through blobs' : 'Fades toward the back'}
                onChange={(second) => patch({ second, lastSecond: second })}
                onToggle={(on) => patch({ second: on ? s.lastSecond : null })}
              />
              {s.kind === 'blob' && s.second && !s.outline && <Slider label="Direction" value={s.angle} min={0} max={360} suffix="°" onInput={(angle) => patch({ angle })} />}
              {!layered && <Toggle label={s.kind === 'blob' ? 'Outline instead of a fill' : 'Outlines instead of fills'} checked={s.outline} onChange={(outline) => patch({ outline })} />}
            </>
          )}
          {wide && (
            <OptionalColour
              label="Background"
              value={s.background}
              off="Clear"
              onChange={(background) => patch({ background, lastBackground: background })}
              onToggle={(on) => patch({ background: on ? s.lastBackground : null })}
            />
          )}
          {wide && (
            <Select
              label="Made for"
              value={SIZES.some((o) => o.value === preset) ? preset : ''}
              placeholder="Your own size"
              options={SIZES}
              onChange={(value) => {
                const [width, height] = value.split('x').map(Number);
                // Keep the crests in proportion, so a wave still looks the same on the new size.
                patch({ width, height, amplitude: Math.max(4, Math.round((s.amplitude * height) / s.height)) });
              }}
            />
          )}
          <PropertyRow label="Size">
            {wide ? (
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
        <span class="k-muted">The same seed and settings always draw the same shape.</span>
      </Body>
      <Footer meta={size}>
        {!asPicture && (
          <Button
            onClick={() => {
              if (copyText(draw(s, { shown: true }))) toast('SVG copied');
              else toast('Could not copy to the clipboard', true);
            }}
          >
            Copy SVG
          </Button>
        )}
        <Button variant="primary" disabled={busy || (asPicture && !picture)} onClick={insert}>
          {action}
        </Button>
      </Footer>
    </>
  );
}
