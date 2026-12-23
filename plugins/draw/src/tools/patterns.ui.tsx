// Patterns, UI side: the chosen pattern at its real size, and under it either all of them to pick from or its settings.
// It goes on the canvas as a pattern fill, an image fill, a frame of vectors or a component.
import { useMemo, useState } from 'preact/hooks';
import { Body, Button, Footer, IconButton, Notice, NumberField, PropertyRow, SectionHeader, Segmented, Select, Slider, Stage, Tabs, copyText, safeName, saveFile, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { hexToRgb, luminance, pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour, OptionalColour } from '../components/Colour';
import { PatternGrid } from '../components/PatternGrid';
import { rasterise } from '../components/rasterise';
import { canBeClear, cssBackground, defaultsFor, fillSvg, patternOf, readSettings, tileSvg, type MeasureKey, type PatternOptions, type PatternSettings } from '../lib/patterns';
import { PALETTES } from '../lib/patterns/palettes';
import { fluidSvg } from '../lib/previews';
import { clampSeed } from '../lib/random';
import './patterns.css';

const STAGE = 152;
/** Figma does not take images with a longer side than this. */
const MAX_PIXELS = 4096;

const MEASURES: ReadonlyArray<{ key: MeasureKey; label: string }> = [
  { key: 'tile', label: 'Spacing' },
  { key: 'mark', label: 'Shape size' },
  { key: 'stroke', label: 'Thickness' },
  { key: 'gap', label: 'Gap' },
];
const SCALES: ReadonlyArray<Option<string>> = [
  { value: '1', label: '1x' },
  { value: '2', label: '2x' },
  { value: '4', label: '4x' },
];
const PLACES: ReadonlyArray<Option<PatternSettings['place']>> = [
  { value: 'fill', label: 'Pattern fill' },
  { value: 'image', label: 'Image fill' },
  { value: 'frame', label: 'Frame of vectors' },
  { value: 'component', label: 'Component' },
];
const TABS: ReadonlyArray<Option<'all' | 'settings'>> = [
  { value: 'all', label: 'Patterns' },
  { value: 'settings', label: 'Settings' },
];

export function Patterns() {
  const toast = useToast();
  const selection = useSelection();
  const [saved, save] = useStored<PatternSettings | null>('patterns.settings', null);
  const [tab, setTab] = useState<'all' | 'settings'>('all');
  const [busy, setBusy] = useState(false);
  const s = useMemo(() => readSettings(saved ?? { options: defaultsFor('moroccan-star') }), [saved]);
  const options = s.options;
  const def = patternOf(options.kind);
  const set = (next: Partial<PatternSettings>) => save({ ...s, ...next });
  const patch = (next: Partial<PatternOptions>) => set({ options: { ...options, ...next } });

  const preview = useMemo(() => fluidSvg(fillSvg(options, 336, STAGE, 6000).svg, STAGE), [options]);
  const tile = useMemo(() => tileSvg(options), [options]);
  const isFill = s.place === 'fill' || s.place === 'image';
  const drawing = useMemo(() => (isFill ? null : fillSvg(options, s.width, s.height)), [options, s.width, s.height, isFill]);
  const clear = tile.ground === null;
  // A clear pattern needs a ground its ink shows on, whatever theme the panel is in.
  const ink = hexToRgb(options.colors[1]);
  const ground = clear ? (ink && luminance(ink) > 0.4 ? ' is-dark' : ' is-light') : '';
  const name = `${def.label} pattern`;
  const angle = Math.round(tile.angle * 10) / 10;

  const fail = (err: Error) => {
    setBusy(false);
    toast(err.message, true);
  };
  const filled = (res: { applied: number; skipped: number; created: boolean }) => {
    setBusy(false);
    if (res.created) toast('Made a rectangle filled with the pattern');
    else if (res.applied === 0) toast('None of the selected layers can take a fill', true);
    else toast(`Filled ${pluralize(res.applied, 'layer')}${res.skipped > 0 ? `, ${res.skipped} skipped` : ''}`);
  };
  const place = () => {
    setBusy(true);
    if (drawing) {
      client
        .call('patterns.insert', { svg: drawing.inks, name, width: s.width, height: s.height, background: drawing.ground, names: drawing.names, component: s.place === 'component' })
        .then((res) => {
          setBusy(false);
          toast(`Inserted ${s.place === 'component' ? 'a component' : 'a frame'} with ${pluralize(res.marks, 'layer')}`);
        }, fail);
    } else if (s.place === 'fill') {
      client.call('patterns.fill', { tile: { svg: tile.inks, width: tile.w, height: tile.h, background: tile.ground, names: tile.names }, name, width: s.width, height: s.height }).then(filled, fail);
    } else {
      const scale = Math.min(s.scale, MAX_PIXELS / Math.max(tile.w, tile.h));
      rasterise(tile.svg, Math.max(1, Math.round(tile.w * scale)), Math.max(1, Math.round(tile.h * scale)))
        .then((bytes) => client.call('patterns.applyTile', { bytes, scale, name, width: s.width, height: s.height }))
        .then(filled, fail);
    }
  };
  const copy = (text: string, what: string) => (copyText(text) ? toast(`Copied ${what}`) : toast('Copying is blocked here. Save the SVG instead.', true));

  const turnedNote = Math.abs(tile.angle - options.rotation) > 0.05 ? ` A repeating tile turns to ${angle}° here, the nearest angle that fits.` : '';
  const note = drawing
    ? drawing.capped
      ? ''
      : `${pluralize(drawing.count, 'shape')} in ${pluralize(drawing.names.length, 'vector layer')}.`
    : `${s.place === 'fill' ? 'Repeats a tile from a frame called Pattern tiles. If you delete that frame, the fills go blank.' : 'Repeats one PNG tile.'}${turnedNote}`;

  return (
    <>
      <div class="pattern-top">
        <div class={`draw-stage is-bleed${ground}`}>
          <Stage svg={preview} height={STAGE} checker={clear} tag={def.label}>
            {def.seeded && (
              <span class="draw-corner">
                <IconButton icon="shuffle" label="Another one" onClick={() => patch({ seed: clampSeed(Math.random() * 99999) })} />
              </span>
            )}
          </Stage>
        </div>
      </div>
      <div class="pattern-bar">
        <Tabs value={tab} tabs={TABS} onChange={setTab} />
        <IconButton icon="copy" label="Copy the tile as SVG" onClick={() => copy(tile.svg, 'the tile as SVG')} />
        <IconButton icon="code" label="Copy as a CSS background" onClick={() => copy(cssBackground(options), 'a CSS background')} />
        <IconButton
          icon="download"
          label="Save the tile as an SVG file"
          onClick={() => {
            saveFile(`${safeName(def.label)}.svg`, tile.svg, 'image/svg+xml');
            toast('Saved the tile as SVG');
          }}
        />
      </div>
      <div class={tab === 'all' ? 'pattern-pane' : 'pattern-pane is-off'}>
        <Body>
          <PatternGrid value={options.kind} onPick={(kind) => kind !== options.kind && set({ options: defaultsFor(kind) })} />
        </Body>
      </div>
      {tab === 'settings' && (
        <Body>
          <div class="draw-props">
            <Slider label="Scale" value={options.zoom} min={25} max={400} step={5} suffix="%" onInput={(zoom) => patch({ zoom })} />
            {MEASURES.map(({ key, label }) => {
              const range = def.uses[key];
              return range && <Slider key={key} label={label} value={options[key]} min={range[1]} max={range[2]} step={range[3] ?? 1} suffix=" px" onInput={(v) => patch({ [key]: v })} />;
            })}
            <Slider label="Rotation" value={options.rotation} min={0} max={355} step={5} suffix="°" onInput={(rotation) => patch({ rotation })} />
            {def.seeded && (
              <PropertyRow label="Seed">
                <NumberField value={options.seed} min={1} max={99999} onInput={(seed) => patch({ seed })} />
              </PropertyRow>
            )}
          </div>
          <div class="draw-props">
            <SectionHeader title="Colours">
              <IconButton icon="shuffle" size="s" label="Swap the colours around" onClick={() => patch({ colors: options.colors.slice(1).concat(options.colors[0]) })} />
              <IconButton icon="refresh" size="s" label="Back to the pattern's own colours" onClick={() => patch({ colors: [...def.colors], clear: false })} />
            </SectionHeader>
            <div class="pattern-palettes">
              {PALETTES.map((p) => {
                const mine = p.colors.slice(0, options.colors.length);
                const on = mine.every((c, i) => c === options.colors[i]);
                return (
                  <button key={p.name} type="button" class={on ? 'is-selected' : undefined} title={p.name} aria-label={p.name} aria-pressed={on} onClick={() => patch({ colors: mine })}>
                    {mine.map((c) => (
                      <i key={c} style={{ background: c }} />
                    ))}
                  </button>
                );
              })}
            </div>
            {canBeClear(options) ? (
              <OptionalColour label="Background" value={options.clear ? null : options.colors[0]} off="Clear" onChange={(c) => patch({ colors: [c].concat(options.colors.slice(1)) })} onToggle={(on) => patch({ clear: !on })} />
            ) : (
              <Colour label="Background" value={options.colors[0]} onChange={(c) => patch({ colors: [c].concat(options.colors.slice(1)) })} />
            )}
            {options.colors.slice(1).map((c, i) => (
              <Colour key={i} label={options.colors.length === 2 ? 'Colour' : `Colour ${i + 1}`} value={c} onChange={(next) => patch({ colors: options.colors.map((old, k) => (k === i + 1 ? next : old)) })} />
            ))}
          </div>
          <div class="draw-props">
            <PropertyRow label={isFill ? 'New layer' : 'Frame'}>
              <NumberField value={s.width} min={8} max={8000} suffix="W" onInput={(width) => set({ width })} />
              <NumberField value={s.height} min={8} max={8000} suffix="H" onInput={(height) => set({ height })} />
            </PropertyRow>
            {s.place === 'image' && <Segmented label="Image detail" value={String(s.scale)} options={SCALES} onChange={(raw) => set({ scale: parseInt(raw, 10) })} />}
          </div>
        </Body>
      )}
      {drawing && drawing.capped ? (
        <div class="pattern-note">
          <Notice kind="warn">Too many shapes for {s.width} by {s.height}. Raise the scale, make the frame smaller, or use a fill.</Notice>
        </div>
      ) : (
        <p class="pattern-note k-muted">{note}</p>
      )}
      <Footer>
        <div class="pattern-place">
          <Select value={s.place} hint="How it goes on the canvas" options={PLACES} onChange={(next) => set({ place: next })} />
        </div>
        <Button variant="primary" disabled={busy || (drawing !== null && (drawing.capped || drawing.count === 0))} onClick={place}>
          {isFill ? (selection.count > 0 ? `Fill ${pluralize(selection.count, 'layer')}` : 'Fill a rectangle') : s.place === 'component' ? 'Insert component' : 'Insert frame'}
        </Button>
      </Footer>
    </>
  );
}
