// Populate, UI side: every field in the selection with the value it will get, then fill.
// Planning happens here with lib/fields.ts; the sandbox only scans the selection and writes the plan.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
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
  Progress,
  Row,
  SectionHeader,
  Segmented,
  Select,
  Swatch,
  Thumb,
  Toggle,
  selectionLabel,
  useSelection,
  useStored,
  useToast,
  type IconName,
  type Option,
} from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { DataSource, useSourceLoader } from '../components/DataSource';
import { oneLine } from '../components/Marked';
import { pictureForFigma, pictureUrl } from '../components/pictures';
import {
  autoMap,
  columnsOf,
  dataRows,
  dataSources,
  fieldKey,
  keyColumn,
  layerKeys,
  listFields,
  orderTargets,
  planPopulate,
  rowKeys,
  SHOWN,
  tableToData,
  tagFor,
  tagsOf,
  textFields,
  usesFor,
  type Column,
  type DataSet,
  type Order,
  type PlanChange,
  type PlanOptions,
  type PlanProblem,
  type ScanLayer,
  type ScanResult,
  type ScanTarget,
  type Use,
} from '../lib/fields';
import { DEFAULT_GENERATE, generatorRows, generatorSources, randomSeed, type DateFormat, type GenerateOptions, type GeneratorId } from '../lib/generate';
import { currentRows, openText, pictureFinder, rowsToText, sourceId, type Loaded, type SavedSource } from '../lib/sources';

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
/** The rows for selected layers whose own name is not a field: one for text layers, one for shapes. */
const LOOSE = '*';
const LOOSE_SHAPE = '*shape';
const NO_TARGETS: ScanTarget[] = [];
/** Rows of an opened file are shown for editing up to this many characters. */
const EDIT_CHARS = 50000;

const USE_ICONS: Record<Use, IconName> = { text: 'text', image: 'image', color: 'droplet', visible: 'eye', property: 'component' };
const USE_LABELS: Record<Use, string> = { text: 'Text', image: 'Picture', color: 'Colour', visible: 'Show or hide', property: 'Property' };
const PROBLEMS: Record<PlanProblem['reason'], string> = { picture: 'No such picture', color: 'Not a colour', flag: 'Not yes or no', option: 'No such option' };

type RowsFrom = 'next' | 'same';
const ROWS_FROM: ReadonlyArray<Option<RowsFrom>> = [
  { value: 'same', label: 'Same as before' },
  { value: 'next', label: 'In order' },
];

const iconOf = (layer: ScanLayer | null): IconName => (!layer || layer.kind === undefined ? 'text' : layer.kind === 'instance' ? 'component' : layer.kind === 'shape' ? 'image' : 'group');

/** What a layer shows now, in a few words. */
function nowOf(layer: ScanLayer, change: PlanChange | null): string {
  const use = change ? change.use || 'text' : layer.kind === undefined ? 'text' : '';
  if (use === 'text') return layer.text === '' ? 'Empty now' : oneLine(layer.text);
  if (use === 'color') return layer.color || 'No colour now';
  if (use === 'visible') return layer.hidden ? 'Hidden now' : 'Shown now';
  if (use === 'property' && change) {
    const property = (layer.properties || []).filter((p) => p.key === change.property)[0];
    const value = property && property.type === 'BOOLEAN' ? (property.value === 'true' ? 'On' : 'Off') : change.before;
    return `${layer.name} · ${value || 'empty'}`;
  }
  return layer.kind === 'instance' ? 'Instance' : layer.picture ? 'Picture' : layer.color || 'Shape';
}

function Value(props: { change: PlanChange; url: (name: string) => string }) {
  const { change } = props;
  if (change.use === 'image') return <Thumb src={props.url(change.after)} size={28} bordered />;
  if (change.use === 'color') {
    return (
      <span class="k-line">
        <Swatch color={change.after} />
        <span class="k-data">{change.after}</span>
      </span>
    );
  }
  const text = change.use === 'property' && (change.after === 'true' || change.after === 'false') ? (change.after === 'true' ? 'On' : 'Off') : change.after;
  return (
    <span class="copy-value" title={text}>
      {text === '' ? 'Empty' : oneLine(text)}
    </span>
  );
}

