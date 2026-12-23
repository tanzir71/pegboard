// Usage, UI side: every variable and style with what uses it. Opens on the current page; the whole file is read only
// when asked for, because every page has to be loaded for it.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Checkbox, Chips, Empty, Footer, Icon, IconButton, Notice, Progress, Readout, Row, SearchField, Segmented, Select, useOpenTool, useToast, type ChipOption, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Problems } from '../components/Problems';
import { More, StyleLead, VarLead, varText } from '../components/vars';
import type { Problem } from '../lib/plan';
import { blockersOf, pathGroup, type StyleInfo, type UsageItem, type UsageKind } from '../lib/usage';
import { indexVars } from '../lib/vars';
import type { UsagePlaces, UsageScan, UsageScope } from './usage.main';

type Filter = 'all' | 'unused' | 'once' | 'twins' | 'broken';
type KindFilter = 'all' | 'variables' | 'styles' | UsageKind;

const SCOPES: ReadonlyArray<Option<UsageScope>> = [
  { value: 'page', label: 'Page' },
  { value: 'file', label: 'Whole file' },
];
const KIND_LABEL: Record<UsageKind, string> = { color: 'Colours', number: 'Numbers', string: 'Text values', boolean: 'True or false', other: 'Other variables', paint: 'Colour styles', text: 'Text styles', effect: 'Effect styles', grid: 'Grid styles' };
const STYLE_KINDS: ReadonlyArray<UsageKind> = ['paint', 'text', 'effect', 'grid'];
const isStyle = (kind: UsageKind) => STYLE_KINDS.indexOf(kind) !== -1;
const PLACES = 30;
const PAGE = 100;

