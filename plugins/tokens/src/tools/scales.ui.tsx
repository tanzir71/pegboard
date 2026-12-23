// Scales, UI side: a live preview of colour ramps, a type scale, a spacing scale or a set of shadows, then one button to
// write it as variables, as styles, or as both. "From variables" makes styles out of variables the file already has.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Checkbox, Chips, ColorField, Empty, Field, Footer, IconButton, Notice, NumberField, PropertyRow, Row, SectionHeader, Segmented, Select, Slider, Stage, Swatch, Tabs, TilePicker, Toggle, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { num, pluralize, rgbToHex, type RGB } from '@ofp/shared';
import { client } from '../client';
import { CollectionPicker, firstPick, targetOf, type Picked } from '../components/CollectionPicker';
import { Problems } from '../components/Problems';
import { More, SpecLead, specBinds, specText } from '../components/vars';
import { parseColor } from '../lib/colorparse';
import { elevationScale, SHADOW_LOOKS, type ElevationLevel, type ShadowLook } from '../lib/elevation';
import { stylesFromVariables } from '../lib/fromvars';
import { closeToBrand, HARMONIES, harmonyColors, statusColors, tintedNeutral, uniqueNames, type Harmony, type NamedColor } from '../lib/harmony';
import type { CollectionSummary } from '../lib/model';
import { colorRamp, DEFAULT_RAMP, hueName, lineHeightFor, spacingScale, typeScale, TYPE_RATIOS, type RampCurve, type RampStep, type ScaleStep } from '../lib/scales';
import { shadowCss, type StyleKind, type StyleNames, type StyleSpec } from '../lib/stylespec';
import type { VarFile } from '../lib/vars';
import type { ScaleVariable } from './scales.main';
import type { ApplyResult } from './shared.main';
import type { StyleResult } from './styles.write';

type Kind = 'color' | 'type' | 'spacing' | 'shadow' | 'styles';
type Make = 'variables' | 'both' | 'styles';
type RatioKey = keyof typeof TYPE_RATIOS | 'custom';
type Series = 'linear' | 'geometric';

const KINDS: ReadonlyArray<Option<Kind>> = [
  { value: 'color', label: 'Colour' },
  { value: 'type', label: 'Type' },
  { value: 'spacing', label: 'Spacing' },
  { value: 'shadow', label: 'Shadow' },
  { value: 'styles', label: 'From variables' },
];
const MAKES: ReadonlyArray<Option<Make>> = [
  { value: 'variables', label: 'Variables' },
  { value: 'both', label: 'Both' },
  { value: 'styles', label: 'Styles' },
];
/** Short enough for a tile. The full word is in the lib. */
const HARMONY_LABEL: Partial<Record<Harmony, string>> = { single: 'One colour', mono: 'Mono', complementary: 'Opposite', split: 'Split' };
const WEIGHTS: ReadonlyArray<Option<string>> = [
  { value: '400', label: 'Regular' },
  { value: '500', label: 'Medium' },
  { value: '600', label: 'Semi Bold' },
  { value: '700', label: 'Bold' },
];
const MOST = 8;
const CURVES: ReadonlyArray<Option<RampCurve>> = [
  { value: 'even', label: 'Even' },
  { value: 'soft', label: 'Soft ends' },
];
const RATIOS: ReadonlyArray<Option<RatioKey>> = [
  { value: 'minor-third', label: 'Minor third · 1.2' },
  { value: 'major-third', label: 'Major third · 1.25' },
  { value: 'perfect-fourth', label: 'Perfect fourth · 1.333' },
  { value: 'golden', label: 'Golden · 1.618' },
  { value: 'custom', label: 'Custom' },
];
const ROUNDING: ReadonlyArray<Option<string>> = [
  { value: '1', label: 'Whole pixels' },
  { value: '0.5', label: 'Half pixels' },
  { value: '4', label: '4 px grid' },
  { value: '0', label: 'No rounding' },
];
const SERIES: ReadonlyArray<Option<Series>> = [
  { value: 'linear', label: 'Linear' },
  { value: 'geometric', label: 'Geometric' },
];
const SAMPLE = 'Almost before we knew it';
/** Sizes above this are drawn at this size, so one huge step cannot push the rest out of view. */
const SAMPLE_CAP = 40;
/** As many whole words of the sample as the row has room for, so a large size is not cut through a letter. */
function sampleAt(size: number): string {
  const room = 225 / (Math.min(size, SAMPLE_CAP) * 0.52);
  const words = SAMPLE.split(' ');
  while (words.length > 1 && words.join(' ').length > room) words.pop();
  return words.join(' ');
}
const BAR_WIDTH = 232;

