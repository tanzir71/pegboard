// Shadows, UI side: a sample card casting the shadow, presets as small cards, then the sliders.
// The stack is applied to the selection, saved as a style, or copied as CSS.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, CodeBlock, Field, Footer, IconButton, SectionHeader, Segmented, Select, Slider, Stage, Toggle, copyText, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour } from '../components/Colour';
import { PresetPicker } from '../components/PresetPicker';
import { cover, errorText } from '../components/canvas';
import { useShown } from '../components/sample';
import { DEFAULT_SHADOW, buildShadows, cleanSettings, cssShadows, previewScale, tileScale, toCss, toEffects, type Easing, type ShadowSettings } from '../lib/shadows';
import { SHADOW_PRESETS, groundFor, shadowPresetOf } from '../presets/shadows';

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

interface Stored {
  settings: ShadowSettings;
  mode: 'replace' | 'add';
  saveStyle: boolean;
  styleName: string;
}
const DEFAULTS: Stored = { settings: DEFAULT_SHADOW, mode: 'replace', saveStyle: false, styleName: 'Shadow / Soft' };

export function Shadows() {
  const toast = useToast();
  const selection = useSelection();
  const [stored, setStored] = useStored<Stored>('shadows.settings', DEFAULTS);
  const state = useMemo<Stored>(() => {
    const v = stored && typeof stored === 'object' ? stored : DEFAULTS;
    return { settings: cleanSettings(v.settings), mode: v.mode === 'add' ? 'add' : 'replace', saveStyle: v.saveStyle === true, styleName: typeof v.styleName === 'string' ? v.styleName : DEFAULTS.styleName };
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
      if (done.withoutSpread > 0) parts.push(`${pluralize(done.withoutSpread, 'layer')} took it without spread`);
      const text = parts.join(', ');
      toast(text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Nothing was changed', done.applied === 0 && !done.style);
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

  return (
    <>
      <Body>
        {/* The one place this plugin draws a shadow: it is the thing being designed. */}
        <Stage height={176} background={ground.ground} tag={scale < 1 ? `Shown at ${Math.round(scale * 100)}%` : undefined}>
          <div class="image-shadow-card" style={{ boxShadow: cssShadows(layers, settings.color, scale).join(', '), background: ground.card }}>
            {pictured && <canvas ref={cardRef} width={248} height={156} />}
          </div>
        </Stage>

        <PresetPicker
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
        </div>
        <Colour label="Colour" value={settings.color} onInput={(color) => change({ color })} />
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
