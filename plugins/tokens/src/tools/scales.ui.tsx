// Scales, UI side: a live preview of a colour ramp, a type scale or a spacing scale, then one button to write it.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, ColorField, Field, Footer, Notice, NumberField, PropertyRow, Row, SectionHeader, Segmented, Select, Slider, Swatch, Toggle, useStored, useToast, type Option } from '@ofp/kit';
import { num } from '@ofp/shared';
import { client } from '../client';
import { CollectionPicker, firstPick, targetOf, type Picked } from '../components/CollectionPicker';
import { Problems } from '../components/Problems';
import { parseColor } from '../lib/colorparse';
import type { CollectionSummary } from '../lib/model';
import { colorRamp, DEFAULT_RAMP, hueName, spacingScale, typeScale, TYPE_RATIOS, type RampCurve, type RampStep, type ScaleStep } from '../lib/scales';
import type { ScaleVariable } from './scales.main';
import type { ApplyResult } from './shared.main';

type Kind = 'color' | 'type' | 'spacing';
type RatioKey = keyof typeof TYPE_RATIOS | 'custom';
type Series = 'linear' | 'geometric';

const KINDS: ReadonlyArray<Option<Kind>> = [
  { value: 'color', label: 'Colour' },
  { value: 'type', label: 'Type' },
  { value: 'spacing', label: 'Spacing' },
];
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
const BAR_WIDTH = 232;

