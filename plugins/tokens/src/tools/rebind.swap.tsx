// Rebind, the Swap tab: every variable and style the layers use, each with what will take its place. A whole
// collection, theme or library can be mapped to another by name, and any row can be set by hand.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Checkbox, Chips, Empty, Field, Footer, Icon, IconButton, Notice, Progress, Readout, Segmented, Select, useSelection, useToast, type ChipOption, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Dock, DockLine } from '../components/parts';
import { TargetLead, targetText, VariablePicker } from '../components/VariablePicker';
import { More } from '../components/vars';
import { matchByName } from '../lib/swap';
import type { Place } from './bindings.main';
import type { SwapPair, SwapResult, SwapRow, SwapScan, SwapSource, SwapTarget } from './rebind.main';

type Scope = 'selection' | 'page';
type Filter = 'all' | 'variables' | 'styles' | 'library' | 'missing';

const SCOPES: ReadonlyArray<Option<Scope>> = [
  { value: 'page', label: 'Page' },
  { value: 'selection', label: 'Selection' },
];
const PLACE_WORD: Partial<Record<Place, string>> = {
  fill: 'Fill',
  stroke: 'Stroke',
  effect: 'Effect',
  grid: 'Grid',
  text: 'Text',
  gap: 'Gap',
  padding: 'Padding',
  radius: 'Radius',
  size: 'Size',
  width: 'Stroke width',
  opacity: 'Opacity',
  visible: 'Visibility',
  content: 'Content',
  prototype: 'Prototype',
  motion: 'Motion',
};
const ALL = '__all';
const NO_MAP = '__none';
/** Set by hand to stay as it is, whatever the map says. */
const LEAVE = '__leave';
const PAGE = 100;

const placesText = (row: SwapRow): string =>
  (Object.keys(row.places) as Place[])
    .map((p) => `${PLACE_WORD[p] || 'Property'} ${row.places[p]}`)
    .join(' · ');