export function Populate() {
  const toast = useToast();
  const selection = useSelection();
  const loader = useSourceLoader();
  const [settings, setSettings] = useStored<Settings>('populate.settings', DEFAULTS);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [text, setText] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState('');
  const [last, setLast] = useState<{ saved: SavedSource; filled: number } | null>(null);
  const [startRow, setStartRow] = useState(1);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [uses, setUses] = useState<Record<string, Use>>({});
  const [fallback, setFallback] = useState(LEAVE);
  const [shapes, setShapes] = useState<string | null>(null);
  const [from, setFrom] = useState<RowsFrom>('same');
  const [at, setAt] = useState(0);
  // null means the panel decides: it opens the first field that has nothing to fill it.
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const patch = (next: Partial<Settings>) => setSettings({ ...DEFAULTS, ...settings, ...next });
  const mode = settings.mode === 'data' ? 'data' : 'generators';
  const generate = { ...DEFAULT_GENERATE, ...settings.generate };

  const rescan = () =>
    client.call('populate.scan').then(setScan, (err: Error) => {
      setScan(null);
      toast(err.message, true);
    });
  const recall = () =>
    client.call('source.recall', { tool: 'populate' }).then(
      async (saved) => {
        if (!saved) return;
        setLast({ saved, filled: await client.call('populate.filled', { source: sourceId(saved.ref) }) });
      },
      () => undefined,
    );
  useEffect(() => {
    void rescan();
  }, [selection]);
  useEffect(() => {
    void recall();
    return client.on<{ done: number; total: number }>('populate.progress', (p) => setProgress(p.total > 0 ? 0.5 + p.done / p.total / 2 : 0));
  }, []);

  const parsed = useMemo((): { data: DataSet | null; ids?: string[]; error: string } => {
    if (mode !== 'data' || !loaded) return { data: null, error: '' };
    try {
      const { rows, ids } = currentRows(loaded);
      return { data: tableToData(rows), ids, error: '' };
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Could not read that data.' };
    }
  }, [mode, loaded]);
  const { data } = parsed;

  // Links to the pictures live as long as the pictures do.
  const pictures = loaded ? loaded.pictures : null;
  const urls = useRef<Record<string, string>>({});
  useEffect(
    () => () => {
      for (const name of Object.keys(urls.current)) URL.revokeObjectURL(urls.current[name]);
      urls.current = {};
    },
    [pictures],
  );
  const urlOf = (name: string): string => {
    const picture = (pictures || []).filter((p) => p.name === name)[0];
    if (!picture) return '';
    if (!urls.current[name]) urls.current[name] = pictureUrl(picture);
    return urls.current[name];
  };
  const picture = useMemo(() => pictureFinder((pictures || []).map((p) => p.name)), [pictures]);

  const sources = useMemo(() => (mode === 'generators' ? generatorSources() : data ? dataSources(data) : []), [mode, data]);
  const columns = useMemo((): Record<string, Column> => (data ? columnsOf(data, (value) => picture(value) !== null) : {}), [data, picture]);
  const targets = scan ? scan.targets : NO_TARGETS;
  const found = useMemo(() => {
    const all = listFields(targets, sources, columns);
    return mode === 'data' ? all : { ...all, fields: textFields(targets, all.fields) };
  }, [targets, sources, columns, mode]);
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
  // Selected shapes take the first column of pictures, or of colours, unless told otherwise.
  const forShapes = sources.filter((s) => columns[s.id] && columns[s.id].kind !== 'text');
  const shapeSource = shapes !== null && (shapes === LEAVE || forShapes.some((s) => s.id === shapes)) ? shapes : (forShapes.filter((s) => columns[s.id].kind === 'image')[0] || forShapes.filter((s) => columns[s.id].kind === 'color')[0] || { id: LEAVE }).id;

  // Layers that were filled from this source before keep their rows, unless the person asks for the next ones.
  const keys = useMemo(() => (data ? rowKeys(data, keyColumn(data), parsed.ids) : []), [data, parsed.ids]);
  const origin = loaded ? sourceId(loaded.ref) : '';
  const known = data ? targets.filter((t) => t.row !== undefined && t.source === origin).length : 0;
  const same = known > 0 && from === 'same';

  const planOptions = useMemo(
    (): PlanOptions => ({
      order: settings.order,
      startRow,
      mapping,
      fallback: fallbackSource,
      fallbackShape: shapeSource,
      columns,
      uses: mode === 'data' ? uses : {},
      picture,
      rowOf: same ? (t) => (t.source === origin && t.row !== undefined ? keys.indexOf(t.row) : -1) : undefined,
    }),
    [settings.order, startRow, mapping, fallbackSource, shapeSource, columns, uses, picture, same, origin, keys, mode],
  );
  const rowAt = useMemo(
    () => (mode === 'generators' ? generatorRows(settings.seed, generate) : data ? dataRows(data, settings.repeat && !same) : () => null),
    [mode, data, settings.seed, settings.repeat, same, generate.dateFormat, generate.clock, generate.currency],
  );
  const plan = useMemo(() => (sources.length === 0 ? null : planPopulate(targets, rowAt, planOptions)), [targets, sources, rowAt, planOptions]);
  const changes = plan ? plan.changes.filter((c) => c.before !== c.after) : [];
  const layerCount = new Set(changes.map((c) => c.id)).size;

  // The rows show one selected layer at a time; the arrows step through the rest.
  const ordered = useMemo(() => orderTargets(targets, settings.order), [targets, settings.order]);
  const place = Math.min(at, Math.max(0, ordered.length - 1));
  const card = ordered[place];
  const rows = useMemo(() => {
    const index: Record<string, number> = {};
    if (plan) for (const r of plan.rows) index[r.id] = r.index;
    const list = card ? [card].concat(ordered.filter((t) => t !== card)) : [];
    /** What one field alone does to the first layer that has it, starting with the card in view. */
    const sample = (matches: (target: ScanTarget, layer: ScanLayer) => boolean, only: Partial<PlanOptions>) => {
      for (const target of list) {
        for (const layer of target.layers) {
          if (!matches(target, layer)) continue;
          const one = sources.length > 0 && index[target.id] !== undefined ? planPopulate([{ ...target, layers: [layer] }], rowAt, { ...planOptions, mapping: {}, fallback: LEAVE, fallbackShape: LEAVE, ...only, rowOf: () => index[target.id] }) : null;
          return { layer, change: (one && one.changes[0]) || null, problem: (one && one.problems[0]) || null };
        }
      }
      return { layer: null, change: null, problem: null };
    };
    const has = (layer: ScanLayer, key: string) => layerKeys(layer.name).some((k) => k.key === key) || (layer.properties || []).some((p) => fieldKey(p.name) === key);
    const out = found.fields.map((field) => ({
      key: field.key,
      label: field.label,
      layers: field.layers,
      source: mapping[field.key] || LEAVE,
      ...sample((_t, layer) => has(layer, field.key), { mapping: mapping[field.key] ? { [field.key]: mapping[field.key] } : {} }),
    }));
    const isLoose = (t: ScanTarget) => t.direct && t.layers.length > 0 && !layerKeys(t.layers[0].name).some((k) => mapping[k.key] !== undefined || found.fields.some((f) => f.key === k.key));
    const looseText = targets.filter((t) => isLoose(t) && t.layers[0].kind === undefined).length;
    const looseShapes = targets.filter((t) => isLoose(t) && t.layers[0].kind === 'shape').length;
    if (looseText > 0) out.push({ key: LOOSE, label: looseText === 1 ? 'Selected text layer' : `${looseText} selected text layers`, layers: looseText, source: fallbackSource, ...sample((t, l) => isLoose(t) && l.kind === undefined, { fallback: fallbackSource }) });
    if (looseShapes > 0 && forShapes.length > 0) out.push({ key: LOOSE_SHAPE, label: looseShapes === 1 ? 'Selected shape' : `${looseShapes} selected shapes`, layers: looseShapes, source: shapeSource, ...sample((t, l) => isLoose(t) && l.kind === 'shape', { fallbackShape: shapeSource }) });
    return out;
  }, [plan, planOptions, rowAt, found, mapping, ordered, card, targets, fallbackSource, shapeSource, sources]);

  const open = openKey === null ? (sources.length > 0 ? (rows.filter((r) => r.source === LEAVE)[0]?.key ?? '') : '') : openKey;
  const used = rows.map((r) => r.source);
  const hasGenerator = (id: GeneratorId) => mode === 'generators' && used.indexOf(id) !== -1;
  const labelOf = (id: string) => sources.filter((s) => s.id === id)[0]?.label ?? id;

  const choose = (key: string, source: string) => {
    if (key === LOOSE) setFallback(source);
    else if (key === LOOSE_SHAPE) setShapes(source);
    else setChosen({ ...chosen, [`${mode}:${key}`]: source });
    if (source === LEAVE || mode === 'generators') setOpenKey('');
    else setOpenKey(key);
  };

  const takeSource = (next: Loaded) => {
    setLoaded(next);
    setProblem('');
    const { rows: table } = currentRows(next);
    const content = rowsToText(table);
    if (next.tables[next.at].name !== 'Pictures') setText(content.length <= EDIT_CHARS ? content : '');
    // The same source as last time brings back the choices made for its columns.
    if (last && sourceId(last.saved.ref) === sourceId(next.ref) && Object.keys(chosen).length === 0) {
      setChosen(last.saved.chosen);
      setUses(last.saved.uses);
    }
  };
  const typeRows = (next: string) => {
    setText(next);
    setPicking(true);
    if (next.trim() === '') {
      setLoaded(null);
      setProblem('');
      return;
    }
    try {
      setLoaded(openText(next, loaded));
      setProblem('');
    } catch (err) {
      setLoaded(null);
      setProblem(err instanceof Error ? err.message : 'Could not read that data.');
    }
  };

  /** Read the last source again and select what was filled from it, so one press of Fill brings it up to date. */
  const refresh = async () => {
    if (!last) return;
    const { ref } = last.saved;
    patch({ mode: 'data' });
    if (last.filled > 0) await client.call('populate.selectFilled', { source: sourceId(ref) });
    setFrom('same');
    if (ref.kind === 'rows') {
      setPicking(true);
      toast(`Drop ${ref.name} again to refresh these layers.`);
      return;
    }
    const next = await loader.load(ref);
    if (next) takeSource(next);
  };

  const apply = async () => {
    if (!plan || changes.length === 0) return;
    setBusy(true);
    setProgress(0);
    try {
      const wanted = changes.filter((c) => c.use === 'image').map((c) => c.after);
      const names = wanted.filter((name, i) => wanted.indexOf(name) === i);
      const hashes: Record<string, string> = {};
      let unread = 0;
      for (let i = 0; i < names.length; i++) {
        const raw = (pictures || []).filter((p) => p.name === names[i])[0];
        try {
          const [made] = await client.call('populate.pictures', { pictures: [{ name: names[i], bytes: await pictureForFigma(raw) }] });
          if (made.hash !== '') hashes[names[i]] = made.hash;
          else unread++;
        } catch (_err) {
          unread++;
        }
        setProgress(((i + 1) / names.length) * 0.5);
      }
      const ready = changes.filter((c) => c.use !== 'image' || hashes[c.after] !== undefined);
      const done = await client.call('populate.apply', {
        changes: ready.map((c) =>
          c.use === undefined || c.use === 'text'
            ? { id: c.id, text: c.after }
            : { id: c.id, use: c.use, property: c.property, value: c.use === 'image' ? hashes[c.after] : c.use === 'visible' ? String(c.after === SHOWN) : c.after },
        ),
        source: origin,
        rows: data ? plan.rows.map((r) => ({ id: r.id, row: keys[r.index % keys.length] })) : [],
      });
      if (loaded) {
        const saved: SavedSource = { ref: loaded.ref, chosen, uses };
        await client.call('source.remember', { tool: 'populate', saved });
        await recall();
      }
      const notes: string[] = [];
      if (done.untied > 0) notes.push(`${done.untied} replaced a variable`);
      if (done.missingFont > 0) notes.push(`${pluralize(done.missingFont, 'layer')} skipped for a missing font`);
      if (done.gone > 0) notes.push(`${pluralize(done.gone, 'layer')} no longer there`);
      if (done.refused > 0) notes.push(`${pluralize(done.refused, 'change')} not allowed by the layer`);
      if (unread > 0) notes.push(`${pluralize(unread, 'picture')} could not be read`);
      toast(`Made ${pluralize(done.changed, 'change')}${notes.length > 0 ? `. ${notes.join(', ')}.` : ''}`, done.changed === 0);
      await rescan();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not fill the layers.', true);
    }
    setBusy(false);
  };

  const tag = (label: string) =>
    client.call('populate.tag', { tag: tagFor(label) }).then(
      (done) => {
        const count = done.tagged + done.removed;
        toast(count > 0 ? `${done.removed > 0 ? 'Untagged' : 'Tagged'} ${pluralize(count, 'layer')}${done.locked > 0 ? `. ${pluralize(done.locked, 'layer')} inside instances cannot be renamed.` : ''}` : 'These layers cannot be renamed.', count === 0);
        void rescan();
      },
      (err: Error) => toast(err.message, true),
    );
  const isTagged = (label: string) => targets.length > 0 && targets.every((t) => tagsOf(t.name).some((name) => fieldKey(name) === fieldKey(label)));

  const tagger = sources.length > 0 && targets.length > 0 && (
    <>
      <SectionHeader inset title="Tag the selected layers" />
      <div class="copy-under">
        <div class="k-chips">
          {sources.map((s) => (
            <Chip key={s.id} selected={isTagged(s.label)} title={`Add ${tagFor(s.label)} to the name of each selected layer`} onClick={() => tag(s.label)}>
              {tagFor(s.label)}
            </Chip>
          ))}
        </div>
      </div>
    </>
  );

  const showPicker = mode === 'data' && (picking || !data);
  const problems = plan ? plan.problems : [];
  const missing = problems.map((p) => `${p.layer} “${p.value}”`).filter((line, i, all) => all.indexOf(line) === i);

  return (
    <>
      <div class="copy-top">
        <Segmented value={mode} options={MODES} onChange={(next) => patch({ mode: next })} />
        {last && last.filled > 0 && !loaded && (
          <Row
            lead={<IconTile icon="refresh" tone="neutral" />}
            title={last.saved.ref.name}
            sub={`${pluralize(last.filled, 'layer')} filled before`}
            trail={
              <Button size="s" disabled={loader.busy} onClick={() => void refresh()}>
                Refresh from source
              </Button>
            }
          />
        )}
        {mode === 'data' && (
          <DataSource
            loader={loader}
            loaded={loaded}
            onLoad={takeSource}
            text={text}
            onText={typeRows}
            open={showPicker}
            onOpen={setPicking}
            last={last && last.filled === 0 ? last.saved.ref : null}
            placeholder={'name,photo,active\nAda Radcliffe,ada.jpg,yes'}
          />
        )}
        {(problem !== '' || parsed.error !== '') && <Notice kind="warn">{problem || parsed.error}</Notice>}
        {busy && <Progress value={progress} />}
      </div>

      <Body flush>
        {scan && targets.length === 0 && <Empty icon="text" title="Select the layers to fill" hint="Select cards, rows, shapes or text layers. A layer named like a field, such as #name, {email} or just Email, is filled." />}
        {card && rows.length === 0 && sources.length > 0 && <Empty icon="tag" title="No field names in the selection" hint="Select the layers inside your cards and tag them below, then select the cards again." />}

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
              const isOpen = open === r.key;
              const use = r.change ? r.change.use || 'text' : null;
              const icon: IconName = r.source === LEAVE || !use ? iconOf(r.layer) : mode === 'data' ? USE_ICONS[use] : SOURCE_ICONS[r.source as GeneratorId];
              const choices = r.layer && mode === 'data' && r.source !== LEAVE && r.key !== LOOSE && r.key !== LOOSE_SHAPE ? usesFor(r.layer) : [];
              return (
                <div key={r.key}>
                  <Row
                    lead={<IconTile icon={icon} tone={r.source === LEAVE ? 'neutral' : 'brand'} />}
                    title={r.label}
                    sub={r.layer ? nowOf(r.layer, r.change) : ''}
                    hint={r.source === LEAVE ? `${pluralize(r.layers, 'layer')} left as is` : `${pluralize(r.layers, 'layer')} filled with ${labelOf(r.source)}`}
                    selected={isOpen}
                    onClick={sources.length > 0 ? () => setOpenKey(isOpen ? '' : r.key) : undefined}
                    trail={
                      sources.length > 0 ? (
                        <>
                          {r.change ? (
                            <Value change={r.change} url={urlOf} />
                          ) : r.problem ? (
                            <Badge kind="warn">{PROBLEMS[r.problem.reason]}</Badge>
                          ) : (
                            <Badge>{r.source === LEAVE ? 'Left as is' : r.layer && r.layer.hidden ? 'Hidden' : 'No data'}</Badge>
                          )}
                          <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={12} class="k-muted" />
                        </>
                      ) : undefined
                    }
                  />
                  {isOpen && (
                    <div class="copy-under">
                      <div class="k-chips">
                        {(r.key === LOOSE_SHAPE ? forShapes : sources).map((s) => (
                          <Chip key={s.id} selected={s.id === r.source} onClick={() => choose(r.key, s.id)}>
                            {s.label}
                          </Chip>
                        ))}
                        <Chip selected={r.source === LEAVE} onClick={() => choose(r.key, LEAVE)}>
                          Leave as is
                        </Chip>
                      </div>
                      {choices.length > 1 && <Segmented value={uses[r.key] || use || choices[0]} options={choices.map((u) => ({ value: u, label: USE_LABELS[u] }))} onChange={(next) => setUses({ ...uses, [r.key]: next })} />}
                    </div>
                  )}
                </div>
              );
            })}

            {sources.length > 0 && (
              <>
                <SectionHeader inset title="Details" />
                <div class="copy-options">
                  {known > 0 && <Segmented label="Rows" value={from} options={ROWS_FROM} onChange={setFrom} />}
                  {!same && ordered.length > 1 && <Select label="Order" value={settings.order} options={ORDERS} onChange={(order) => patch({ order })} />}
                  {!same && <NumberField label="Start at row" value={startRow} min={1} step={1} onInput={(n) => setStartRow(Math.max(1, Math.round(n)))} />}
                  {hasGenerator('date') && <Select label="Dates" value={generate.dateFormat} options={DATES} onChange={(dateFormat) => patch({ generate: { ...generate, dateFormat } })} />}
                  {hasGenerator('time') && <Segmented label="Times" value={generate.clock} options={CLOCKS} onChange={(clock) => patch({ generate: { ...generate, clock } })} />}
                  {hasGenerator('price') && <Field label="Currency" value={generate.currency} onInput={(currency) => patch({ generate: { ...generate, currency } })} />}
                  {mode === 'generators' && <NumberField label="Seed" value={settings.seed} min={0} step={1} onInput={(seed) => patch({ seed: Math.max(0, Math.round(seed)) })} />}
                  {mode === 'data' && !same && <Toggle label="Start again when the rows run out" checked={settings.repeat} onChange={(repeat) => patch({ repeat })} />}
                </div>
              </>
            )}
          </>
        )}
        {tagger}

        {(plan && (plan.withoutRow > 0 || plan.withoutField > 0 || problems.length > 0)) || (scan && (scan.hidden > 0 || scan.truncated)) ? (
          <div class="copy-pad">
            {problems.length > 0 && (
              <Notice kind="warn">
                {pluralize(problems.length, 'cell')} cannot be used and will be left out: {missing.slice(0, 3).join(', ')}
                {missing.length > 3 ? ` and ${missing.length - 3} more` : ''}.
              </Notice>
            )}
            {plan && plan.withoutRow > 0 && (
              <Notice kind="warn">
                {pluralize(plan.withoutRow, 'selected layer')} left as is, {same ? 'because its row is no longer in the data.' : 'because the data ran out. Add rows, or let them start again.'}
              </Notice>
            )}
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
          {changes.length > 0 ? `Fill ${pluralize(layerCount, 'layer')}` : 'Fill'}
        </Button>
      </Footer>
    </>
  );
}
