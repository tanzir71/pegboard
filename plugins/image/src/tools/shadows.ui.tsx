// Shadows, UI side: the selected layer casting its shadow under a light that can be dragged, presets as small cards, then
// the sliders. A stack of shadows is applied to the selection, saved as a style or copied as CSS; a long shadow is drawn as a layer.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, CodeBlock, Field, Footer, IconButton, SectionHeader, Segmented, Select, Slider, Stage, Toggle, copyText, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour } from '../components/Colour';
import { LightHandle } from '../components/LightHandle';
import { PresetPicker } from '../components/PresetPicker';
import { cover, errorText, pixelsAt } from '../components/canvas';
import { useShown } from '../components/sample';
import { DEFAULT_LONG, MAX_LENGTH, cleanLong, fadeLine, fall, outlines, sweep, toPath, type LongSettings } from '../lib/long-shadow';
import { DEFAULT_SHADOW, buildShadows, cleanSettings, cssShadows, previewScale, shadowColour, tileScale, toCss, toEffects, type Easing, type ShadowSettings } from '../lib/shadows';
import { LONG_PRESETS, SHADOW_PRESETS, groundFor, longPresetOf, shadowPresetOf } from '../presets/shadows';
import type { ShadowShape } from './shadows.main';

const EASINGS: ReadonlyArray<Option<Easing>> = [
  { value: 'linear', label: 'Linear' },
  { value: 'in', label: 'Ease in' },
  { value: 'out', label: 'Ease out' },
  { value: 'inout', label: 'Ease in and out' },
  { value: 'even', label: 'Even, for solid blocks' },
];
const MODES: ReadonlyArray<Option<'replace' | 'add'>> = [
  { value: 'replace', label: 'Replace shadows' },
  { value: 'add', label: 'Add to existing' },
];
/** Space around the sample card, in px. Bigger shadows are shown smaller so they fit. */
const PREVIEW_ROOM = 46;

const KINDS: ReadonlyArray<Option<'stack' | 'long'>> = [
  { value: 'stack', label: 'Layered' },
  { value: 'long', label: 'Long shadow' },
];
/** The stage: its height, and its width in a panel of 360 px. */
const STAGE = 176;
const STAGE_WIDTH = 336;
/** What casts the long shadow while nothing is selected: a card with round corners. */
const CARD: ShadowShape = { name: '', width: 248, height: 156, path: 'M 16 0 L 232 0 C 240.8 0 248 7.2 248 16 L 248 140 C 248 148.8 240.8 156 232 156 L 16 156 C 7.2 156 0 148.8 0 140 L 0 16 C 0 7.2 7.2 0 16 0 Z' };

interface Stored {
  settings: ShadowSettings;
  mode: 'replace' | 'add';
  saveStyle: boolean;
  styleName: string;
  /** A stack of shadow effects, or one long shadow drawn as a layer. */
  kind?: 'stack' | 'long';
  long?: LongSettings;
}
const DEFAULTS: Stored = { settings: DEFAULT_SHADOW, mode: 'replace', saveStyle: false, styleName: 'Shadow / Soft' };

/** A long shadow and the shape that casts it, drawn to fit a box. The picture fills the shape. */
function LongPicture(props: { shape: ShadowShape; settings: LongSettings; width: number; height: number; room: [number, number]; picture?: string }) {
  const { shape, settings, width, height, room, picture } = props;
  const drawn = useMemo(() => {
    const outline = outlines(shape.path);
    const push = fall(settings);
    return { swept: toPath(sweep(outline, push.x, push.y)), line: fadeLine(outline, push.x, push.y) };
  }, [shape, settings]);
  const id = useMemo(() => `long-${Math.random().toString(36).slice(2)}`, []);
  const scale = Math.min(room[0] / shape.width, room[1] / shape.height);
  return (
    <svg class="image-long" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <defs>
        <linearGradient id={`${id}-fade`} gradientUnits="userSpaceOnUse" x1={drawn.line.from.x} y1={drawn.line.from.y} x2={drawn.line.to.x} y2={drawn.line.to.y}>
          <stop offset="0" stop-color={settings.color} />
          <stop offset="1" stop-color={settings.color} stop-opacity="0" />
        </linearGradient>
        <clipPath id={`${id}-shape`}>
          <path d={shape.path} clip-rule="evenodd" />
        </clipPath>
      </defs>
      <g transform={`translate(${(width - shape.width * scale) / 2} ${(height - shape.height * scale) / 2}) scale(${scale})`}>
        <path d={drawn.swept} fill={settings.fade ? `url(#${id}-fade)` : settings.color} opacity={settings.opacity / 100} />
        {picture ? <image href={picture} width={shape.width} height={shape.height} preserveAspectRatio="xMidYMid slice" clip-path={`url(#${id}-shape)`} /> : <path class="image-long-shape" d={shape.path} fill-rule="evenodd" />}
      </g>
    </svg>
  );
}