export function SwapVariables() {
  const toast = useToast();
  const selection = useSelection();
  const [scope, setScope] = useState<Scope>(selection.count > 0 ? 'selection' : 'page');
  const [scan, setScan] = useState<SwapScan | null>(null);
  const [sources, setSources] = useState<ReadonlyArray<SwapSource>>([]);
  const [libraryProblem, setLibraryProblem] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE);
  const [mapFrom, setMapFrom] = useState(ALL);
  const [mapTo, setMapTo] = useState(NO_MAP);
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [byHand, setByHand] = useState<Record<string, string | null>>({});
  const [choosing, setChoosing] = useState<SwapRow | null>(null);
  const [inInstances, setInInstances] = useState(false);
  const [definitions, setDefinitions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState(0);
  const [progress, setProgress] = useState(-1);
  const [result, setResult] = useState<SwapResult | null>(null);

  const read = (next: Scope = scope) => {
    setBusy(true);
    setSeen(0);
    return client
      .call('rebind.swapScan', { scope: next })
      .then(setScan, (err: Error) => {
        setScan(null);
        toast(err.message, true);
      })
      .then(() => setBusy(false));
  };
  const readSources = () =>
    client.call('rebind.sources').then(
      (r) => {
        setSources((now) => r.sources.map((s) => (s.targets === null ? now.find((x) => x.id === s.id) || s : s)));
        setLibraryProblem(r.libraryProblem || '');
      },
      (err: Error) => toast(err.message, true),
    );
  useEffect(() => {
    read();
    readSources();
    return client.on<{ scanned?: number; done?: number; total?: number }>('rebind.progress', (p) => {
      if (p.scanned !== undefined) setSeen(p.scanned);
      if (p.done !== undefined && p.total) setProgress(p.done / p.total);
    });
  }, []);

  const load = (id: string) => {
    client.call('rebind.library', { id }).then(
      (targets) => setSources((now) => now.map((s) => (s.id === id ? { ...s, targets } : s))),
      (err: Error) => {
        setSources((now) => now.map((s) => (s.id === id ? { ...s, targets: [] } : s)));
        toast(err.message, true);
      },
    );
  };
  const target = sources.find((s) => s.id === mapTo);
  useEffect(() => {
    if (target && target.targets === null) load(target.id);
  }, [mapTo, target]);

  const rows = scan ? scan.rows : [];
  const groups = useMemo(() => Array.from(new Set(rows.filter((r) => !r.missing).map((r) => r.group))).sort(), [rows]);
  const from = groups.indexOf(mapFrom) === -1 ? ALL : mapFrom;
  const byId = useMemo(() => {
    const out = new Map<string, SwapTarget>();
    for (const s of sources) for (const t of s.targets || []) out.set(t.id, t);
    return out;
  }, [sources]);
  const mapped = useMemo(() => {
    if (!target || !target.targets) return new Map<string, string>();
    const used = rows.filter((r) => !r.missing && (from === ALL || r.group === from));
    return matchByName(used, target.targets, { find: find.trim(), replace: replace.trim() });
  }, [rows, target, from, find, replace]);

  /** What a row becomes: an id, null for detached, undefined for no change. */
  const nextOf = (row: SwapRow): string | null | undefined => {
    const hand = byHand[row.id];
    if (hand !== undefined) return hand === LEAVE ? undefined : hand;
    const auto = mapped.get(row.id);
    return auto === row.id ? undefined : auto;
  };
  const pairs: SwapPair[] = [];
  let uses = 0;
  let inner = 0;
  for (const row of rows) {
    const to = nextOf(row);
    if (to === undefined) continue;
    pairs.push({ from: row.id, to });
    uses += row.layers;
    inner += row.inInstances;
  }
  const inMap = rows.filter((r) => !r.missing && (from === ALL || r.group === from));
  const unmatched = target && target.targets ? inMap.filter((r) => !mapped.has(r.id)).length : 0;

  if (choosing) {
    const close = () => setChoosing(null);
    const put = (to: string | null) => {
      setByHand({ ...byHand, [choosing.id]: to });
      close();
    };
    return (
      <VariablePicker
        title={choosing.missing ? 'Replace a deleted one with' : `Replace ${choosing.name} with`}
        type={choosing.type}
        not={choosing.id}
        sources={sources}
        onLoad={load}
        onPick={(t) => put(t ? t.id : null)}
        onLeave={() => put(LEAVE)}
        onClose={close}
      />
    );
  }

  const shown = rows.filter((r) => (filter === 'all' ? true : filter === 'variables' ? r.kind === 'variable' && !r.missing : filter === 'styles' ? r.kind === 'style' && !r.missing : filter === 'library' ? r.library : r.missing));
  const count = (test: (r: SwapRow) => boolean) => rows.filter(test).length;
  const filters: ChipOption<Filter>[] = [
    { value: 'all', label: 'All', count: rows.length },
    { value: 'variables', label: 'Variables', count: count((r) => r.kind === 'variable' && !r.missing) },
    { value: 'styles', label: 'Styles', count: count((r) => r.kind === 'style' && !r.missing) },
  ];
  if (count((r) => r.library) > 0) filters.push({ value: 'library', label: 'Library', count: count((r) => r.library) });
  if (count((r) => r.missing) > 0) filters.push({ value: 'missing', label: 'Deleted', count: count((r) => r.missing) });

  const run = () => {
    if (busy || pairs.length === 0) return;
    setBusy(true);
    client
      .call('rebind.swap', { scope, pairs, inInstances, definitions })
      .then(
        (done) => {
          setResult(done);
          setByHand({});
          toast(`Changed ${pluralize(done.changed, 'use')} on ${pluralize(done.layers, 'layer')}`);
          readSources();
        },
        (err: Error) => toast(err.message, true),
      )
      .then(() => {
        setProgress(-1);
        return read();
      });
  };

  const focus = (row: SwapRow) => {
    client.call('rebind.swapFocus', { id: row.id }).then(
      (n) => toast(`Selected ${pluralize(n, 'layer')}`),
      (err: Error) => toast(err.message, true),
    );
  };

  const line = (row: SwapRow) => {
    const to = nextOf(row);
    const next = to ? byId.get(to) : undefined;
    return (
      <div key={row.id} class="tokens-swap">
        <button type="button" class="tokens-swap-from" title={`${row.group} / ${row.name}\n${targetText(row)}\n${placesText(row)}\nSelect the layers`} onClick={() => focus(row)}>
          {row.missing ? <span class="tokens-dab is-none" /> : <TargetLead target={row} />}
          <span class="k-crow-text">
            <span class="k-crow-title">{row.name}</span>
            <span class="k-crow-sub">{placesText(row)}</span>
          </span>
        </button>
        <Icon name="arrow-right" size={12} class="k-muted" />
        <button type="button" class={`tokens-swap-to${to === undefined ? ' is-empty' : ''}`} title={next ? next.name : 'Pick a replacement'} onClick={() => setChoosing(row)}>
          {next && <TargetLead target={next} />}
          {to === null && <Icon name="unlink" size={14} />}
          <span class="k-clip">{to === null ? 'Detach' : next ? next.name : byHand[row.id] === LEAVE ? 'Leave' : 'Replace'}</span>
          <Icon name="chevron-down" size={12} />
        </button>
      </div>
    );
  };

  const sourceLabel = (s: SwapSource) => (s.library ? `${s.library} / ${s.name}` : s.name);
  return (
    <>
      <Body>
        <Readout value={scan ? rows.length.toLocaleString('en') : '–'} caption={`in use ${scope === 'page' ? 'on this page' : 'in the selection'}`}>
          <div class="k-line">
            <Segmented
              value={scope}
              options={SCOPES}
              onChange={(next) => {
                setScope(next);
                setResult(null);
                read(next);
              }}
            />
            <IconButton icon="refresh" label="Read the layers again" disabled={busy} onClick={() => read()} />
          </div>
        </Readout>
        {busy && <Progress value={progress >= 0 ? progress : undefined} />}
        {result && (
          <Notice>
            Changed {pluralize(result.changed, 'use')} on {pluralize(result.layers, 'layer')}
            {result.styles + result.variables > 0 ? `, ${pluralize(result.styles, 'style')} and ${pluralize(result.variables, 'variable')}` : ''}.
            {result.inInstances > 0 ? ` ${pluralize(result.inInstances, 'layer')} inside instances were left as they are.` : ''}
            {result.missingFonts > 0 ? ` ${result.missingFonts} on text with a missing font were skipped.` : ''}
            {result.kept > 0 ? ` ${result.kept} have no plain value to keep, so they stay bound.` : ''}
            {result.failed > 0 ? ` ${result.failed} could not be changed.` : ''}
            {result.notes.length > 0 ? ` ${result.notes.join(' ')}` : ''}
          </Notice>
        )}
        {scan && rows.length === 0 && <Empty icon="link" title="No variables or styles here" hint="These layers use raw values only. The Raw values tab finds variables that match them." />}
        {rows.length > 0 && (
          <>
            <div class="tokens-tight">
              <Chips value={filter} options={filters} onChange={setFilter} />
            </div>
            <div>
              {shown.slice(0, limit).map(line)}
              <More shown={limit} total={shown.length} onMore={() => setLimit(limit + 200)} />
            </div>
          </>
        )}
        {scan && rows.length > 0 && (
          <Notice>
            {unmatched > 0 ? `${unmatched} have no namesake in ${target ? target.name : ''} and stay as they are. ` : ''}
            Styles can be swapped for styles of this file only. Figma does not give plugins a list of library styles.
            {libraryProblem !== '' ? ` Library variables could not be listed: ${libraryProblem}` : ''}
          </Notice>
        )}
      </Body>
      {rows.length > 0 && (
        <Dock>
          <DockLine>
            <Select hint="Which ones to map" value={from} options={[{ value: ALL, label: 'Everything in use' }].concat(groups.map((g) => ({ value: g, label: g })))} onChange={setMapFrom} />
            <Select hint="Map them by name to" value={mapTo} options={[{ value: NO_MAP, label: 'Map by name to' }].concat(sources.map((s) => ({ value: s.id, label: sourceLabel(s) })))} onChange={setMapTo} />
          </DockLine>
          {target && (
            <DockLine>
              <Field value={find} placeholder="Find in name: Light" onInput={setFind} />
              <Field value={replace} placeholder="Look for: Dark" onInput={setReplace} />
            </DockLine>
          )}
          <DockLine>
            <Checkbox checked={inInstances} onChange={setInInstances}>
              Inside instances
            </Checkbox>
            <Checkbox checked={definitions} onChange={setDefinitions}>
              In styles and variables
            </Checkbox>
          </DockLine>
        </Dock>
      )}
      <Footer meta={busy ? `Reading · ${seen.toLocaleString('en')} layers` : pairs.length > 0 ? `${pluralize(uses, 'layer')}${inner > 0 && !inInstances ? ` · ${inner} in instances` : ''}` : scan ? `${scan.scanned.toLocaleString('en')} layers read` : ''}>
        <Button variant="primary" disabled={busy || pairs.length === 0} onClick={run}>
          {pairs.length > 0 && pairs.every((p) => p.to === null) ? 'Detach' : 'Swap'} {pairs.length > 0 ? pairs.length : ''}
        </Button>
      </Footer>
    </>
  );
}
