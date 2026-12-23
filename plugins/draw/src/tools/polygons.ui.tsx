// Polygon backgrounds, UI side: the whole frame at the top, and under it the ready-made ones or the settings.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, DropZone, Footer, IconButton, Notice, NumberField, PropertyRow, Row, SectionHeader, Segmented, Select, Slider, Stage, Tabs, Thumb, bytesToCanvas, copyText, safeName, saveFile, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { num, pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour, OptionalColour } from '../components/Colour';
import { pictureUrl, readPicture } from '../components/pictureFile';
import { PolygonGrid } from '../components/PolygonGrid';
import { PolygonStage, polygonPng } from '../components/PolygonStage';
import { RampEditor } from '../components/RampEditor';
import { MANY_SHAPES, MAX_COLORS, MIN_COLORS, MOST_SHAPES, drawPolygons, polygonSvg, readPolygons, type ColourSource, type Picture, type Place, type PointKind, type PolygonOptions, type PolygonSettings, type ShapeKind } from '../lib/polygons';
import { edgesOf } from '../lib/polygons/picture';
import { FRAME_SIZES, POLYGON_PRESETS, presetFor } from '../lib/polygons/presets';
import { clampSeed } from '../lib/random';
import './patterns.css';
import './polygons.css';

const STAGE = { width: 336, height: 168 };
/** Colours and outlines are read from a picture no larger than this. */
const READ_SIDE = 480;
/** Figma does not take images with a longer side than this. */
const MAX_PIXELS = 4096;

const TABS: ReadonlyArray<Option<'presets' | 'settings'>> = [
  { value: 'presets', label: 'Presets' },
  { value: 'settings', label: 'Settings' },
];
const SHAPES: ReadonlyArray<Option<ShapeKind>> = [
  { value: 'triangles', label: 'Triangles' },
  { value: 'cells', label: 'Voronoi' },
  { value: 'grid', label: 'Grid' },
];
const POINTS: ReadonlyArray<Option<PointKind>> = [
  { value: 'jitter', label: 'Jittered grid' },
  { value: 'even', label: 'Even spacing (Poisson disc)' },
  { value: 'random', label: 'Random' },
  { value: 'rings', label: 'Rings' },
  { value: 'edges', label: 'Along the edges of an image' },
];
const SOURCES: ReadonlyArray<Option<ColourSource>> = [
  { value: 'gradient', label: 'Gradient' },
  { value: 'single', label: 'One colour' },
  { value: 'picture', label: 'Image' },
];
const RAMPS: ReadonlyArray<Option<'linear' | 'radial'>> = [
  { value: 'linear', label: 'Linear' },
  { value: 'radial', label: 'Radial' },
];
const PLACES: ReadonlyArray<Option<Place>> = [
  { value: 'vectors', label: 'Frame of vectors' },
  { value: 'image', label: 'One image' },
  { value: 'fill', label: 'Image fill' },
];
/** The gradients of the presets, for recolouring without changing anything else. */
const GRADIENTS = POLYGON_PRESETS.filter((p) => p.options.colors && p.options.source !== 'single').slice(0, 32);

interface Chosen extends Picture {
  name: string;
  w: number;
  h: number;
  url: string;
}

/** Everything the drawing needs from a picture, read once when it is chosen. */
async function readChosen(found: { name: string; w: number; h: number; bytes: Uint8Array }): Promise<Chosen> {
  const full = await bytesToCanvas(found.bytes);
  const scale = Math.min(1, READ_SIDE / Math.max(full.width, full.height));
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(full.width * scale));
  small.height = Math.max(1, Math.round(full.height * scale));
  const ctx = small.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser could not read the image.');
  ctx.drawImage(full, 0, 0, small.width, small.height);
  const pixels = { w: small.width, h: small.height, data: ctx.getImageData(0, 0, small.width, small.height).data };
  return { name: found.name, w: found.w, h: found.h, url: pictureUrl(found.bytes), pixels, edges: edgesOf(pixels) };
}