export function Shadows() {
  const toast = useToast();
  const selection = useSelection();
  const [stored, setStored] = useStored<Stored>('shadows.settings', DEFAULTS);
  const state = useMemo<Stored>(() => {
    const v = stored && typeof stored === 'object' ? stored : DEFAULTS;
    return { settings: cleanSettings(v.settings), mode: v.mode === 'add' ? 'add' : 'replace', saveStyle: v.saveStyle === true, styleName: typeof v.styleName === 'string' ? v.styleName : DEFAULTS.styleName, kind: v.kind === 'long' ? 'long' : 'stack', long: cleanLong(v.long) };
  }, [stored]);
  const [busy, setBusy] = useState(false);

  const { settings } = state;
  const layers = useMemo(() => buildShadows(settings), [settings]);
  const css = toCss(layers, settings.color);
  const scale = previewScale(settings, PREVIEW_ROOM);
  const ground = groundFor(settings);
  // The selected layer casts the shadow itself. An inner shadow falls on the card, so there the card stays plain.
  const shown = useShown();
  const cardRef = useRef<HTMLCanvasElement>(null);
  const pictured = shown !== null && shown.name !== '' && !settings.inner && !ground.card;
  useEffect(() => {
    if (pictured && shown && cardRef.current) cover(cardRef.current, shown.canvas);
  }, [pictured, shown]);
  // The layer's own outline casts the long shadow.
  const isLong = state.kind === 'long';
  const long = state.long || DEFAULT_LONG;
  const [shape, setShape] = useState<ShadowShape | null>(null);
  useEffect(() => {
    let alive = true;
    if (isLong) {
      client.call('shadows.shape').then(
        (found) => alive && setShape(found),
        () => alive && setShape(null),
      );
    }
    return () => {
      alive = false;
    };
  }, [isLong, selection]);
  const picture = useMemo(() => {
    if (!isLong || !shown) return '';
    const { width, height } = shape || CARD;
    const small = document.createElement('canvas');
    const fit = Math.min(1, 400 / Math.max(width, height));
    small.width = Math.max(1, Math.round(width * fit));
    small.height = Math.max(1, Math.round(height * fit));
    cover(small, shown.canvas);
    return small.toDataURL('image/png');
  }, [isLong, shown ? shown.canvas : null, shape]);
  const changeLong = (patch: Partial<LongSettings>) => setStored({ ...state, long: { ...long, ...patch } });
  // A shadow colour that belongs to the layer: its strongest colour, made dark.
  const own = useMemo(() => (shown && shown.name ? shadowColour(pixelsAt(shown.canvas, 64).data) : null), [shown ? shown.canvas : null, shown ? shown.name : '']);
  const ownButton = (value: string, onPick: (color: string) => void) =>
    own && shown ? <IconButton icon="pipette" label={`Take the colour from ${shown.name}`} active={own === value} onClick={() => onPick(own)} /> : null;
  const styleName = state.styleName.trim();
  const wantsStyle = state.saveStyle && styleName !== '';

  const change = (patch: Partial<ShadowSettings>) => setStored({ ...state, settings: { ...settings, ...patch } });

  const apply = async () => {
    setBusy(true);
    try {
      const done = await client.call('shadows.apply', { effects: toEffects(layers, settings.color), mode: state.mode, styleName: wantsStyle ? styleName : '' });
      const parts: string[] = [];
      if (done.applied > 0) parts.push(`Shadow applied to ${pluralize(done.applied, 'layer')}`);
      if (done.style) parts.push(`style ${done.style} ${done.styleUpdated ? 'updated' : 'created'}`);
      if (done.skipped > 0) parts.push(`${done.skipped} skipped because ${done.skipped === 1 ? 'it' : 'they'} cannot have effects`);
      if (done.withoutSpread > 0) parts.push(`${pluralize(done.withoutSpread, 'layer')} ${done.withoutSpread === 1 ? 'shows' : 'show'} it without spread`);
      if (done.cut > 0) parts.push(`${pluralize(done.cut, 'layer')} had no room for all of it, Figma keeps 8 shadows`);
      const text = parts.join(', ');
      toast(text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Nothing was changed', done.applied === 0 && !done.style);
    } catch (e) {
      toast(errorText(e), true);
    }
    setBusy(false);
  };

  const applyLong = async () => {
    setBusy(true);
    try {
      const done = await client.call('shadows.long', { settings: long });
      const parts: string[] = [];
      if (done.applied > 0) parts.push(`Long shadow ${done.replaced === done.applied ? 'updated under' : 'added under'} ${pluralize(done.applied, 'layer')}`);
      if (done.skipped > 0) parts.push(`${done.skipped} skipped because nothing in ${done.skipped === 1 ? 'it' : 'them'} is filled`);
      if (done.hidden > 0) parts.push(`${done.hidden} skipped because Figma adds nothing inside an instance`);
      if (done.heavy > 0) parts.push(`${done.heavy} skipped because of too many corners`);
      toast(parts.join(', '), done.applied === 0);
    } catch (e) {
      toast(errorText(e), true);
    }
    setBusy(false);
  };

  const copyCss = () => {
    const copied = copyText(css);
    toast(copied ? 'CSS copied' : 'Could not copy. Select the code and copy it by hand.', !copied);
  };

  const cannotApply = selection.count === 0 && !wantsStyle;
  const action = selection.count > 0 ? `Apply to ${pluralize(selection.count, 'layer')}` : wantsStyle ? 'Save style' : 'Apply';

  const kinds = <Segmented value={isLong ? 'long' : 'stack'} options={KINDS} onChange={(kind) => setStored({ ...state, kind })} />;

  if (isLong) {
    return (
      <>
        <Body>
          <Stage height={STAGE} tag={`${long.length} px`}>
            <LongPicture shape={shape || CARD} settings={long} width={STAGE_WIDTH} height={STAGE} room={[116, 72]} picture={picture} />
            <LightHandle width={STAGE_WIDTH} height={STAGE} angle={long.angle} onInput={(angle) => changeLong({ angle })} />
          </Stage>
          {kinds}
          <PresetPicker
            key="long"
            noun="long shadows"
            presets={LONG_PRESETS}
            value={longPresetOf(long)}
            onPick={(preset) => setStored({ ...state, long: preset.settings })}
            picture={(preset) => (
              <span class="image-shadow-ground">
                <LongPicture shape={CARD} settings={preset.settings} width={76} height={56} room={[28, 18]} />
              </span>
            )}
          />
          <div class="image-group">
            <Slider label="Length" value={long.length} min={4} max={MAX_LENGTH} suffix=" px" onInput={(length) => changeLong({ length })} />
            <Slider label="Light angle" value={long.angle} min={0} max={359} suffix="°" onInput={(angle) => changeLong({ angle })} />
            <Slider label="Opacity" value={long.opacity} min={1} max={100} suffix="%" onInput={(opacity) => changeLong({ opacity })} />
          </div>
          <div class="k-line">
            <div class="k-grow">
              <Colour label="Colour" value={long.color} onInput={(color) => changeLong({ color })} />
            </div>
            {ownButton(long.color, (color) => changeLong({ color }))}
          </div>
          <Toggle label="Fade out" checked={long.fade} onChange={(fade) => changeLong({ fade })} />
          <span class="k-muted">Drawn as a vector layer under each layer, since an effect cannot be this long. Applying again replaces it.</span>
        </Body>
        <Footer meta={shape ? shape.name : 'Nothing selected'}>
          <Button variant="primary" disabled={busy || selection.count === 0} title={selection.count === 0 ? 'Select a layer' : undefined} onClick={applyLong}>
            {selection.count > 0 ? `Add to ${pluralize(selection.count, 'layer')}` : 'Add shadow'}
          </Button>
        </Footer>
      </>
    );
  }

  return (
    <>
      <Body>
        {/* The one place this plugin draws a shadow: it is the thing being designed. */}
        <Stage height={STAGE} background={ground.ground} tag={scale < 1 ? `At ${Math.round(scale * 100)}%` : undefined}>
          <div class="image-shadow-card" style={{ boxShadow: cssShadows(layers, settings.color, scale).join(', '), background: ground.card }}>
            {pictured && <canvas ref={cardRef} width={248} height={156} />}
          </div>
          <LightHandle width={STAGE_WIDTH} height={STAGE} angle={settings.angle} onInput={(angle) => change({ angle })} />
        </Stage>
        {kinds}

        <PresetPicker
          key="stack"
          noun="shadows"
          presets={SHADOW_PRESETS}
          value={shadowPresetOf(settings)}
          onPick={(preset) => setStored({ ...state, settings: preset.settings })}
          picture={(preset) => (
            <span class="image-shadow-ground" style={{ background: preset.ground }}>
              <span class="image-shadow-mini" style={{ boxShadow: cssShadows(buildShadows(preset.settings), preset.settings.color, tileScale(preset.settings)).join(', '), background: preset.card, borderColor: preset.ground && 'transparent' }} />
            </span>
          )}
        />

        <div class="image-group">
          <Slider label="Layers" value={settings.layers} min={1} max={8} onInput={(n) => change({ layers: n })} />
          <Slider label="Distance" value={settings.distance} min={0} max={200} suffix=" px" onInput={(distance) => change({ distance })} />
          <Slider label="Blur" value={settings.blur} min={0} max={200} suffix=" px" onInput={(blur) => change({ blur })} />
          <Slider label="Spread" value={settings.spread} min={-50} max={50} suffix=" px" onInput={(spread) => change({ spread })} />
          <Slider label="Opacity" value={settings.opacity} min={0} max={100} suffix="%" onInput={(opacity) => change({ opacity })} />
          <Slider label="Light angle" value={settings.angle} min={0} max={359} suffix="°" onInput={(angle) => change({ angle })} />
          <Slider label="Outline" value={settings.edge} min={0} max={100} suffix="%" onInput={(edge) => change({ edge })} />
          <Slider label="White side" value={settings.highlight} min={0} max={100} suffix="%" onInput={(highlight) => change({ highlight })} />
          {!settings.inner && <Slider label="Clay" value={settings.clay} min={0} max={100} suffix="%" onInput={(clay) => change({ clay })} />}
        </div>
        <div class="k-line">
          <div class="k-grow">
            <Colour label="Colour" value={settings.color} onInput={(color) => change({ color })} />
          </div>
          {ownButton(settings.color, (color) => change({ color }))}
        </div>
        <Select label="Falloff" value={settings.easing} options={EASINGS} onChange={(easing) => change({ easing })} />
        <Toggle label="Inner shadow" checked={settings.inner} onChange={(inner) => change({ inner })} />

        <div class="k-divider" />
        <Segmented label="On apply" value={state.mode} options={MODES} onChange={(mode) => setStored({ ...state, mode })} />
        <Toggle label="Also save as a local effect style" checked={state.saveStyle} onChange={(saveStyle) => setStored({ ...state, saveStyle })} />
        {state.saveStyle && <Field label="Style name" value={state.styleName} placeholder="Shadow / Soft" onInput={(name) => setStored({ ...state, styleName: name })} />}
        <span class="k-muted">
          {state.mode === 'replace' ? 'Swaps the drop and inner shadows on each layer and keeps its blurs.' : 'Keeps every effect already on the layer and adds these after them.'}
          {state.saveStyle ? ' A style with this name is updated if it exists.' : ''}
        </span>

        <div>
          <SectionHeader title="CSS">
            <IconButton icon="copy" label="Copy the CSS" onClick={copyCss} />
          </SectionHeader>
          <CodeBlock code={css} />
        </div>
      </Body>
      <Footer meta={`${pluralize(layers.length, 'shadow')} · ${settings.opacity}%`}>
        <Button variant="primary" disabled={busy || cannotApply} title={cannotApply ? 'Select a layer, or save as a style' : undefined} onClick={apply}>
          {action}
        </Button>
      </Footer>
    </>
  );
}
