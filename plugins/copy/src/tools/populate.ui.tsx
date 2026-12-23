// Populate, UI side: every field in the selection with the value it will get, then fill.
// Planning happens here with lib/fields.ts; the sandbox only scans the selection and writes the planned text.
import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  Badge,
  Body,
  Button,
  Chip,
  Empty,
  Field,
  Footer,
  Icon,
  IconButton,
  IconTile,
  Notice,
  NumberField,
  Row,
  SectionHeader,
  Segmented,
  Select,
  TextArea,
  Toggle,
  readText,
  selectionLabel,
  useSelection,
  useStored,
  useToast,
  type IconName,
  type Option,
} from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { FileButton, FileDrop } from '../components/FileButton';
import { oneLine } from '../components/Marked';
import { autoMap, dataRows, dataSources, fieldKey, listFields, orderTargets, parseData, planPopulate, type DataSet, type Order, type PlanChange, type ScanResult, type ScanTarget } from '../lib/fields';
import { DEFAULT_GENERATE, generatorRows, generatorSources, randomSeed, type DateFormat, type GenerateOptions, type GeneratorId } from '../lib/generate';

type Mode = 'generators' | 'data';

interface Settings {
  mode: Mode;
  seed: number;
  generate: GenerateOptions;
  order: Order;
  repeat: boolean;
}

const DEFAULTS: Settings = { mode: 'generators', seed: 2024, generate: DEFAULT_GENERATE, order: 'rows', repeat: true };
const MODES: ReadonlyArray<Option<Mode>> = [
  { value: 'generators', label: 'Sample data' },
  { value: 'data', label: 'Your data' },
];
const ORDERS: ReadonlyArray<Option<Order>> = [
  { value: 'rows', label: 'Left to right, then down' },
  { value: 'columns', label: 'Top to bottom, then across' },
  { value: 'layers', label: 'As selected' },
];
const DATES: ReadonlyArray<Option<DateFormat>> = [
  { value: 'dmy', label: '16 Mar 2025' },
  { value: 'mdy', label: 'Mar 16, 2025' },
  { value: 'iso', label: '2025-03-16' },
  { value: 'slash', label: '16/03/2025' },
  { value: 'us', label: '03/16/2025' },
];
const CLOCKS: ReadonlyArray<Option<'24' | '12'>> = [
  { value: '24', label: '24-hour' },
  { value: '12', label: '12-hour' },
];
const SOURCE_ICONS: Record<GeneratorId, IconName> = {
  fullName: 'user',
  firstName: 'user',
  lastName: 'user',
  email: 'mail',
  company: 'boxes',
  jobTitle: 'contact',
  city: 'globe',
  country: 'flag',
  address: 'home',
  phone: 'phone',
  date: 'calendar',
  time: 'clock',
  price: 'tag',
  number: 'hash',
  percentage: 'percent',
  sentence: 'align-left',
  paragraph: 'pilcrow',
  uuid: 'key',
};
const LEAVE = '';
/** The row for selected text layers whose own name is not a field. */
const LOOSE = '*';
const NO_TARGETS: ScanTarget[] = [];

