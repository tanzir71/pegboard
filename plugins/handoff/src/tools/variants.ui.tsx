// Variants, UI side: the sheet as it will be built, what every property does on it, and the variants the set lacks.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Empty, Field, Footer, Notice, Progress, PropertyRow, Readout, Row, SectionHeader, Segmented, Select, Slider, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { SheetStage, type Drawings } from '../components/SheetStage';
import type { SnapNode } from '../lib/snapshot';
import { defaultRoles, initialOf, isVariantProp, missingVariants, planSheet, sheetSummary, textList, valuesInWords, withRole, type Role, type SheetTheme, type VariantProp, type VariantSet } from '../lib/variants';
import type { VariantsRead } from './variants.main';

interface SheetOptions {
  padding: number;
  labelSize: number;
  theme: SheetTheme;
  gap: number;
  labels: 'value' | 'name';
}

const DEFAULTS: SheetOptions = { padding: 24, labelSize: 12, theme: 'light', gap: 8, labels: 'value' };
const THEMES: ReadonlyArray<Option<SheetTheme>> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
const LABELS: ReadonlyArray<Option<SheetOptions['labels']>> = [
  { value: 'value', label: 'Value' },
  { value: 'name', label: 'Name and value' },
];
/** Missing variants listed before "Show all", and at most. */
const FEW = 4;
const MANY = 200;
const NO_DRAWINGS: Drawings = { nodes: new Map(), variables: [] };

const isText = (p: VariantProp) => p.kind === 'text' || (p.kind === 'nested' && !p.toggles && p.values.length === 1);

function roleOptions(p: VariantProp): Array<Option<Role>> {
  const start = initialOf(p);
  return [
    { value: 'columns', label: 'Columns' },
    { value: 'rows', label: 'Rows' },
    { value: 'groups', label: 'A table for each' },
    { value: 'off', label: start ? `Only ${start}` : 'Left as it is' },
  ];
}