export function Usage() {
  const toast = useToast();
  const openTool = useOpenTool();
  const [scan, setScan] = useState<UsageScan | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [kind, setKind] = useState<KindFilter>('all');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState('');
  const [where, setWhere] = useState<UsagePlaces | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [keepers, setKeepers] = useState<Record<string, string>>({});
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState('');
  const [kept, setKept] = useState<ReadonlyArray<Problem>>([]);

  const read = (scope: UsageScope) => {
    setBusy(true);
    setAsking(false);
    setSeen(0);
    setOpen('');
    return client
      .call('usage.scan', { scope })
      .then(
        (next) => {
          setScan(next);
          setPicked(new Set());
          setKeepers({});
          setLeft(new Set());
        },
        (err: Error) => toast(err.message, true),
      )
      .then(() => setBusy(false));
  };
  useEffect(() => {
    read('page');
    return client.on<{ seen: number }>('usage.progress', (p) => setSeen(p.seen));
  }, []);

  const ix = useMemo(() => (scan ? indexVars(scan.file) : null), [scan]);
  const styles = useMemo(() => {
    const out = new Map<string, StyleInfo>();
    if (scan) for (const s of scan.styles) out.set(s.id, s);
    return out;
  }, [scan]);
  const byId = useMemo(() => {
    const out = new Map<string, UsageItem>();
    if (scan) for (const i of scan.items) out.set(i.id, i);
    return out;
  }, [scan]);

  const whole = scan !== null && scan.scope === 'file';
  const items = scan ? scan.items : [];
  const q = search.trim().toLowerCase();
  const fits = (i: UsageItem) => (kind === 'all' || kind === i.kind || (kind === 'styles' && isStyle(i.kind)) || (kind === 'variables' && !isStyle(i.kind))) && (q === '' || i.name.toLowerCase().indexOf(q) !== -1);
  const inKind = items.filter(fits);
  const unused = inKind.filter((i) => i.total === 0);
  const sets = (scan ? scan.twins : []).filter((t) => t.ids.some((id) => fits(byId.get(id) as UsageItem)));
  const broken = inKind.filter((i) => i.broken !== null);
  const missing = scan && kind === 'all' && q === '' ? scan.missing : [];
  const rows = filter === 'unused' ? unused : filter === 'once' ? inKind.filter((i) => i.total === 1) : filter === 'broken' ? broken : inKind.slice().sort((a, b) => b.total - a.total);
  const filters: ReadonlyArray<ChipOption<Filter>> = [
    { value: 'all', label: 'All' },
    { value: 'unused', label: whole ? 'Unused' : 'Not here', count: unused.length },
    { value: 'once', label: 'Once', count: inKind.filter((i) => i.total === 1).length },
    { value: 'twins', label: 'Duplicates', count: sets.reduce((sum, t) => sum + t.ids.length - 1, 0) },
    { value: 'broken', label: 'Broken', count: broken.length + missing.length },
  ];
  const kinds: Array<Option<KindFilter>> = [{ value: 'all', label: 'Everything' }, { value: 'variables', label: 'Variables' }, { value: 'styles', label: 'Styles' }];
  for (const k of Object.keys(KIND_LABEL) as UsageKind[]) if (items.some((i) => i.kind === k)) kinds.push({ value: k, label: KIND_LABEL[k] });

  const lead = (i: UsageItem) => {
    const style = styles.get(i.id);
    if (style) return <StyleLead kind={style.kind} preview={style.preview} />;
    const v = ix ? ix.byId.get(i.id) : undefined;
    const c = v && ix ? ix.collections.get(v.collectionId) : undefined;
    const mode = c ? c.modes.find((m) => m.id === c.defaultModeId) : undefined;
    return ix && v && c ? <VarLead ix={ix} value={v.values[c.defaultModeId]} mode={mode ? mode.name : ''} type={v.type} /> : null;
  };
  const valueLine = (i: UsageItem): string => {
    const style = styles.get(i.id);
    if (style) return style.preview.note;
    const v = ix ? ix.byId.get(i.id) : undefined;
    const c = v && ix ? ix.collections.get(v.collectionId) : undefined;
    return ix && v && c ? varText(ix, v.values[c.defaultModeId]) : '';
  };

  const show = (id: string) => {
    if (open === id) {
      setOpen('');
      return;
    }
    setOpen(id);
    setWhere(null);
    client.call('usage.where', { id, limit: PLACES }).then(setWhere, (err: Error) => toast(err.message, true));
  };
  const focus = (id: string, layer?: string) => {
    client.call('usage.focus', { id, layer }).then(
      (r) => toast(r.elsewhere > 0 ? `Selected ${r.selected}. ${r.elsewhere} more are on other pages` : `Selected ${pluralize(r.selected, 'layer')}`),
      (err: Error) => toast(err.message, true),
    );
  };

  const after = (text: string, problems: ReadonlyArray<Problem>) => {
    setNote(text);
    setKept(problems);
    toast(text);
    return read('file');
  };
  const remove = () => {
    if (busy || picked.size === 0) return;
    setBusy(true);
    client.call('usage.remove', { ids: Array.from(picked) }).then(
      (done) => after(`Deleted ${done.deleted}. Undo brings them back.`, done.kept),
      (err: Error) => {
        toast(err.message, true);
        setBusy(false);
      },
    );
  };
  const setKey = (ids: ReadonlyArray<string>) => ids.slice().sort().join();
  const merging = sets.filter((t) => !left.has(setKey(t.ids)));
  const copies = merging.reduce((sum, t) => sum + t.ids.length - 1, 0);
  const merge = () => {
    if (busy || copies === 0) return;
    setBusy(true);
    client
      .call('usage.merge', {
        sets: merging.map((t) => {
          const keep = keepers[setKey(t.ids)] || t.ids[0];
          return { keep, drop: t.ids.filter((id) => id !== keep) };
        }),
      })
      .then(
        (done) => after(`Merged ${done.merged}. ${pluralize(done.uses, 'use')} on ${pluralize(done.layers, 'layer')} and ${pluralize(done.references, 'reference')} moved over.`, done.kept),
        (err: Error) => {
          toast(err.message, true);
          setBusy(false);
        },
      );
  };

  const details = (i: UsageItem) => (
    <div class="tokens-nest">
      {i.broken && <Notice kind="warn">{i.broken}.</Notice>}
      {i.variables.map((name) => (
        <Row key={`v:${name}`} compact lead={<Icon name="variable" size={14} class="k-muted" />} title={name} trail={<span class="k-muted">Variable</span>} />
      ))}
      {i.styles.map((name) => (
        <Row key={`s:${name}`} compact lead={<Icon name="swatches" size={14} class="k-muted" />} title={name} trail={<span class="k-muted">Style</span>} />
      ))}
      {where === null && i.uses.layers + i.uses.inInstances + i.uses.prototypes > 0 && <Progress />}
      {where && where.places.map((p) => <Row key={p.id} compact lead={<Icon name="layers" size={14} class="k-muted" />} title={p.name} hint={p.path} trail={<span class="k-muted">{whole ? p.page : ''}</span>} onClick={() => focus(i.id, p.id)} />)}
      {where && where.total > 0 && (
        <div class="k-line tokens-nest-end">
          <Button size="s" icon="focus" onClick={() => focus(i.id)}>
            Select {where.total}
          </Button>
          {where.total > where.places.length && <span class="k-muted">{where.total - where.places.length} more not listed</span>}
        </div>
      )}
      {i.total === 0 && <div class="k-muted tokens-nest-end">{whole ? 'No layer, style, variable or interaction in this file uses it.' : 'Nothing on this page uses it. Other pages were not read.'}</div>}
    </div>
  );

  const itemRow = (i: UsageItem) => (
    <div key={i.id}>
      <Row
        lead={lead(i)}
        title={i.name}
        sub={`${i.group} · ${blockersOf(i) || (whole ? 'not used' : 'not on this page')}`}
        hint={`${pathGroup(i)}\n${valueLine(i)}`}
        checked={picked.has(i.id)}
        onCheck={
          filter === 'unused' && whole
            ? (on) => {
                const next = new Set(picked);
                if (on) next.add(i.id);
                else next.delete(i.id);
                setPicked(next);
              }
            : undefined
        }
        onClick={() => show(i.id)}
        trail={i.broken ? <Badge kind="warn">Broken</Badge> : <span class="k-data">{i.total}</span>}
      />
      {open === i.id && details(i)}
    </div>
  );

  const total = scan ? scan.items.length : 0;
  const spare = items.filter((i) => i.total === 0).length;

  return (
    <>
      <Body>
        <Readout value={scan ? (total - spare).toLocaleString('en') : '–'} caption={scan && total === 0 ? 'variables and styles' : scan ? `of ${total} used ${whole ? 'in this file' : 'on this page'}` : 'Reading the page'}>
          <div class="k-line">
            <Segmented value={asking || whole ? 'file' : 'page'} options={SCOPES} onChange={(next) => (next === 'page' ? read('page') : scan && scan.allPages > 1 ? setAsking(true) : read('file'))} />
            <IconButton icon="refresh" label="Count again" disabled={busy} onClick={() => read(whole ? 'file' : 'page')} />
          </div>
        </Readout>
        {asking && scan && (
          <Notice>
            <div class="k-stack">
              <span>This loads all {scan.allPages} pages. In a large file that can take a minute.</span>
              <div class="k-line">
                <Button size="s" onClick={() => read('file')}>
                  Load all pages
                </Button>
                <Button size="s" variant="quiet" onClick={() => setAsking(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          </Notice>
        )}
        {busy && <Progress />}
        {note !== '' && <Notice>{note}</Notice>}
        <Problems title="Kept" problems={kept} />
        {scan && total === 0 && <Empty icon="chart-bar" title="No variables or styles here" hint="This file has none of its own. Library ones are counted under Rebind, Swap." />}
        {scan && total > 0 && (
          <>
            <div class="tokens-tight">
              <Chips
                value={filter}
                options={filters}
                onChange={(next) => {
                  setFilter(next);
                  setOpen('');
                  setLimit(PAGE);
                }}
              />
            </div>
            <div class="k-line">
              <SearchField value={search} onInput={setSearch} />
              <Select hint="Kind" value={kind} options={kinds} onChange={setKind} />
            </div>

            {filter === 'unused' && whole && unused.length > 0 && (
              <Checkbox checked={unused.every((i) => picked.has(i.id))} onChange={(on) => setPicked(new Set(on ? unused.map((i) => i.id) : []))}>
                <span class="k-muted">All {unused.length}</span>
              </Checkbox>
            )}

            {filter !== 'twins' && (
              <div>
                {filter === 'broken' &&
                  missing.map((m) => (
                    <Row
                      key={m.id}
                      lead={<span class="tokens-dab is-none" />}
                      title={m.kind === 'style' ? 'Deleted style' : 'Deleted variable'}
                      sub={`${pluralize(m.layers, 'layer')} still ${m.layers === 1 ? 'carries' : 'carry'} it`}
                      hint="Select the layers"
                      onClick={() => focus(m.id)}
                      trail={
                        <Button size="s" onClick={() => openTool('rebind', 'swap')}>
                          Swap
                        </Button>
                      }
                    />
                  ))}
                {rows.slice(0, limit).map(itemRow)}
                <More shown={limit} total={rows.length} onMore={() => setLimit(limit + 200)} />
              </div>
            )}

            {filter === 'twins' &&
              sets.slice(0, limit).map((t) => {
                const key = setKey(t.ids);
                const keep = keepers[key] || t.ids[0];
                const members = t.ids.map((id) => byId.get(id) as UsageItem);
                const moving = members.filter((m) => m.id !== keep).reduce((sum, m) => sum + m.total, 0);
                return (
                  <div key={key} class="tokens-set">
                    <div class="k-line">
                      <Checkbox
                        checked={!left.has(key)}
                        onChange={(on) => {
                          const next = new Set(left);
                          if (on) next.delete(key);
                          else next.add(key);
                          setLeft(next);
                        }}
                      >
                        <span class="k-labeltext">{valueLine(members[0])}</span>
                      </Checkbox>
                      <span class="k-muted">{moving === 0 ? 'Nothing has to move' : `${pluralize(moving, 'use')} ${moving === 1 ? 'moves' : 'move'}`}</span>
                    </div>
                    {members.map((m) => (
                      <Row
                        key={m.id}
                        lead={lead(m)}
                        title={m.name}
                        sub={`${m.group} · ${blockersOf(m) || (whole ? 'not used' : 'not on this page')}`}
                        hint={m.id === keep ? 'This one stays' : 'Keep this one instead'}
                        onClick={() => setKeepers({ ...keepers, [key]: m.id })}
                        trail={m.id === keep ? <Badge kind="pass">Keep</Badge> : <span class="k-muted">{left.has(key) ? '' : 'Merge'}</span>}
                      />
                    ))}
                  </div>
                );
              })}

            {((filter === 'twins' && sets.length === 0) || (filter !== 'twins' && rows.length === 0 && !(filter === 'broken' && missing.length > 0))) && (
              <Empty icon="circle-check" title={filter === 'twins' ? 'No duplicates' : filter === 'unused' ? 'Everything is used' : filter === 'broken' ? 'Nothing is broken' : 'Nothing matches'} hint={filter === 'twins' ? 'No two variables give the same value in every mode, and no two styles look the same.' : undefined} />
            )}
            <Notice>
              {`Use in other files cannot be seen from here${scan.fromLibraries > 0 ? `, and ${pluralize(scan.fromLibraries, 'library variable or style', 'library variables and styles')} in use ${scan.fromLibraries === 1 ? 'comes' : 'come'} from other files` : ''}.`}
              {filter === 'unused' || filter === 'twins' ? ' If this file is a published library, check those files before you delete.' : ''}
            </Notice>
          </>
        )}
      </Body>
      <Footer meta={busy ? `Reading · ${seen.toLocaleString('en')} layers` : scan ? `${scan.scanned.toLocaleString('en')} layers on ${pluralize(scan.pages, 'page')}` : ''}>
        {!whole ? (
          <Button variant="primary" disabled={busy || !scan || total === 0} onClick={() => (scan && scan.allPages > 1 && !asking ? setAsking(true) : read('file'))}>
            Check the whole file
          </Button>
        ) : filter === 'twins' ? (
          <Button variant="primary" disabled={busy || copies === 0} onClick={merge}>
            Merge {copies > 0 ? copies : ''}
          </Button>
        ) : filter === 'unused' ? (
          <Button variant="danger" disabled={busy || picked.size === 0} onClick={remove}>
            Delete {picked.size > 0 ? picked.size : ''}
          </Button>
        ) : (
          <Button variant="primary" disabled={busy || spare === 0} onClick={() => setFilter('unused')}>
            {spare > 0 ? `Review ${spare} unused` : 'Nothing unused'}
          </Button>
        )}
      </Footer>
    </>
  );
}