/** The ramp as one strip, lightest on the left, with the step numbers under it. */
function RampPreview(props: { ramp: RampStep[]; name: string }) {
  const n = { '--n': String(props.ramp.length) };
  return (
    <div class="tokens-stage">
      <div class="tokens-strip" style={n}>
        {props.ramp.map((s) => (
          <span key={s.step} title={`${props.name}/${s.step} · ${s.hex}`} style={{ background: s.hex }} />
        ))}
      </div>
      <div class="tokens-strip-labels" style={n}>
        {props.ramp.map((s) => (
          <span key={s.step} class={s.base ? 'is-base' : undefined}>
            {s.step}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Every size as real text, largest first. */
function TypePreview(props: { sizes: ScaleStep[] }) {
  return (
    <div class="tokens-stage">
      {props.sizes
        .slice()
        .reverse()
        .map((s) => (
          <div key={s.name} class="tokens-type">
            <span class="tokens-type-sample" style={{ fontSize: `${Math.min(s.value, SAMPLE_CAP)}px` }}>
              {SAMPLE}
            </span>
            <span class="tokens-type-meta">
              {s.name} · {num(s.value)}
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
  const [collections, setCollections] = useState<CollectionSummary[]>([]);
  const [picked, setPicked] = useState<Picked>({ id: '', newName: 'Scales' });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ApplyResult | null>(null);

  const [base, setBase] = useState('#3B82F6');
  const [rampName, setRampName] = useState('');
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

  const [unit, setUnit] = useState(4);
  const [series, setSeries] = useState<Series>('linear');
  const [steps, setSteps] = useState(10);
  const [spaceRatio, setSpaceRatio] = useState(1.5);
  const [spacePrefix, setSpacePrefix] = useState('');

  const reload = () =>
    client.call('scales.collections').then(
      (list) => {
        setCollections(list);
        return list;
      },
      (err: Error) => {
        toast(err.message, true);
        return null;
      },
    );

  useEffect(() => {
    reload().then((list) => list && setPicked(firstPick(list, 'Scales')));
  }, []);

  const color = useMemo(() => parseColor(base) || parseColor(`#${base.trim()}`), [base]);
  const ramp = useMemo(
    () => (color ? colorRamp(color, { lightest: lightest / 100, darkest: darkest / 100, curve, anchor, taper: DEFAULT_RAMP.taper }) : []),
    [color, lightest, darkest, curve, anchor],
  );
  const name = rampName.trim() || (color ? hueName(color) : 'colour');
  const ratio = ratioKey === 'custom' ? customRatio : TYPE_RATIOS[ratioKey];
  const sizes = useMemo(() => typeScale({ base: typeBase, ratio, up, down, round: parseFloat(round) }), [typeBase, ratio, up, down, round]);
  const spaces = useMemo(() => spacingScale({ base: unit, series, steps, ratio: spaceRatio }), [unit, series, steps, spaceRatio]);
  const sizePrefix = typePrefix.trim() || 'font-size';
  const gapPrefix = spacePrefix.trim() || 'space';

  const variables: ScaleVariable[] =
    kind === 'color'
      ? ramp.map((s) => ({ name: `${name}/${s.step}`, value: { kind: 'color', color: { r: s.color.r, g: s.color.g, b: s.color.b, a: 1 } }, hint: 'color', scopes: ['ALL_SCOPES'] }))
      : kind === 'type'
        ? sizes.map((s) => ({ name: `${sizePrefix}/${s.name}`, value: { kind: 'number', value: s.value }, hint: 'fontsizes' }))
        : spaces.map((s) => ({ name: `${gapPrefix}/${s.name}`, value: { kind: 'number', value: s.value }, hint: 'spacing' }));

  const target = targetOf(collections, picked);
  const needsName = !target.id && target.name === '';

  const run = () => {
    if (busy || variables.length === 0) return;
    setBusy(true);
    client
      .call('scales.create', { collection: target, variables })
      .then(
        (done) => {
          setResult(done);
          toast(`Created ${done.created}, updated ${done.updated}`);
          return reload().then((list) => {
            // A collection made by this run is the one to keep writing into.
            const made = list && !target.id ? list.find((c) => c.name === target.name) : undefined;
            if (made) setPicked({ id: made.id, newName: picked.newName });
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

  return (
    <>
      <Body>
        <Segmented
          value={kind}
          options={KINDS}
          onChange={(next) => {
            setKind(next);
            setResult(null);
          }}
        />
        {kind === 'color' && (
          <>
            {color ? <RampPreview ramp={ramp} name={name} /> : <Notice kind="warn">That is not a colour this tool can read. Use a hex code such as #3B82F6, or rgb(), hsl() or oklch().</Notice>}
            <div class="k-stack">
              <ColorField label="Base colour" value={base} onInput={setBase} />
              <Field label="Name" value={rampName} onInput={setRampName} placeholder={color ? hueName(color) : 'colour'} />
              <PropertyRow label="Lightness">
                <NumberField value={lightest} min={50} max={100} suffix="%" onInput={setLightest} />
                <span class="k-muted">to</span>
                <NumberField value={darkest} min={0} max={50} suffix="%" onInput={setDarkest} />
              </PropertyRow>
              <Segmented label="Curve" value={curve} options={CURVES} onChange={setCurve} />
              <Toggle label="Keep the base colour on its nearest step" checked={anchor} onChange={setAnchor} />
            </div>
          </>
        )}
        {kind === 'type' && (
          <>
            <TypePreview sizes={sizes} />
            <div class="k-stack">
              <NumberField label="Base size" value={typeBase} min={4} max={200} suffix="px" onInput={setTypeBase} />
              <Select label="Ratio" value={ratioKey} options={RATIOS} onChange={setRatioKey} />
              {ratioKey === 'custom' && <NumberField label="Custom ratio" value={customRatio} min={1.01} max={4} step={0.01} onInput={setCustomRatio} />}
              <PropertyRow label="Steps">
                <NumberField value={up} min={0} max={12} suffix="up" onInput={setUp} />
                <NumberField value={down} min={0} max={6} suffix="down" onInput={setDown} />
              </PropertyRow>
              <Select label="Round to" value={round} options={ROUNDING} onChange={setRound} />
              <Field label="Prefix" value={typePrefix} onInput={setTypePrefix} placeholder="font-size" />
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
        <div class="k-stack">
          <CollectionPicker label="Into" collections={collections} value={picked} onChange={setPicked} />
        </div>
        {result && (
          <Notice>
            Created {result.created}, updated {result.updated}, left {result.unchanged} unchanged.
            {result.collectionsCreated.length > 0 ? ` New collection: ${result.collectionsCreated.join(', ')}.` : ''}
          </Notice>
        )}
        {result && <Problems title="Not written" problems={result.skipped} />}
        {kind === 'color' && ramp.length > 0 && (
          <div>
            <SectionHeader title="Steps" meta="Contrast on white" />
            {ramp.map((s) => (
              <Row
                key={s.step}
                compact
                lead={<Swatch color={s.hex} />}
                title={`${name}/${s.step}`}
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
      <Footer meta={variables.length > 0 ? `${variables[0].name} to ${variables[variables.length - 1].name}` : 'Nothing to create'}>
        <Button variant="primary" disabled={busy || variables.length === 0 || needsName} onClick={run}>
          Create {variables.length > 0 ? `${variables.length} variables` : ''}
        </Button>
      </Footer>
    </>
  );
}