export function Variants() {
  const toast = useToast();
  const selection = useSelection();
  const [stored, setOptions] = useStored<SheetOptions>('variants.options', DEFAULTS);
  // Settings saved before gap and labels existed lack them.
  const options = { ...DEFAULTS, ...stored };
  const [read, setRead] = useState<VariantsRead | null>(null);
  const [roles, setRoles] = useState<Record<string, Role>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [about, setAbout] = useState('');
  const [drawings, setDrawings] = useState<Drawings>(NO_DRAWINGS);
  const [skip, setSkip] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    client.call('variants.read').then(
      (next) => {
        if (!alive) return;
        setRead(next);
        if (!next.set) return;
        // The person's choices stay while it is the same set; another set starts from its sheet, or from a guess.
        const names = next.set.props.map((p) => p.name);
        const known = next.set.id === about && names.every((name) => roles[name] !== undefined);
        if (!known) {
          setAbout(next.set.id);
          setRoles(defaultRoles(next.set, next.setup));
          const saved = (next.setup && next.setup.texts) || {};
          const lines: Record<string, string> = {};
          for (const p of next.set.props) if (isText(p)) lines[p.name] = (saved[p.name] || p.values).join(' | ');
          setTexts(lines);
          setSkip([]);
          setAll(false);
        }
        setDrawings(NO_DRAWINGS);
        client.call('variants.draw', { ids: next.set.items.map((i) => i.id) }).then(
          (result) => {
            if (alive) setDrawings({ nodes: new Map(result.drawings.map((d): [string, SnapNode] => [d.id, d])), variables: result.variables });
          },
          // Blocks stand in for the drawings, and the sheet can still be built.
          () => undefined,
        );
      },
      (err: Error) => {
        if (alive) setRead({ kind: 'unsupported', reason: err.message, set: null, hasSheet: false });
      },
    );
    return () => {
      alive = false;
    };
  }, [selection, tick]);

  useEffect(() => client.on<{ done: number; total: number }>('variants.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 1)), []);

  const set = useMemo((): VariantSet | null => {
    if (!read || !read.set) return null;
    return {
      ...read.set,
      props: read.set.props.map((p) => {
        const list = isText(p) ? textList(texts[p.name] || '') : [];
        return list.length > 0 ? { ...p, values: list } : p;
      }),
    };
  }, [read, texts]);
  const holder = (role: Role) => (set ? set.props.filter((p) => roles[p.name] === role) : []);
  const columns = holder('columns')[0];
  const rows = holder('rows')[0];
  const groups = holder('groups').map((p) => p.name);
  const plan = useMemo(() => (set ? planSheet(set, columns ? columns.name : null, rows ? rows.name : null, groups) : null), [set, roles]);
  const missing = useMemo(() => (read && read.set ? missingVariants(read.set) : []), [read]);
  const patch = (next: Partial<SheetOptions>) => setOptions({ ...options, ...next });

  if (!read) {
    return (
      <Body>
        <Progress />
      </Body>
    );
  }
  if (!set || !plan) {
    return (
      <Body>
        <Empty icon="boxes" title="Select a component set" hint={read.reason || 'Its variants are laid out as a labelled table on a sheet beside it.'} />
      </Body>
    );
  }

  const run = <T,>(call: Promise<T>, done: (result: T) => string) => {
    setProgress(0);
    call.then(
      (result) => {
        setProgress(null);
        setTick(tick + 1);
        toast(done(result));
      },
      (err: Error) => {
        setProgress(null);
        toast(err.message, true);
      },
    );
  };
  const build = () => {
    const lists: Record<string, string[]> = {};
    for (const p of set.props) if (isText(p) && roles[p.name] !== 'off') lists[p.name] = p.values;
    run(
      client.call('variants.build', { columns: plan.columnProp, rows: plan.rowProp, groups, texts: lists, padding: options.padding, labelSize: options.labelSize, theme: options.theme, gap: options.gap, labels: options.labels }),
      (result) =>
        `${result.replaced ? 'Rebuilt' : 'Built'} the sheet: ${pluralize(result.filled, 'copy', 'copies')}${result.empty > 0 ? `, ${pluralize(result.empty, 'empty cell')}` : ''}${result.refused ? `, ${pluralize(result.refused, 'value')} could not be set` : ''}`,
    );
  };
  const wanted = (missing || []).filter((m) => skip.indexOf(m.name) === -1);
  const generate = () =>
    run(client.call('variants.generate', { names: wanted.slice(0, MANY).map((m) => m.name) }), (result) => `Added ${pluralize(result.made, 'variant')}${result.left > 0 ? `, ${result.left} still to go` : ''}`);
  const propsOf = (id: string): Record<string, string> => (set.items.filter((i) => i.id === id)[0] || { props: {} }).props;
  const extras = set.props.filter((p) => !isVariantProp(p));

  const row = (p: VariantProp) => (
    <div key={p.name}>
      <PropertyRow label={p.name}>
        <Select hint={`What ${p.name} does on the sheet`} value={roles[p.name] || 'off'} options={roleOptions(p)} onChange={(role) => setRoles(withRole(set, roles, p.name, role))} />
      </PropertyRow>
      {isText(p) && roles[p.name] !== 'off' && (
        <PropertyRow label="Texts to try">
          <Field value={texts[p.name] || ''} placeholder="Save | A longer label" onInput={(value) => setTexts({ ...texts, [p.name]: value })} />
        </PropertyRow>
      )}
    </div>
  );

  return (
    <>
      <Body>
        <SheetStage set={set} plan={plan} drawings={drawings} theme={options.theme} labels={options.labels} gap={options.gap} padding={options.padding} />
        {progress !== null && <Progress value={progress} />}
        <Readout value={pluralize(plan.filled, plan.filled > set.items.length ? 'copy' : 'variant', plan.filled > set.items.length ? 'copies' : 'variants')} caption={`${set.name} · ${sheetSummary(plan)}`}>
          {plan.empty > 0 && <Badge>{pluralize(plan.empty, 'empty cell')}</Badge>}
        </Readout>
        <div class="handoff-roles">
          {set.props.filter(isVariantProp).map(row)}
          {extras.map(row)}
        </div>
        {extras.some((p) => p.kind === 'nested' && roles[p.name] !== 'off') && <Notice>Nested properties are set on the canvas. The preview shows them as they are now.</Notice>}
        {plan.unplaced > 0 && <Notice kind="warn">{pluralize(plan.unplaced, 'variant')} will be left out: they repeat a combination that is already on the sheet, or lack a property.</Notice>}
        {missing === null && <Notice>These properties have too many combinations to list what is missing.</Notice>}
        {missing !== null && missing.length > 0 && (
          <div>
            <SectionHeader title="Missing variants" meta={missing.length}>
              <Button size="s" disabled={progress !== null || wanted.length === 0} onClick={generate}>
                Add {Math.min(wanted.length, MANY)}
              </Button>
            </SectionHeader>
            {missing.slice(0, all ? MANY : FEW).map((m) => (
              <Row
                key={m.name}
                compact
                checked={skip.indexOf(m.name) === -1}
                onCheck={(on) => setSkip(on ? skip.filter((name) => name !== m.name) : skip.concat(m.name))}
                title={valuesInWords(m.props)}
                sub={`Copy of ${valuesInWords(propsOf(m.from))}`}
              />
            ))}
            {!all && missing.length > FEW && (
              <Button variant="quiet" onClick={() => setAll(true)}>
                Show {missing.length > MANY ? `the first ${MANY}` : `all ${missing.length}`}
              </Button>
            )}
          </div>
        )}
        <div>
          <Slider label="Cell padding" value={options.padding} min={0} max={200} step={2} suffix=" px" onInput={(padding) => patch({ padding })} />
          <Slider label="Gap" value={options.gap} min={0} max={80} step={2} suffix=" px" onInput={(gap) => patch({ gap })} />
          <Slider label="Label size" value={options.labelSize} min={8} max={32} suffix=" px" onInput={(labelSize) => patch({ labelSize })} />
          <PropertyRow label="Labels">
            <Segmented value={options.labels} options={LABELS} onChange={(labels) => patch({ labels })} />
          </PropertyRow>
          <PropertyRow label="Sheet">
            <Segmented value={options.theme} options={THEMES} onChange={(theme) => patch({ theme })} />
          </PropertyRow>
        </div>
      </Body>
      <Footer meta={read.hasSheet ? 'Replaces its sheet' : 'Beside the set'}>
        <Button variant="primary" disabled={progress !== null || plan.filled === 0} onClick={build}>
          {read.hasSheet ? 'Update sheet' : 'Build sheet'}
        </Button>
      </Footer>
    </>
  );
}