export function Populate() {
  const toast = useToast();
  const selection = useSelection();
  const [settings, setSettings] = useStored<Settings>('populate.settings', DEFAULTS);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(false);
  const [startRow, setStartRow] = useState(1);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [fallback, setFallback] = useState(LEAVE);
  const [at, setAt] = useState(0);
  // null means the panel decides: it opens the first field that has nothing to fill it.
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (next: Partial<Settings>) => setSettings({ ...DEFAULTS, ...settings, ...next });
  const mode = settings.mode === 'data' ? 'data' : 'generators';
  const generate = { ...DEFAULT_GENERATE, ...settings.generate };

  const rescan = () =>
    client.call('populate.scan').then(setScan, (err: Error) => {
      setScan(null);
      toast(err.message, true);
    });
  useEffect(() => {
    rescan();
  }, [selection]);

  const parsed = useMemo((): { data: DataSet | null; error: string } => {
    if (mode !== 'data' || text.trim() === '') return { data: null, error: '' };
    try {
      return { data: parseData(text), error: '' };
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Could not read that data.' };
    }
  }, [mode, text]);

  const sources = useMemo(() => (mode === 'generators' ? generatorSources() : parsed.data ? dataSources(parsed.data) : []), [mode, parsed.data]);
  const targets = scan ? scan.targets : NO_TARGETS;
  const found = useMemo(() => listFields(targets, sources), [targets, sources]);
  const mapping = useMemo(() => {
    const auto = autoMap(found.fields, sources);
    const ids = sources.map((s) => s.id);
    const out: Record<string, string> = {};
    for (const field of found.fields) {
      const picked = chosen[`${mode}:${field.key}`];
      const value = picked === undefined ? auto[field.key] || LEAVE : picked;
      if (value !== LEAVE && ids.indexOf(value) !== -1) out[field.key] = value;
    }
    return out;
  }, [found, sources, chosen, mode]);
  const fallbackSource = sources.some((s) => s.id === fallback) ? fallback : LEAVE;

  const plan = useMemo(() => {
    if (sources.length === 0) return null;
    const rowAt = mode === 'generators' ? generatorRows(settings.seed, generate) : parsed.data ? dataRows(parsed.data, settings.repeat) : () => null;
    return planPopulate(targets, rowAt, { order: settings.order, startRow, mapping, fallback: fallbackSource });
  }, [targets, sources, mapping, fallbackSource, mode, settings.seed, settings.order, settings.repeat, startRow, generate.dateFormat, generate.clock, generate.currency, parsed.data]);

  const changes = plan ? plan.changes.filter((c) => c.before !== c.after) : [];

  // The rows show one selected layer at a time; the arrows step through the rest.
  const ordered = useMemo(() => orderTargets(targets, settings.order), [targets, settings.order]);
  const place = Math.min(at, Math.max(0, ordered.length - 1));
  const card = ordered[place];
  const rows = useMemo(() => {
    const byLayer: Record<string, PlanChange> = {};
    if (plan) for (const c of plan.changes) byLayer[c.id] = c;
    const list = card ? [card].concat(ordered.filter((t) => t !== card)) : [];
    const sample = (matches: (target: ScanTarget, layerName: string) => boolean) => {
      for (const target of list) for (const layer of target.layers) if (matches(target, layer.name)) return { before: layer.text, change: byLayer[layer.id] || null };
      return { before: '', change: null };
    };
    const out = found.fields.map((field) => ({ key: field.key, label: field.label, layers: field.layers, source: mapping[field.key] || LEAVE, ...sample((_t, layerName) => fieldKey(layerName) === field.key) }));
    const isLoose = (t: ScanTarget) => t.direct && t.layers.length > 0 && !mapping[fieldKey(t.layers[0].name)] && !found.fields.some((f) => f.key === fieldKey(t.layers[0].name));
    const loose = targets.filter(isLoose).length;
    if (loose > 0) out.push({ key: LOOSE, label: loose === 1 ? 'Selected text layer' : `${loose} selected text layers`, layers: loose, source: fallbackSource, ...sample(isLoose) });
    return out;
  }, [plan, found, mapping, ordered, card, targets, fallbackSource]);

  const open = openKey === null ? (sources.length > 0 ? rows.filter((r) => r.source === LEAVE)[0]?.key ?? '' : '') : openKey;
  const used = rows.map((r) => r.source);
  const uses = (id: GeneratorId) => mode === 'generators' && used.indexOf(id) !== -1;
  const labelOf = (id: string) => sources.filter((s) => s.id === id)[0]?.label ?? id;

  const choose = (key: string, source: string) => {
    if (key === LOOSE) setFallback(source);
    else setChosen({ ...chosen, [`${mode}:${key}`]: source });
    setOpenKey('');
  };

  const apply = async () => {
    if (!plan || changes.length === 0) return;
    setBusy(true);
    try {
      const done = await client.call('populate.apply', { changes: changes.map((c) => ({ id: c.id, text: c.after })) });
      const notes: string[] = [];
      if (done.missingFont > 0) notes.push(`${pluralize(done.missingFont, 'layer')} skipped for a missing font`);
      if (done.gone > 0) notes.push(`${pluralize(done.gone, 'layer')} no longer there`);
      toast(`Filled ${pluralize(done.changed, 'layer')}${notes.length > 0 ? `. ${notes.join(', ')}.` : ''}`, done.changed === 0);
      await rescan();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not fill the layers.', true);
    }
    setBusy(false);
  };

  const loadFile = (file: File) =>
    readText(file).then(
      (content) => {
        setText(content);
        setName(file.name);
        setEditing(false);
      },
      () => toast('Could not read that file.', true),
    );

  const pasting = mode === 'data' && (editing || !parsed.data);

  return (
    <>
      <div class="copy-top">
        <Segmented value={mode} options={MODES} onChange={(next) => patch({ mode: next })} />
        {pasting && (
          <FileDrop onFile={loadFile}>
            <div class="k-stack">
              <TextArea
                mono
                rows={5}
                value={text}
                onInput={(next) => {
                  setText(next);
                  setName('');
                  setEditing(true);
                }}
                placeholder={'name,email,role\nAda Radcliffe,ada@tidewater.io,Designer'}
              />
              <div class="k-line k-between">
                <span class="k-muted">Paste or drop CSV, TSV or JSON</span>
                {parsed.data ? (
                  <Button size="s" onClick={() => setEditing(false)}>
                    Done
                  </Button>
                ) : (
                  <FileButton accept=".csv,.tsv,.json,.txt" onFile={loadFile}>
                    Choose file
                  </FileButton>
                )}
              </div>
            </div>
          </FileDrop>
        )}
        {parsed.error !== '' && <Notice kind="warn">{parsed.error}</Notice>}
      </div>

      <Body flush>
        {mode === 'data' && parsed.data && !pasting && (
          <Row
            lead={<IconTile icon="table" tone="neutral" />}
            title={name || 'Pasted rows'}
            sub={`${pluralize(parsed.data.records.length, 'row')} · ${parsed.data.headers.join(', ')}`}
            hint={parsed.data.headers.join(', ')}
            trail={
              <Button size="s" onClick={() => setEditing(true)}>
                Edit
              </Button>
            }
          />
        )}

        {scan && targets.length === 0 && <Empty icon="text" title="Select the layers to fill" hint="Select cards, rows or text layers. A text layer named like a field, such as #name, {email} or just Email, is filled." />}
        {card && rows.length === 0 && (
          <Empty icon="tag" title="No field names in the selection" hint={`Rename the text layers to #name, {email} or ${mode === 'data' ? 'a column name from your data' : 'a kind of data, such as Company'}, and they show up here.`} />
        )}

        {card && rows.length > 0 && (
          <>
            <SectionHeader inset title={card.name} meta={ordered.length > 1 ? `${place + 1} of ${ordered.length}` : undefined}>
              {ordered.length > 1 && (
                <span class="copy-icons">
                  <IconButton icon="chevron-left" label="Previous layer" size="s" disabled={place === 0} onClick={() => setAt(place - 1)} />
                  <IconButton icon="chevron-right" label="Next layer" size="s" disabled={place === ordered.length - 1} onClick={() => setAt(place + 1)} />
                </span>
              )}
            </SectionHeader>
            {rows.map((r) => {
              const after = r.change ? r.change.after : null;
              const isOpen = open === r.key;
              return (
                <div key={r.key}>
                  <Row
                    lead={<IconTile icon={r.source === LEAVE ? 'text' : mode === 'data' ? 'columns' : SOURCE_ICONS[r.source as GeneratorId]} tone={r.source === LEAVE ? 'neutral' : 'brand'} />}
                    title={r.label}
                    sub={r.before === '' ? 'Empty now' : oneLine(r.before)}
                    hint={r.source === LEAVE ? `${pluralize(r.layers, 'layer')} left as is` : `${pluralize(r.layers, 'layer')} filled with ${labelOf(r.source)}`}
                    selected={isOpen}
                    onClick={sources.length > 0 ? () => setOpenKey(isOpen ? '' : r.key) : undefined}
                    trail={
                      sources.length > 0 ? (
                        <>
                          {after === null ? (
                            <Badge>{r.source === LEAVE ? 'Left as is' : 'No data left'}</Badge>
                          ) : (
                            <span class="copy-value" title={after}>
                              {after === '' ? 'Empty' : oneLine(after)}
                            </span>
                          )}
                          <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={12} class="k-muted" />
                        </>
                      ) : undefined
                    }
                  />
                  {isOpen && (
                    <div class="copy-under">
                      <div class="k-chips">
                        {sources.map((s) => (
                          <Chip key={s.id} selected={s.id === r.source} onClick={() => choose(r.key, s.id)}>
                            {s.label}
                          </Chip>
                        ))}
                        <Chip selected={r.source === LEAVE} onClick={() => choose(r.key, LEAVE)}>
                          Leave as is
                        </Chip>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {sources.length > 0 && (
              <>
                <SectionHeader inset title="Details" />
                <div class="copy-options">
                  {ordered.length > 1 && <Select label="Order" value={settings.order} options={ORDERS} onChange={(order) => patch({ order })} />}
                  <NumberField label="Start at row" value={startRow} min={1} step={1} onInput={(n) => setStartRow(Math.max(1, Math.round(n)))} />
                  {uses('date') && <Select label="Dates" value={generate.dateFormat} options={DATES} onChange={(dateFormat) => patch({ generate: { ...generate, dateFormat } })} />}
                  {uses('time') && <Segmented label="Times" value={generate.clock} options={CLOCKS} onChange={(clock) => patch({ generate: { ...generate, clock } })} />}
                  {uses('price') && <Field label="Currency" value={generate.currency} onInput={(currency) => patch({ generate: { ...generate, currency } })} />}
                  {mode === 'generators' && <NumberField label="Seed" value={settings.seed} min={0} step={1} onInput={(seed) => patch({ seed: Math.max(0, Math.round(seed)) })} />}
                  {mode === 'data' && <Toggle label="Start again when the rows run out" checked={settings.repeat} onChange={(repeat) => patch({ repeat })} />}
                </div>
              </>
            )}
          </>
        )}

        {(plan && (plan.withoutRow > 0 || plan.withoutField > 0)) || (scan && (scan.hidden > 0 || scan.truncated)) ? (
          <div class="copy-pad">
            {plan && plan.withoutRow > 0 && <Notice kind="warn">{pluralize(plan.withoutRow, 'selected layer')} left as is, because the data ran out. Add rows, or let them start again.</Notice>}
            {scan && scan.truncated && <Notice kind="warn">The selection is very large, so only the first part was read. Fill it in smaller batches.</Notice>}
            {plan && plan.withoutField > 0 && rows.length > 0 && <span class="k-muted">{pluralize(plan.withoutField, 'selected layer')} with no field to fill will be left as is.</span>}
            {scan && scan.hidden > 0 && <span class="k-muted">{pluralize(scan.hidden, 'hidden text layer')} left out.</span>}
          </div>
        ) : null}
      </Body>

      <Footer meta={selectionLabel(selection)}>
        {mode === 'generators' && targets.length > 0 && (
          <Button icon="dice" disabled={busy} title="New sample data" onClick={() => patch({ seed: randomSeed() })}>
            Shuffle
          </Button>
        )}
        <Button variant="primary" disabled={busy || changes.length === 0} onClick={apply}>
          {changes.length > 0 ? `Fill ${pluralize(changes.length, 'layer')}` : 'Fill'}
        </Button>
      </Footer>
    </>
  );
}