/** One colour of the palette. The base, the ones a harmony adds, your own, the grey and the status colours. */
interface Slot extends NamedColor {
  id: string;
  kind: 'base' | 'harmony' | 'own' | 'neutral' | 'status';
  ramp: RampStep[];
}

/** Every ramp as a strip, lightest on the left. The figure in a step is the contrast of the text it is written in. */
function Palette(props: { slots: Slot[]; selected: string; onSelect: (id: string) => void }) {
  const steps = props.slots.length > 0 ? props.slots[0].ramp : [];
  const n = { '--n': String(steps.length) };
  return (
    <div class="tokens-stage">
      <div class="tokens-strip-labels" style={n}>
        {steps.map((s) => (
          <span key={s.step}>{s.step}</span>
        ))}
      </div>
      {props.slots.map((slot) => (
        <button key={slot.id} type="button" class={slot.id === props.selected ? 'tokens-ramp is-selected' : 'tokens-ramp'} onClick={() => props.onSelect(slot.id)}>
          <span class="tokens-ramp-name">
            <span class="k-clip">{slot.name}</span>
            <span class="k-data">{rgbToHex(slot.color)}</span>
          </span>
          <span class="tokens-strip" style={n}>
            {slot.ramp.map((s) => {
              const white = s.onWhite >= s.onBlack;
              return (
                <span key={s.step} title={`${slot.name}/${s.step} · ${s.hex}\n${num(s.onWhite, 1)} on white, ${num(s.onBlack, 1)} on black`} style={{ background: s.hex, color: white ? '#ffffff' : '#000000' }}>
                  {num(white ? s.onWhite : s.onBlack, 1)}
                </span>
              );
            })}
          </span>
        </button>
      ))}
      <span class="k-muted">Figures show the contrast of the text they are written in.</span>
    </div>
  );
}

/** Every shadow on a white plate over light grey: on a dark surface a shadow cannot be seen. */
function ShadowPreview(props: { levels: ElevationLevel[] }) {
  return (
    <Stage height={props.levels.length > 4 ? 200 : 116} background="#EEF0F2">
      <div class="tokens-shadows" style={{ '--n': String(props.levels.length > 4 ? Math.ceil(props.levels.length / 2) : props.levels.length) }}>
        {props.levels.map((l) => (
          <span key={l.name} title={shadowCss(l.shadows)} style={{ boxShadow: shadowCss(l.shadows) }}>
            {l.name}
          </span>
        ))}
      </div>
    </Stage>
  );
}

/** Every size as real text, largest first. */
function TypePreview(props: { sizes: ScaleStep[]; font: string; weight: number; lineOf: (size: number) => number }) {
  return (
    <div class="tokens-stage">
      {props.sizes
        .slice()
        .reverse()
        .map((s) => (
          <div key={s.name} class="tokens-type">
            <span class="tokens-type-sample" style={{ fontSize: `${Math.min(s.value, SAMPLE_CAP)}px`, fontFamily: props.font === '' ? undefined : `"${props.font.replace(/["\\]/g, '')}", sans-serif`, fontWeight: props.weight }}>
              {sampleAt(s.value)}
            </span>
            <span class="tokens-type-meta">
              {s.name} · {num(s.value)}
              {props.font === '' ? '' : ` / ${props.lineOf(s.value)}%`}
            </span>
          </div>
        ))}
    </div>
  );
}