export function Polygons() {
  const toast = useToast();
  const selection = useSelection();
  const [saved, save] = useStored<PolygonSettings | null>('polygons.settings', null);
  const [tab, setTab] = useState<'presets' | 'settings'>('presets');
  const [busy, setBusy] = useState(false);
  const [picture, setPicture] = useState<Chosen | null>(null);
  const s = useMemo(() => readPolygons(saved ?? { preset: 'lagoon' }), [saved]);
  const o = s.options;
  const set = (next: Partial<PolygonSettings>) => save({ ...s, ...next });
  const patch = (next: Partial<PolygonOptions>) => set({ options: { ...o, ...next }, preset: '' });
  // Moving to another seed keeps the preset, so its mark stays in the list.
  const shuffle = () => set({ options: { ...o, seed: clampSeed(Math.random() * 99999) } });

  useEffect(() => () => void (picture && URL.revokeObjectURL(picture.url)), [picture]);

  const art = useMemo(() => drawPolygons(o, s.width, s.height, picture), [o, s.width, s.height, picture]);
  const byEdges = o.shape !== 'grid' && o.points === 'edges';
  const wantsPicture = o.source === 'picture' || byEdges;
  const hasCentre = (o.source === 'gradient' && o.ramp === 'radial') || (o.shape !== 'grid' && o.points === 'rings');
  const count = art.shapes.length;
  const label = POLYGON_PRESETS.filter((p) => p.id === s.preset)[0]?.label;
  const name = label ? `${label} background` : 'Polygon background';
  const size = FRAME_SIZES.filter((z) => z.w === s.width && z.h === s.height)[0]?.id ?? '';
  const pngScale = Math.min(2, MAX_PIXELS / Math.max(s.width, s.height));

  const fail = (err: Error) => {
    setBusy(false);
    toast(err.message, true);
  };
  const choose = (found: Promise<{ name: string; w: number; h: number; bytes: Uint8Array }>) => {
    setBusy(true);
    found.then(readChosen).then((next) => {
      setBusy(false);
      setPicture(next);
      // The frame takes the picture's shape, so nothing of it is cut off.
      const fit = Math.min(1, 4000 / Math.max(next.w, next.h));
      set({ width: Math.max(16, Math.round(next.w * fit)), height: Math.max(16, Math.round(next.h * fit)) });
    }, fail);
  };
  const resize = (width: number, height: number) => {
    // Cells and lines keep their share of the frame.
    const by = Math.sqrt((width * height) / (s.width * s.height));
    set({ width, height, options: { ...o, cell: Math.min(600, Math.max(12, Math.round(o.cell * by))), lineWidth: Math.min(20, Math.max(0.5, Math.round(o.lineWidth * by * 4) / 4)) } });
  };
  const place = () => {
    setBusy(true);
    if (s.place === 'vectors') {
      client.call('polygons.insert', { svg: polygonSvg(art, o), name, width: s.width, height: s.height, lines: art.lines.length > 0 }).then((res) => {
        setBusy(false);
        toast(`Inserted a frame with ${pluralize(res.shapes, 'vector')}`);
      }, fail);
      return;
    }
    polygonPng(art, o, pngScale)
      .then((bytes) => client.call('polygons.image', { bytes, name, width: s.width, height: s.height, fill: s.place === 'fill' }))
      .then((res) => {
        setBusy(false);
        if (res.created) toast('Inserted the background as one image');
        else if (res.applied === 0) toast('None of the selected layers can take a fill', true);
        else toast(`Filled ${pluralize(res.applied, 'layer')}${res.skipped > 0 ? `, ${res.skipped} skipped` : ''}`);
      }, fail);
  };

  const missing = wantsPicture && !picture;
  const tooMany = s.place === 'vectors' && count > MOST_SHAPES;
  const held = art.cell > o.cell ? ` Cells are held at ${art.cell} px on a frame this large.` : '';
  const note = missing
    ? 'Choose an image to draw from.'
    : s.place === 'vectors'
      ? `${num(count, 0)} vectors${art.lines.length > 0 ? ' and one layer of lines' : ''}.${held}`
      : `One PNG of ${Math.round(s.width * pngScale)} × ${Math.round(s.height * pngScale)} px.${held}`;

  return (
    <>
      <div class="pattern-top">
        <Stage height={STAGE.height}>
          <PolygonStage art={art} options={o} width={STAGE.width} height={STAGE.height} onCentre={hasCentre ? (cx, cy) => patch({ cx, cy }) : undefined} />
          <span class="draw-corner">
            <IconButton icon="shuffle" label="Shuffle the shapes" onClick={shuffle} />
          </span>
        </Stage>
      </div>
      <div class="pattern-bar">
        <Tabs value={tab} tabs={TABS} onChange={setTab} />
        <IconButton icon="copy" label="Copy as SVG" disabled={missing} onClick={() => (copyText(polygonSvg(art, o)) ? toast('Copied the background as SVG') : toast('Copying is blocked here. Save the SVG instead.', true))} />
        <IconButton
          icon="download"
          label="Save as an SVG file"
          disabled={missing}
          onClick={() => {
            saveFile(`${safeName(name)}.svg`, polygonSvg(art, o), 'image/svg+xml');
            toast('Saved the background as SVG');
          }}
        />
      </div>
      <div class={tab === 'presets' ? 'pattern-pane' : 'pattern-pane is-off'}>
        <Body>
          <PolygonGrid value={s.preset} onPick={(p) => set({ options: presetFor(p, s.width, s.height), preset: p.id })} />
        </Body>
      </div>
      {tab === 'settings' && (
        <Body>
          <div class="draw-props">
            <Segmented label="Shape" value={o.shape} options={SHAPES} onChange={(shape) => patch({ shape })} />
            {o.shape !== 'grid' && <Select label="Points" value={o.points} options={POINTS} onChange={(points) => patch({ points })} />}
            <Slider label="Cell size" value={o.cell} min={12} max={600} step={2} suffix=" px" onInput={(cell) => patch({ cell })} />
            <Slider label="Variance" value={o.variance} min={0} max={100} suffix="%" onInput={(variance) => patch({ variance })} />
            <PropertyRow label="Seed">
              <NumberField value={o.seed} min={1} max={99999} onInput={(seed) => patch({ seed })} />
            </PropertyRow>
            {hasCentre && (
              <PropertyRow label="Centre">
                <NumberField value={o.cx} min={0} max={100} suffix="% X" onInput={(cx) => patch({ cx })} />
                <NumberField value={o.cy} min={0} max={100} suffix="% Y" onInput={(cy) => patch({ cy })} />
              </PropertyRow>
            )}
          </div>
          {wantsPicture && (
            <div class="poly-picture">
              {picture && <Row compact lead={<Thumb src={picture.url} size={28} />} title={picture.name} sub={`${num(picture.w, 0)} × ${num(picture.h, 0)}`} />}
              <Button block icon="image" disabled={busy || selection.count === 0} onClick={() => choose(client.call('polygons.picture'))}>
                {selection.count > 0 ? 'Use the selected layer' : 'Select a layer to use it'}
              </Button>
              <DropZone accept="image/*" title={picture ? 'Drop another image' : 'Drop an image here'} hint="PNG, JPG, GIF or WebP" onFiles={(files) => choose(readPicture(files[0]).then((p) => (URL.revokeObjectURL(p.url), p)))} />
            </div>
          )}
          <div class="draw-props">
            <SectionHeader title="Colour">{o.source === 'gradient' && <IconButton icon="arrow-left-right" size="s" label="Reverse the gradient" onClick={() => patch({ colors: o.colors.slice().reverse() })} />}</SectionHeader>
            <Segmented label="From" value={o.source} options={SOURCES} onChange={(source) => patch({ source })} />
            {o.source === 'gradient' && (
              <>
                <div class="pattern-palettes">
                  {GRADIENTS.map((p) => {
                    const colors = p.options.colors as string[];
                    const on = colors.join() === o.colors.join();
                    return (
                      <button key={p.id} type="button" class={on ? 'is-selected' : undefined} title={p.label} aria-label={p.label} aria-pressed={on} onClick={() => patch({ colors: colors.slice() })}>
                        {colors.map((c, i) => (
                          <i key={i} style={{ background: c }} />
                        ))}
                      </button>
                    );
                  })}
                </div>
                <RampEditor colors={o.colors} min={MIN_COLORS} max={MAX_COLORS} onChange={(colors) => patch({ colors })} />
                <Segmented label="Gradient" value={o.ramp} options={RAMPS} onChange={(ramp) => patch({ ramp })} />
                {o.ramp === 'linear' && <Slider label="Angle" value={o.angle} min={0} max={360} step={5} suffix="°" onInput={(angle) => patch({ angle })} />}
                <Slider label="Mix" value={o.scatter} min={0} max={100} suffix="%" onInput={(scatter) => patch({ scatter })} />
              </>
            )}
            {o.source === 'single' && <Colour label="Colour" value={o.base} onChange={(base) => patch({ base })} />}
            <Slider label="Light and shade" value={o.relief} min={0} max={100} suffix="%" onInput={(relief) => patch({ relief })} />
            {o.relief > 0 && <Slider label="Light from" value={o.light} min={0} max={360} step={5} suffix="°" onInput={(light) => patch({ light })} />}
          </div>
          <div class="draw-props">
            <OptionalColour label="Lines" value={o.lines ? o.lineColor : null} off="None" onChange={(lineColor) => patch({ lineColor })} onToggle={(lines) => patch({ lines })} />
            {o.lines && <Slider label="Line width" value={o.lineWidth} min={0.25} max={20} step={0.25} suffix=" px" onInput={(lineWidth) => patch({ lineWidth })} />}
          </div>
          <div class="draw-props">
            <Select
              label="Size"
              value={size}
              placeholder="Custom"
              options={FRAME_SIZES.map((z) => ({ value: z.id, label: z.label }))}
              onChange={(id) => {
                const z = FRAME_SIZES.filter((one) => one.id === id)[0];
                if (z) resize(z.w, z.h);
              }}
            />
            <PropertyRow label="Frame">
              <NumberField value={s.width} min={16} max={8000} suffix="W" onInput={(width) => set({ width })} />
              <NumberField value={s.height} min={16} max={8000} suffix="H" onInput={(height) => set({ height })} />
              <IconButton
                icon="frame"
                size="s"
                label="Use the selected layer's size"
                disabled={selection.count === 0}
                onClick={() => client.call('polygons.size').then((z) => resize(Math.min(8000, Math.max(16, Math.round(z.w))), Math.min(8000, Math.max(16, Math.round(z.h)))), fail)}
              />
            </PropertyRow>
          </div>
        </Body>
      )}
      {!missing && s.place === 'vectors' && count > MANY_SHAPES ? (
        <div class="pattern-note">
          <Notice kind="warn">
            {num(count, 0)} vectors {tooMany ? 'are too many for one frame' : 'will be slow to edit'}. Raise the cell size, or insert one image.
          </Notice>
        </div>
      ) : (
        <p class="pattern-note k-muted">{note}</p>
      )}
      <Footer>
        <div class="pattern-place">
          <Select value={s.place} hint="How it goes on the canvas" options={PLACES} onChange={(next) => set({ place: next })} />
        </div>
        <Button variant="primary" disabled={busy || missing || tooMany || count === 0 || (s.place === 'fill' && selection.count === 0)} onClick={place}>
          {s.place === 'vectors' ? 'Insert frame' : s.place === 'image' ? 'Insert image' : selection.count > 0 ? `Fill ${pluralize(selection.count, 'layer')}` : 'Select a layer'}
        </Button>
      </Footer>
    </>
  );
}