/** Every step as a bar of its own length. Bars shrink together when the longest would not fit. */
function SpacePreview(props: { steps: ScaleStep[] }) {
  const longest = props.steps.reduce((max, s) => Math.max(max, s.value), 1);
  const scale = Math.min(1, BAR_WIDTH / longest);
  return (
    <div class="tokens-stage">
      {props.steps.map((s) => (
        <div key={s.name} class="tokens-space">
          <span class="tokens-space-name">{s.name}</span>
          <span class="tokens-space-track">
            <span class="tokens-space-bar" style={{ width: `${Math.max(1, s.value * scale)}px` }} />
          </span>
          <span class="tokens-space-value">{num(s.value)} px</span>
        </div>
      ))}
      {scale < 1 && <span class="k-muted">Bars are drawn at {Math.round(scale * 100)}% to fit.</span>}
    </div>
  );
}

export function Scales() {
  const toast = useToast();
  const [kind, setKind] = useStored<Kind>('scales.tab', 'color');
  const [make, setMake] = useStored<Make>('scales.make', 'variables');
  const [collections, setCollections] = useState<CollectionSummary[]>([]);
  const [file, setFile] = useState<{ file: VarFile; styleNames: StyleNames; families: string[] } | null>(null);
  const [picked, setPicked] = useState<Picked>({ id: '', newName: 'Scales' });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(ApplyResult & { styles?: StyleResult }) | null>(null);

  const [base, setBase] = useState('#3B82F6');
  const [own, setOwn] = useState<Array<{ id: string; value: string }>>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [harmony, setHarmony] = useState<Harmony>('single');
  const [neutral, setNeutral] = useState(true);
  const [tint, setTint] = useState(40);
  const [status, setStatus] = useState(true);
  const [selected, setSelected] = useState('base');
  const [curve, setCurve] = useState<RampCurve>(DEFAULT_RAMP.curve);
  const [anchor, setAnchor] = useState(DEFAULT_RAMP.anchor);
  const [lightest, setLightest] = useState(Math.round(DEFAULT_RAMP.lightest * 100));
  const [darkest, setDarkest] = useState(Math.round(DEFAULT_RAMP.darkest * 100));

  const [typeBase, setTypeBase] = useState(16);
  const [ratioKey, setRatioKey] = useState<RatioKey>('major-third');
  const [customRatio, setCustomRatio] = useState(1.3);
  const [up, setUp] = useState(5);
  const [down, setDown] = useState(2);
  const [round, setRound] = useState('1');
  const [typePrefix, setTypePrefix] = useState('');
  const [family, setFamily] = useState('Inter');
  const [weight, setWeight] = useState('400');
  const [line, setLine] = useState(150);
  const [ease, setEase] = useState(true);

  const [unit, setUnit] = useState(4);
  const [series, setSeries] = useState<Series>('linear');
  const [steps, setSteps] = useState(10);
  const [spaceRatio, setSpaceRatio] = useState(1.5);
  const [spacePrefix, setSpacePrefix] = useState('');

  const [look, setLook] = useState<ShadowLook>('soft');
  const [levels, setLevels] = useState(6);
  const [strength, setStrength] = useState(12);
  const [shadowColor, setShadowColor] = useState('#12181F');
  const [shadowPrefix, setShadowPrefix] = useState('');

  const [sourceId, setSourceId] = useState('');
  const [stylePrefix, setStylePrefix] = useState('');
  const [styleKind, setStyleKind] = useState<'all' | StyleKind>('all');
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(100);

  const reload = () => {
    client.call('scales.file').then(setFile, (err: Error) => toast(err.message, true));
    return client.call('scales.collections').then(
      (list) => {
        setCollections(list);
        return list;
      },
      (err: Error) => {
        toast(err.message, true);
        return null;
      },
    );
  };

  useEffect(() => {
    reload().then((list) => list && setPicked(firstPick(list, 'Scales')));
  }, []);

  const read = (text: string): RGB | null => parseColor(text) || parseColor(`#${text.trim()}`);
  const color = useMemo(() => read(base), [base]);
  const slots = useMemo((): Slot[] => {
    if (!color) return [];
    const found: Array<NamedColor & Pick<Slot, 'id' | 'kind'>> = harmonyColors(color, harmony).map((c, i) => ({ id: i === 0 ? 'base' : `turn-${i}`, kind: i === 0 ? 'base' : 'harmony', name: c.name, color: c.color }));
    for (const o of own) {
      const c = read(o.value);
      if (c) found.push({ id: o.id, kind: 'own', name: hueName(c), color: c });
    }
    if (neutral) found.push({ id: 'neutral', kind: 'neutral', name: 'neutral', color: tintedNeutral(color, tint / 100) });
    if (status) for (const c of statusColors(color)) found.push({ id: c.name, kind: 'status', name: c.name, color: c.color });
    const named = uniqueNames(found.map((c) => ({ name: (names[c.id] || '').trim() || c.name, color: c.color })));
    // The base keeps its own lightness on a step when asked. A grey is always spread evenly.
    const options = { lightest: lightest / 100, darkest: darkest / 100, curve, anchor, taper: DEFAULT_RAMP.taper };
    return found.map((c, i) => ({ id: c.id, kind: c.kind, name: named[i].name, color: c.color, ramp: colorRamp(c.color, options) }));
  }, [color, harmony, own, neutral, tint, status, names, lightest, darkest, curve, anchor]);
  const slot = slots.find((s) => s.id === selected) || slots[0];
  const near = color && status ? statusColors(color).filter((c) => closeToBrand(color, c.color)) : [];
  const chosen = slots.filter((s) => s.kind === 'base' || s.kind === 'harmony' || s.kind === 'own').length;

  const ratio = ratioKey === 'custom' ? customRatio : TYPE_RATIOS[ratioKey];
  const sizes = useMemo(() => typeScale({ base: typeBase, ratio, up, down, round: parseFloat(round) }), [typeBase, ratio, up, down, round]);
  const spaces = useMemo(() => spacingScale({ base: unit, series, steps, ratio: spaceRatio }), [unit, series, steps, spaceRatio]);
  const shade = read(shadowColor);
  const shadows = useMemo(() => (shade ? elevationScale({ look, levels, strength, color: shade }) : []), [shadowColor, look, levels, strength]);
  const sizePrefix = typePrefix.trim() || 'font-size';
  const gapPrefix = spacePrefix.trim() || 'space';
  const target = targetOf(collections, picked);
  const lineOf = (size: number) => lineHeightFor(size, line, typeBase, ease);

  const source = file ? file.file.collections.find((c) => c.id === sourceId) || file.file.collections[0] : undefined;
  const fromVars = useMemo(() => {
    if (!file || !source) return [];
    const made = stylesFromVariables(file.file, source.id, { prefix: stylePrefix, family: family.trim() || 'Inter' });
    return ([] as StyleSpec[]).concat(made.paint, made.text, made.effect);
  }, [file, source && source.id, stylePrefix, family]);
  const specKey = (s: StyleSpec) => `${s.kind} ${s.name}`;
  const exists = (s: StyleSpec) => file !== null && file.styleNames[s.kind].indexOf(s.name) !== -1;

  const both = make !== 'variables';
  const variables: ScaleVariable[] =
    kind === 'color'
      ? slots.reduce((all, c) => all.concat(c.ramp.map((s) => ({ name: `${c.name}/${s.step}`, value: { kind: 'color' as const, color: { r: s.color.r, g: s.color.g, b: s.color.b, a: 1 } }, hint: 'color', scopes: ['ALL_SCOPES'] }))), [] as ScaleVariable[])
      : kind === 'type'
        ? sizes.map((s) => ({ name: `${sizePrefix}/${s.name}`, value: { kind: 'number', value: s.value }, hint: 'fontsizes' }))
        : kind === 'spacing'
          ? spaces.map((s) => ({ name: `${gapPrefix}/${s.name}`, value: { kind: 'number', value: s.value }, hint: 'spacing' }))
          : [];
  const bindTo = (name: string) => (make === 'both' ? { collection: target.name, name } : undefined);
  const styles: StyleSpec[] =
    kind === 'color' && both
      ? variables.map((v) => ({ kind: 'paint', name: v.name, description: '', paint: { type: 'solid', color: v.value.kind === 'color' ? v.value.color : { r: 0, g: 0, b: 0, a: 1 }, bind: bindTo(v.name) } }))
      : kind === 'type' && both
        ? sizes.map((s) => {
            const bind = bindTo(`${sizePrefix}/${s.name}`);
            return { kind: 'text', name: `${typePrefix.trim() || 'text'}/${s.name}`, description: '', family: family.trim() || 'Inter', style: '', weight: parseInt(weight, 10), size: s.value, lineHeight: { unit: 'PERCENT', value: lineOf(s.value) }, letterSpacing: { unit: 'PERCENT', value: 0 }, bind: bind ? { fontSize: bind } : {} };
          })
        : kind === 'shadow'
          ? shadows.map((l) => ({ kind: 'effect', name: `${shadowPrefix.trim() || 'shadow'}/${l.name}`, description: '', shadows: l.shadows }))
          : kind === 'styles'
            ? fromVars.filter((s) => !left.has(specKey(s)))
            : [];
  const writesVariables = kind === 'spacing' || ((kind === 'color' || kind === 'type') && make !== 'styles');
  const writing = writesVariables ? variables : [];
  const needsName = writesVariables && !target.id && target.name === '';
  const updating = styles.filter(exists).length;
  const usesFont = (kind === 'type' && both) || (kind === 'styles' && fromVars.some((s) => s.kind === 'text'));
  const noFont = usesFont && file !== null && file.families.length > 0 && family.trim() !== '' && !file.families.some((f) => f.toLowerCase() === family.trim().toLowerCase());

  const run = () => {
    if (busy || writing.length + styles.length === 0) return;
    setBusy(true);
    client
      .call('scales.create', { collection: target, variables: writing, styles })
      .then(
        (done) => {
          setResult(done);
          const made = done.styles;
          toast(`Created ${done.created + (made ? made.created : 0)}, updated ${done.updated + (made ? made.updated : 0)}`);
          return reload().then((list) => {
            // A collection made by this run is the one to keep writing into.
            const fresh = list && writing.length > 0 && !target.id ? list.find((c) => c.name === target.name) : undefined;
            if (fresh) setPicked({ id: fresh.id, newName: picked.newName });
          });
        },
        (err: Error) => toast(err.message, true),
      )
      .then(() => setBusy(false));
  };

  const contrast = (s: RampStep) => {
    if (s.onWhite >= 4.5) return <Badge kind="pass">AA {num(s.onWhite, 1)}</Badge>;
    if (s.onWhite >= 3) return <Badge kind="warn">Large {num(s.onWhite, 1)}</Badge>;
    return <Badge>{num(s.onWhite, 1)}</Badge>;
  };
  const addOwn = () => {
    const id = `own-${Date.now()}`;
    // A colour that is not in the palette yet: a third of the way round from the last one.
    const next = color ? harmonyColors(color, 'triadic')[1 + (own.length % 2)] : null;
    setOwn(own.concat({ id, value: next ? rgbToHex(next.color) : '#F59E0B' }));
    setSelected(id);
  };

  const firstToLast = (list: ReadonlyArray<string>) => {
    if (list.length < 2) return list[0] || '';
    const cut = list[0].lastIndexOf('/') + 1;
    const last = list[list.length - 1];
    return `${list[0]} to ${cut > 0 && last.indexOf(list[0].slice(0, cut)) === 0 ? last.slice(cut) : last}`;
  };
  const kindCount = (k: StyleKind) => fromVars.filter((s) => s.kind === k).length;
  const styleKinds: ChipOption<'all' | StyleKind>[] = [{ value: 'all', label: 'All', count: fromVars.length }];
  if (kindCount('paint') > 0) styleKinds.push({ value: 'paint', label: 'Colour', count: kindCount('paint') });
  if (kindCount('text') > 0) styleKinds.push({ value: 'text', label: 'Text', count: kindCount('text') });
  if (kindCount('effect') > 0) styleKinds.push({ value: 'effect', label: 'Effect', count: kindCount('effect') });
  const listed = fromVars.filter((s) => styleKind === 'all' || s.kind === styleKind);
  const fontField = <Field label="Font" value={family} placeholder="Inter" onInput={setFamily} />;

  return (
    <>
      <Tabs
        value={kind}
        tabs={KINDS}
        onChange={(next) => {
          setKind(next);
          setResult(null);
        }}
      />
      <Body>
        {kind === 'color' && (
          <>
            {slots.length > 0 ? <Palette slots={slots} selected={slot ? slot.id : ''} onSelect={setSelected} /> : <Notice kind="warn">That is not a colour this tool can read. Use a hex code such as #3B82F6, or rgb(), hsl() or oklch().</Notice>}
            <div class="k-stack">
              {(!slot || slot.kind === 'base') && <ColorField label="Base colour" value={base} onInput={setBase} />}
              {slot && slot.kind === 'own' && (
                <div class="k-line tokens-own">
                  <span class="k-grow">
                    <ColorField label="Colour" value={(own.find((o) => o.id === slot.id) || { value: '' }).value} onInput={(value) => setOwn(own.map((o) => (o.id === slot.id ? { ...o, value } : o)))} />
                  </span>
                  <IconButton
                    icon="trash"
                    label={`Remove ${slot.name}`}
                    onClick={() => {
                      setOwn(own.filter((o) => o.id !== slot.id));
                      setSelected('base');
                    }}
                  />
                </div>
              )}
              {slot && <Field label="Name" value={names[slot.id] || ''} onInput={(name) => setNames({ ...names, [slot.id]: name })} placeholder={slot.name} />}
              {slot && slot.kind === 'neutral' && <Slider label="Tint" value={tint} min={0} max={100} suffix="%" onInput={setTint} />}
            </div>
            {color && (
              <TilePicker
                columns={4}
                value={harmony}
                onChange={setHarmony}
                options={HARMONIES.map((h) => ({
                  value: h.id,
                  label: HARMONY_LABEL[h.id] || h.label,
                  preview: (
                    <span class="tokens-chord">
                      {harmonyColors(color, h.id).map((c) => (
                        <span key={c.name} style={{ background: rgbToHex(c.color) }} />
                      ))}
                    </span>
                  ),
                }))}
              />
            )}
            <div class="k-stack">
              <Toggle label="Neutral with a hint of the base colour" checked={neutral} onChange={setNeutral} />
              <Toggle label="Success, warning and danger" checked={status} onChange={setStatus} />
              {near.length > 0 && <Notice>{`${near.map((c) => c.name).join(' and ')} sits close to your base colour. Pair it with an icon or a word.`}</Notice>}
              <div class="k-line">
                <Button size="s" icon="plus" disabled={!color || chosen >= MOST} onClick={addOwn}>
                  Add a colour
                </Button>
                <span class="k-muted">
                  {chosen} of {MOST}
                </span>
              </div>
            </div>
            <div class="k-stack">
              <PropertyRow label="Lightness">
                <NumberField value={lightest} min={50} max={100} suffix="%" onInput={setLightest} />
                <span class="k-muted">to</span>
                <NumberField value={darkest} min={0} max={50} suffix="%" onInput={setDarkest} />
              </PropertyRow>
              <Segmented label="Curve" value={curve} options={CURVES} onChange={setCurve} />
              <Toggle label="Keep each colour on its nearest step" checked={anchor} onChange={setAnchor} />
            </div>
          </>
        )}
        {kind === 'type' && (
          <>
            <TypePreview sizes={sizes} font={both ? family.trim() : ''} weight={both ? parseInt(weight, 10) : 500} lineOf={lineOf} />
            <div class="k-stack">
              <NumberField label="Base size" value={typeBase} min={4} max={200} suffix="px" onInput={setTypeBase} />
              <Select label="Ratio" value={ratioKey} options={RATIOS} onChange={setRatioKey} />
              {ratioKey === 'custom' && <NumberField label="Custom ratio" value={customRatio} min={1.01} max={4} step={0.01} onInput={setCustomRatio} />}
              <PropertyRow label="Steps">
                <NumberField value={up} min={0} max={12} suffix="up" onInput={setUp} />
                <NumberField value={down} min={0} max={6} suffix="down" onInput={setDown} />
              </PropertyRow>
              <Select label="Round to" value={round} options={ROUNDING} onChange={setRound} />
              <Field label="Prefix" value={typePrefix} onInput={setTypePrefix} placeholder={both ? 'font-size, text' : 'font-size'} />
            </div>
          </>
        )}
        {kind === 'spacing' && (
          <>
            <SpacePreview steps={spaces} />
            <div class="k-stack">
              <Segmented label="Series" value={series} options={SERIES} onChange={setSeries} />
              <NumberField label="Base unit" value={unit} min={1} max={64} suffix="px" onInput={setUnit} />
              <Slider label="Steps" value={steps} min={1} max={24} onInput={setSteps} />
              {series === 'geometric' && <Slider label="Ratio" value={spaceRatio} min={1.1} max={3} step={0.05} onInput={setSpaceRatio} />}
              <Field label="Prefix" value={spacePrefix} onInput={setSpacePrefix} placeholder="space" />
            </div>
          </>
        )}
        {kind === 'shadow' && (
          <>
            {shade ? <ShadowPreview levels={shadows} /> : <Notice kind="warn">That is not a colour this tool can read. Use a hex code such as #12181F.</Notice>}
            <TilePicker
              columns={5}
              value={look}
              onChange={setLook}
              options={SHADOW_LOOKS.map((l) => ({
                value: l.id,
                label: l.label,
                preview: (
                  <span class="tokens-lookbed">
                    <span style={{ boxShadow: shadowCss(elevationScale({ look: l.id, levels: 6, strength: 16, color: shade || { r: 0, g: 0, b: 0 } })[2].shadows) }} />
                  </span>
                ),
              }))}
            />
            <div class="k-stack">
              <Slider label="Levels" value={levels} min={3} max={8} onInput={setLevels} />
              <Slider label="Strength" value={strength} min={2} max={60} suffix="%" onInput={setStrength} />
              <ColorField label="Colour" value={shadowColor} onInput={setShadowColor} />
              <Field label="Prefix" value={shadowPrefix} onInput={setShadowPrefix} placeholder="shadow" />
            </div>
          </>
        )}
        {kind === 'styles' && file && source && (
          <>
            <div class="k-stack">
              <Select label="Variables of" value={source.id} options={file.file.collections.map((c) => ({ value: c.id, label: c.name }))} onChange={setSourceId} />
              <Field label="Prefix" value={stylePrefix} placeholder="None" onInput={setStylePrefix} />
              {usesFont && fontField}
            </div>
            {fromVars.length > 0 ? (
              <div>
                {styleKinds.length > 2 && <Chips value={styleKind} options={styleKinds} onChange={setStyleKind} />}
                <div class="tokens-allbox">
                  <Checkbox
                    checked={listed.length > 0 && listed.every((s) => !left.has(specKey(s)))}
                    onChange={(on) => {
                      const next = new Set(left);
                      for (const s of listed) if (on) next.delete(specKey(s));
                        else next.add(specKey(s));
                      setLeft(next);
                    }}
                  >
                    <span class="k-muted">All {listed.length}</span>
                  </Checkbox>
                </div>
                {listed.slice(0, limit).map((s) => (
                  <Row
                    key={specKey(s)}
                    checked={!left.has(specKey(s))}
                    onCheck={(on) => {
                      const next = new Set(left);
                      if (on) next.delete(specKey(s));
                      else next.add(specKey(s));
                      setLeft(next);
                    }}
                    lead={<SpecLead spec={s} />}
                    title={s.name}
                    sub={`${specText(s)} · ${specBinds(s) === 1 && s.kind === 'paint' ? 'bound' : `${specBinds(s)} bound`}`}
                    trail={exists(s) ? <Badge kind="warn">Update</Badge> : <Badge kind="info">New</Badge>}
                  />
                ))}
                <More shown={limit} total={listed.length} onMore={() => setLimit(limit + 200)} />
              </div>
            ) : (
              <Empty icon="swatches" title="Nothing here makes a style" hint="Colours become colour styles, font sizes become text styles, and a group with blur, y and colour becomes an effect style." />
            )}
          </>
        )}
        {kind === 'styles' && file && !source && <Empty icon="swatches" title="No variables in this file" hint="Make a scale on one of the other tabs first." />}

        {(kind === 'color' || kind === 'type') && (
          <div class="k-stack">
            <Segmented label="Create" value={make} options={MAKES} onChange={setMake} />
            {writesVariables && <CollectionPicker label="Into" collections={collections} value={picked} onChange={setPicked} />}
            {kind === 'type' && both && (
              <>
                {fontField}
                <Select label="Weight" value={weight} options={WEIGHTS} onChange={setWeight} />
                <Slider label="Line height" value={line} min={100} max={200} step={5} suffix="%" onInput={setLine} />
                <Toggle label="Tighter lines on larger sizes" checked={ease} onChange={setEase} />
              </>
            )}
          </div>
        )}
        {kind === 'spacing' && (
          <div class="k-stack">
            <CollectionPicker label="Into" collections={collections} value={picked} onChange={setPicked} />
          </div>
        )}
        {noFont && <Notice kind="warn">{family.trim()} is not installed here, so its text styles would be skipped.</Notice>}
        {result && (
          <Notice>
            {result.created + result.updated + result.unchanged > 0 ? `Variables: ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged. ` : ''}
            {result.styles ? `Styles: ${result.styles.created} created, ${result.styles.updated} updated. ` : ''}
            {result.collectionsCreated.length > 0 ? `New collection: ${result.collectionsCreated.join(', ')}.` : ''}
          </Notice>
        )}
        {result && <Problems title="Not written" problems={result.skipped} />}
        {kind === 'color' && slot && (
          <div>
            <SectionHeader title={slot.name} meta="Contrast on white" />
            {slot.ramp.map((s) => (
              <Row
                key={s.step}
                compact
                lead={<Swatch color={s.hex} />}
                title={`${slot.name}/${s.step}`}
                trail={
                  <>
                    {s.base && <Badge kind="component">Base</Badge>}
                    <span class="k-data k-selectable">{s.hex}</span>
                    {contrast(s)}
                  </>
                }
              />
            ))}
          </div>
        )}
      </Body>
      <Footer meta={updating > 0 ? `${pluralize(updating, 'style')} with the same name updated` : writing.length > 0 ? firstToLast(writing.map((v) => v.name)) : styles.length > 0 ? firstToLast(styles.map((s) => s.name)) : 'Nothing to create'}>
        <Button variant="primary" disabled={busy || writing.length + styles.length === 0 || needsName} onClick={run}>
          {writing.length > 0 ? `Create ${pluralize(writing.length, 'variable')}${styles.length > 0 ? ' and styles' : ''}` : updating > 0 && updating === styles.length ? `Update ${pluralize(styles.length, 'style')}` : styles.length > 0 ? `Create ${pluralize(styles.length, 'style')}` : 'Create'}
        </Button>
      </Footer>
    </>
  );
}
