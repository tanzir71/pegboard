// Modes, UI side: compare a collection's modes, manage them, copy or trade values, generate a dark mode, or copy a
// whole collection.
// Every tab opens on the variables themselves; the settings sit in a bar above the footer.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Field, Footer, IconButton, Notice, Progress, Row, SectionHeader, Segmented, Select, Slider, Tabs, Toggle, useToast, type ChipOption, type Option } from '@ofp/kit';
import { pluralize, rgbToHex } from '@ofp/shared';
import { client } from '../client';
import { Dock, DockLine, Pair, Ramp, ValueTile } from '../components/parts';
import { Problems } from '../components/Problems';
import { More, VarLead, VarPair, varCss, varText } from '../components/vars';
import { tileText, valueSwatch } from '../components/values';
import { planDark } from '../lib/darkmode';
import type { TokenSet, TokenValue } from '../lib/model';
import { copyName, planCollectionCopy, planModeCopy, planModeSwap, variablesIn, type ModeRef } from '../lib/modeplan';
import { compareModes, type ModeRow } from '../lib/modes';
import type { Problem } from '../lib/plan';
import { indexVars, type VarFile } from '../lib/vars';

type Tab = 'compare' | 'modes' | 'copy' | 'dark' | 'collection';
type Way = 'copy' | 'swap';
type Whole = 'duplicate' | 'into';
/** Something that waits for a yes, because it reaches further than the row it sits on. */
type Pending = { kind: 'delete' | 'up' | 'down'; mode: string } | null;
type Filter = 'all' | 'missing' | 'identical';

const TABS: ReadonlyArray<Option<Tab>> = [
  { value: 'compare', label: 'Compare' },
  { value: 'modes', label: 'Modes' },
  { value: 'copy', label: 'Copy values' },
  { value: 'dark', label: 'Dark mode' },
  { value: 'collection', label: 'Collection' },
];
const WAYS: ReadonlyArray<Option<Way>> = [
  { value: 'copy', label: 'Copy over' },
  { value: 'swap', label: 'Trade places' },
];
const WHOLES: ReadonlyArray<Option<Whole>> = [
  { value: 'duplicate', label: 'Duplicate' },
  { value: 'into', label: 'Copy into another' },
];
const FLOORS: ReadonlyArray<Option<string>> = [
  { value: '4.5', label: 'Contrast 4.5 to 1' },
  { value: '3', label: 'Contrast 3 to 1' },
  { value: '7', label: 'Contrast 7 to 1' },
  { value: '0', label: 'Any contrast' },
];
const NEW_MODE = '__new';
const MAX_ROWS = 200;

/** A mode's name that turns into a text box. */
function ModeName(props: { name: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(props.name);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    if (input.current) input.current.select();
  }, []);
  const close = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    props.onDone(name);
  };
  return (
    <input
      ref={input}
      class="tokens-cell is-open"
      value={text}
      spellcheck={false}
      aria-label="Name of the mode"
      onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
      onBlur={() => close(text)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') close(text);
        if (e.key === 'Escape') close(null);
      }}
    />
  );
}

const refKey = (r: ModeRef) => `${r.collection}|${r.mode}`;
const modeLabelOf = (file: VarFile | null, r: ModeRef): string => {
  const c = file ? file.collections.find((x) => x.id === r.collection) : undefined;
  const m = c ? c.modes.find((x) => x.id === r.mode) : undefined;
  return m ? m.name : '';
};

export function Modes() {
  const toast = useToast();
  const [set, setSet] = useState<TokenSet | null>(null);
  const [collectionId, setCollectionId] = useState('');
  const [tab, setTab] = useState<Tab>('compare');
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [failed, setFailed] = useState<Problem[]>([]);
  const [refusal, setRefusal] = useState('');

  const [file, setFile] = useState<VarFile | null>(null);
  const [renaming, setRenaming] = useState('');
  const [pending, setPending] = useState<Pending>(null);
  const [seen, setSeen] = useState(0);

  const [copyFrom, setCopyFrom] = useState('');
  const [copyTo, setCopyTo] = useState('');
  const [way, setWay] = useState<Way>('copy');
  const [armed, setArmed] = useState(false);
  const [limit, setLimit] = useState(MAX_ROWS);

  const [whole, setWhole] = useState<Whole>('duplicate');
  const [wholeName, setWholeName] = useState('');
  const [into, setInto] = useState('');
  const [skipExisting, setSkipExisting] = useState(true);

  const [darkFrom, setDarkFrom] = useState('');
  const [darkTo, setDarkTo] = useState(NEW_MODE);
  const [darkName, setDarkName] = useState('Dark');
  const [floor, setFloor] = useState('4.5');
  // Above 0, so white lands on a dark grey and near-white surfaces stay apart instead of all turning black.
  const [blackPoint, setBlackPoint] = useState(12);

  const [addName, setAddName] = useState('');

  const reload = (): Promise<TokenSet | null> =>
    Promise.all([client.call('modes.read'), client.call('modes.file')]).then(
      ([next, vars]) => {
        setSet(next);
        setFile(vars);
        return next;
      },
      (err: Error) => {
        toast(err.message, true);
        return null;
      },
    );

  useEffect(() => {
    reload();
    return client.on<{ seen: number }>('modes.progress', (p) => setSeen(p.seen));
  }, []);

  const collection = set ? set.collections.find((c) => c.id === collectionId) || set.collections[0] : undefined;
  const modes = collection ? collection.modes : [];
  const modeOptions: Array<Option<string>> = modes.map((m) => ({ value: m.id, label: m.name }));
  const has = (id: string) => modes.some((m) => m.id === id);
  const modeLabel = (id: string) => {
    const hit = modes.find((m) => m.id === id);
    return hit ? hit.name : '';
  };

  const ix = useMemo(() => (file ? indexVars(file) : null), [file]);
  const refs = useMemo((): Array<ModeRef & { label: string }> => (file ? file.collections.reduce((all, c) => all.concat(c.modes.map((m) => ({ collection: c.id, mode: m.id, label: `${c.name} · ${m.name}` }))), [] as Array<ModeRef & { label: string }>) : []), [file]);
  // Fall back to sensible modes whenever a picked one is gone: the first collection with two modes, light to dark.
  const pairHome = file ? file.collections.find((c) => c.modes.length > 1) || file.collections[0] : undefined;
  const from = refs.find((r) => refKey(r) === copyFrom) || refs.find((r) => pairHome !== undefined && r.collection === pairHome.id);
  const to = from && (refs.find((r) => refKey(r) === copyTo && refKey(r) !== refKey(from)) || refs.find((r) => r.collection === from.collection && r.mode !== from.mode) || refs.find((r) => refKey(r) !== refKey(from)));
  const sameHome = from !== undefined && to !== undefined && from.collection === to.collection;
  const trading = way === 'swap' && sameHome;
  const light = has(darkFrom) ? darkFrom : collection ? collection.defaultModeId : '';
  const darkTarget = has(darkTo) && darkTo !== light ? darkTo : NEW_MODE;

  const report = useMemo(() => (set && collection ? compareModes(set, collection) : null), [set, collection]);
  const rows = report ? report.rows.filter((r) => (filter === 'missing' ? r.missing.length > 0 : filter === 'identical' ? r.identical : true)) : [];
  const copyPlan = useMemo(() => (file && from && to ? (trading ? planModeSwap(file, from.collection, from.mode, to.mode) : planModeCopy(file, from, to)) : null), [file, from && refKey(from), to && refKey(to), trading]);
  // A trade changes both sides. One row a variable is enough to show it.
  const copies = copyPlan && to ? copyPlan.moves.filter((m) => !trading || m.mode === to.mode) : [];
  const vars = file && collection ? file.collections.find((c) => c.id === collection.id) : undefined;
  const intoId = file && collection ? (file.collections.find((c) => c.id === into && c.id !== collection.id) || file.collections.find((c) => c.id !== collection.id) || { id: '' }).id : '';
  const intoName = file ? (file.collections.find((c) => c.id === intoId) || { name: '' }).name : '';
  const wholePlan = useMemo(() => (file && collection && intoId !== '' && whole === 'into' ? planCollectionCopy(file, collection.id, intoId, skipExisting) : null), [file, collection && collection.id, intoId, whole, skipExisting]);
  const members = useMemo(() => (file && collection ? variablesIn(file, collection.id) : []), [file, collection && collection.id]);
  const dark = useMemo(() => (collection && light ? planDark(collection.tokens, light, parseFloat(floor), blackPoint / 100) : null), [collection, light, floor, blackPoint]);
  const lifted = dark ? dark.rows.filter((r) => r.lifted).length : 0;

  if (set && set.collections.length === 0) {
    return (
      <Body>
        <Empty icon="contrast" title="No variable collections yet" hint="Modes belong to a variable collection. Create one in this file, or use Scales or Import tokens to make one." />
      </Body>
    );
  }

  const start = () => {
    setBusy(true);
    setNote('');
    setFailed([]);
    setRefusal('');
  };
  const finish = (message: string, problems: Problem[] = []) => {
    setNote(message);
    setFailed(problems);
    toast(message);
    return reload();
  };
  const refuse = (err: Error) => {
    setRefusal(err.message);
    toast('That did not work. The reason is at the top.', true);
  };

  const runCopy = () => {
    if (busy || !from || !to) return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    start();
    const call = trading ? client.call('modes.swap', { collectionId: from.collection, a: from.mode, b: to.mode }) : client.call('modes.copyValues', { from, to });
    call.then((done) => finish(trading ? `${from.label} and ${to.label} traded ${pluralize(done.copied, 'value')}.` : `Copied ${pluralize(done.copied, 'value')} from ${from.label} to ${to.label}. ${done.same} were already the same.`, done.failed), refuse).then(() => setBusy(false));
  };

  const act = <T,>(call: Promise<T>, then: (done: T) => { text: string; failed?: Problem[] }) => {
    start();
    setPending(null);
    setSeen(0);
    call
      .then((done) => {
        const { text, failed: problems } = then(done);
        return finish(text, problems);
      }, refuse)
      .then(() => setBusy(false));
  };
  const runPending = () => {
    if (!collection || !pending || busy) return;
    const at = { collectionId: collection.id, modeId: pending.mode };
    if (pending.kind === 'delete') act(client.call('modes.remove', at), (done) => ({ text: `Deleted the mode ${done.name}.` }));
    else act(client.call('modes.move', { ...at, by: pending.kind === 'up' ? -1 : 1 }), (done) => ({ text: `Moved ${done.name}. ${pluralize(done.repinned, 'layer or interaction', 'layers and interactions')} set again.`, failed: done.failed }));
  };
  const rename = (modeId: string, name: string | null) => {
    setRenaming('');
    if (!collection || name === null || name.trim() === '' || name.trim() === modeLabel(modeId)) return;
    act(client.call('modes.rename', { collectionId: collection.id, modeId, name }), (done) => ({ text: `Renamed ${modeLabel(modeId)} to ${done.name}.` }));
  };
  const duplicateMode = (modeId: string) => {
    if (collection) act(client.call('modes.duplicate', { collectionId: collection.id, modeId, name: '' }), (done) => ({ text: `Added the mode ${done.name}.`, failed: done.failed }));
  };
  const runWhole = () => {
    if (!collection || busy) return;
    const call = whole === 'duplicate' ? client.call('modes.duplicateCollection', { collectionId: collection.id, name: wholeName }) : client.call('modes.copyInto', { from: collection.id, to: intoId, skipExisting });
    act(call, (done) => ({ text: `${done.collection}: ${done.created} created${done.updated > 0 ? `, ${done.updated} updated` : ''}${done.kept > 0 ? `, ${done.kept} left as they were` : ''}.`, failed: done.failed }));
  };

  const runDark = () => {
    if (!collection || busy) return;
    start();
    client
      .call('modes.dark', { collectionId: collection.id, from: light, to: darkTarget === NEW_MODE ? null : darkTarget, name: darkName, floor: parseFloat(floor), blackPoint: blackPoint / 100 })
      .then(
        (done) =>
          finish(`${done.modeCreated ? 'Added the mode' : 'Wrote to'} ${done.mode}: ${pluralize(done.colors, 'colour')} mirrored, ${pluralize(done.aliases, 'reference')} kept.`, done.failed).then((next) => {
            // Point "Write to" at the mode just made, so a second run updates it instead of adding another.
            const fresh = next ? next.collections.find((c) => c.id === collection.id) : undefined;
            const made = fresh ? fresh.modes.find((m) => m.name === done.mode) : undefined;
            if (made) setDarkTo(made.id);
          }),
        refuse,
      )
      .then(() => setBusy(false));
  };

  const runAdd = () => {
    if (!collection || busy || addName.trim() === '') return;
    start();
    client
      .call('modes.add', { collectionId: collection.id, name: addName })
      .then((done) => {
        setAddName('');
        return finish(`Added the mode ${done.name}.`);
      }, refuse)
      .then(() => setBusy(false));
  };

  const pickTab = (next: Tab) => {
    setTab(next);
    setArmed(false);
    setPending(null);
    setRenaming('');
    setLimit(MAX_ROWS);
    setNote('');
    setFailed([]);
    setRefusal('');
  };

  const filters: ReadonlyArray<ChipOption<Filter>> = report
    ? [
        { value: 'all', label: 'All', count: report.rows.length },
        { value: 'missing', label: 'Missing', count: report.missing },
        { value: 'identical', label: 'Same in every mode', count: report.identical },
      ]
    : [];

  /** Two swatches when either side is a colour, otherwise the value itself. */
  const tile = (a: TokenValue | undefined, aMode: string, b: TokenValue | undefined, bMode: string) => {
    if (!set) return null;
    const left = valueSwatch(set, a, aMode);
    const right = valueSwatch(set, b, bMode);
    return left !== null || right !== null ? <Pair a={left} b={right} /> : <ValueTile>{tileText(b) || tileText(a)}</ValueTile>;
  };
  const compareTile = (row: ModeRow) => {
    const token = collection ? collection.tokens.find((t) => t.name === row.name) : undefined;
    const second = modes[1] || modes[0];
    return token ? tile(token.values[modes[0].id], modes[0].name, token.values[second.id], second.name) : null;
  };

  return (
    <>
      <Tabs value={tab} tabs={TABS} onChange={pickTab} />
      <Body>
        {set && collection && tab !== 'copy' && (
          <div class="k-line">
            <Select
              hint="Collection"
              value={collection.id}
              options={set.collections.map((c) => ({ value: c.id, label: `${c.name} · ${pluralize(c.modes.length, 'mode')}` }))}
              onChange={(id) => {
                setCollectionId(id);
                setPending(null);
                setWholeName('');
              }}
            />
            <IconButton icon="refresh" label="Read the file again" disabled={busy} onClick={() => reload()} />
          </div>
        )}
        {refusal && <Notice kind="warn">{refusal}</Notice>}
        {note && <Notice>{note}</Notice>}
        <Problems title="Could not be written" problems={failed} />

        {tab === 'compare' && report && collection && (
          <>
            <Chips value={filter} options={filters} onChange={setFilter} />
            {modes.length < 2 && <Notice>This collection has one mode, so there is nothing to compare yet. Add a mode or generate a dark one.</Notice>}
            <div>
              {rows.slice(0, MAX_ROWS).map((r) => (
                <Row
                  key={r.name}
                  lead={compareTile(r)}
                  title={r.name}
                  sub={modes.map((m) => r.cells[m.id].text).join(' · ')}
                  hint={modes.map((m) => `${m.name}: ${r.cells[m.id].text}`).join('\n')}
                  trail={r.missing.length > 0 ? <Badge kind="warn">No {r.missing.length === 1 ? r.missing[0] : 'value'}</Badge> : r.identical ? <Badge>Same</Badge> : undefined}
                />
              ))}
            </div>
            {rows.length > MAX_ROWS && <span class="k-muted">The first {MAX_ROWS} of {rows.length} are shown.</span>}
            {rows.length === 0 && <Empty icon="circle-check" title={filter === 'missing' ? 'Nothing is missing' : 'No variables here'} hint={filter === 'missing' ? 'Every variable has a value in every mode.' : 'Pick another filter to see the rest.'} />}
          </>
        )}

        {busy && (pending !== null || tab === 'modes') && <Progress />}

        {tab === 'modes' && collection && ix && vars && (
          <>
            <div>
              {modes.map((m, i) => {
                const colors: string[] = [];
                for (const v of members) {
                  const css = colors.length < 4 ? varCss(ix, v.values[m.id], m.name) : null;
                  if (css !== null && colors.indexOf(css) === -1) colors.push(css);
                }
                return (
                  <div key={m.id} class={`tokens-mode${pending && pending.mode === m.id ? ' is-picked' : ''}`}>
                    <Ramp colors={colors} icon="contrast" />
                    {renaming === m.id ? (
                      <ModeName name={m.name} onDone={(name) => rename(m.id, name)} />
                    ) : (
                      <button type="button" class="k-crow-text tokens-mode-name" title="Rename" onClick={() => setRenaming(m.id)}>
                        <span class="k-crow-title">{m.name}</span>
                        <span class="k-crow-sub">{m.id === collection.defaultModeId ? 'Default' : pluralize(members.filter((v) => v.values[m.id] !== undefined).length, 'value')}</span>
                      </button>
                    )}
                    <IconButton size="s" icon="arrow-up" label="Move up" disabled={busy || i === 0} onClick={() => setPending({ kind: 'up', mode: m.id })} />
                    <IconButton size="s" icon="arrow-down" label="Move down" disabled={busy || i === modes.length - 1} onClick={() => setPending({ kind: 'down', mode: m.id })} />
                    <IconButton size="s" icon="copy" label="Duplicate" disabled={busy} onClick={() => duplicateMode(m.id)} />
                    <IconButton size="s" icon="trash" label="Delete" disabled={busy || modes.length < 2} onClick={() => setPending({ kind: 'delete', mode: m.id })} />
                  </div>
                );
              })}
            </div>
            {pending && pending.kind === 'delete' && (
              <Notice kind="warn">
                {modeLabel(pending.mode)} goes, with its {pluralize(members.length, 'value')}. Layers set to it will show {modeLabel(collection.defaultModeId === pending.mode ? (modes.find((m) => m.id !== pending.mode) || modes[0]).id : collection.defaultModeId)}.
              </Notice>
            )}
            {pending && pending.kind !== 'delete' && (
              <Notice kind="warn">
                Figma gives plugins no way to reorder modes, so {modeLabel(pending.mode)} trades its name and values with {(modes[modes.findIndex((m) => m.id === pending.mode) + (pending.kind === 'up' ? -1 : 1)] || { name: '' }).name}. Layers set to either one are then set again, which loads every page.
              </Notice>
            )}
            {!pending && <Field icon="plus" value={addName} placeholder="Name of a new mode" onInput={setAddName} onEnter={runAdd} />}
            {!pending && <Notice>How many modes a collection can hold depends on the file's Figma plan. If there is no room, nothing is added and the reason is shown here.</Notice>}
          </>
        )}

        {tab === 'copy' && ix && (
          <>
            {refs.length < 2 && <Empty icon="copy" title="There is only one mode in this file" hint="Add a second mode or another collection, then copy values into it." />}
            {to && from && copies.length === 0 && (
              <Empty icon="circle-check" title="Nothing to copy" hint={copyPlan && copyPlan.same === 0 ? `${to.label} has no variables with the same names as ${from.label}.` : `${to.label} already holds the same values as ${from.label}.`} />
            )}
            {armed && from && to && (
              <Notice kind="warn">
                {trading ? `${from.label} and ${to.label} trade ${pluralize(copies.length, 'value')}.` : `This replaces what ${to.label} holds for ${pluralize(copies.length, 'variable')}.`} Press the button again to go ahead. Undo brings the old values back.
              </Notice>
            )}
            <div>
              {copies.slice(0, limit).map((m) => (
                <Row
                  key={m.id}
                  lead={<VarPair ix={ix} from={m.from} to={m.to} mode={from ? modeLabelOf(file, from) : ''} />}
                  title={m.name}
                  sub={trading ? `${varText(ix, m.from)} trades with ${varText(ix, m.to)}` : `${varText(ix, m.from)} to ${varText(ix, m.to)}`}
                />
              ))}
              <More shown={limit} total={copies.length} onMore={() => setLimit(limit + 200)} />
            </div>
            {copyPlan && copyPlan.unmatched.length > 0 && copies.length > 0 && to && (
              <Notice>
                {pluralize(copyPlan.unmatched.length, 'variable')} {copyPlan.unmatched.length === 1 ? 'has' : 'have'} no namesake there: {copyPlan.unmatched.slice(0, 3).join(', ')}
                {copyPlan.unmatched.length > 3 ? ` and ${copyPlan.unmatched.length - 3} more` : ''}. The Collection tab can add them.
              </Notice>
            )}
            {copyPlan && <Problems title="Not copied" problems={copyPlan.skipped} />}
          </>
        )}

        {tab === 'collection' && collection && ix && vars && (
          <>
            <Segmented value={whole} options={WHOLES} onChange={setWhole} />
            {whole === 'into' && intoId === '' && <Empty icon="copy" title="This is the only collection" hint="Duplicate it, or add another one to copy into." />}
            {whole === 'into' && wholePlan && (
              <div>
                <SectionHeader title="Modes" meta={`into ${intoName}`} />
                {wholePlan.modes.map((m) => (
                  <Row key={m.target} compact lead={<span class="k-muted tokens-mode-from k-clip">{m.sourceName}</span>} title={`to ${m.targetName}`} trail={m.byName ? undefined : <Badge kind="warn">No namesake</Badge>} />
                ))}
                {wholePlan.lostModes.length > 0 && <Notice kind="warn">{`${intoName} has no mode called ${wholePlan.lostModes.join(' or ')}, so those values are left behind. Add the mode first to keep them.`}</Notice>}
              </div>
            )}
            <div>
              <SectionHeader title={whole === 'duplicate' ? 'Variables' : 'New there'} meta={whole === 'duplicate' ? members.length : wholePlan ? wholePlan.create.length : 0} />
              {(whole === 'duplicate' ? members : wholePlan ? wholePlan.create : []).slice(0, limit).map((v) => (
                <Row key={v.id} compact lead={<VarLead ix={ix} value={v.values[collection.defaultModeId]} mode={modeLabel(collection.defaultModeId)} type={v.type} />} title={v.name} trail={<span class="k-data k-clip tokens-value-end">{varText(ix, v.values[collection.defaultModeId])}</span>} />
              ))}
              <More shown={limit} total={whole === 'duplicate' ? members.length : wholePlan ? wholePlan.create.length : 0} onMore={() => setLimit(limit + 200)} />
            </div>
            {whole === 'into' && wholePlan && wholePlan.update.length > 0 && (
              <div>
                <SectionHeader title="Replaced there" meta={wholePlan.update.length} />
                {wholePlan.update.slice(0, limit).map(({ source, target }) => {
                  const pair = wholePlan.modes[0];
                  return <Row key={source.id} compact lead={<VarPair ix={ix} from={target.values[pair.target]} to={source.values[pair.source]} mode={pair.targetName} />} title={source.name} trail={<span class="k-data k-clip tokens-value-end">{varText(ix, source.values[pair.source])}</span>} />;
                })}
              </div>
            )}
            {whole === 'into' && wholePlan && wholePlan.kept > 0 && <Notice>{pluralize(wholePlan.kept, 'variable')} with the same name {wholePlan.kept === 1 ? 'is' : 'are'} already there and stay as they are.</Notice>}
            {whole === 'into' && wholePlan && <Problems title="Not copied" problems={wholePlan.skipped} />}
          </>
        )}

        {tab === 'dark' && collection && dark && (
          <>
            {dark.rows.length === 0 && <Empty icon="moon" title="No colours to mirror" hint="This mode holds no plain colours. Pick another collection or light mode." />}
            {dark.collapsed > 0 && <Notice kind="warn">{pluralize(dark.collapsed, 'colour')} would end up the same as another. Raise the black point to keep them apart.</Notice>}
            <div>
              {dark.rows.slice(0, MAX_ROWS).map((r) => (
                <Row
                  key={r.name}
                  lead={<Pair a={rgbToHex(r.before)} b={rgbToHex(r.after)} />}
                  title={r.name}
                  sub={`${rgbToHex(r.before)} to ${rgbToHex(r.after)}`}
                  hint={`Contrast ${r.contrastBefore.toFixed(2)} before, ${r.contrastAfter.toFixed(2)} after`}
                  trail={
                    <>
                      {r.lifted && <Badge kind="info">Lightened</Badge>}
                      <span class="k-muted">{r.contrastAfter.toFixed(1)}</span>
                    </>
                  }
                />
              ))}
            </div>
            {dark.rows.length > 0 && (
              <Notice>
                Each colour keeps its hue and takes the opposite lightness.
                {dark.background ? ` Contrast is measured against ${dark.background.name}.` : ''}
                {lifted > 0 ? ` ${pluralize(lifted, 'colour')} had to be lightened further to stay readable.` : ''}
                {dark.aliases > 0 ? ` ${pluralize(dark.aliases, 'colour')} that point at another variable keep pointing at it.` : ''}
              </Notice>
            )}
          </>
        )}
      </Body>

      {tab === 'copy' && from && to && (
        <Dock>
          <DockLine>
            <Select
              hint="Copy from this mode"
              value={refKey(from)}
              options={refs.map((r) => ({ value: refKey(r), label: r.label }))}
              onChange={(id) => {
                setCopyFrom(id);
                setArmed(false);
              }}
            />
            <Select
              hint="Copy into this mode"
              value={refKey(to)}
              options={refs.filter((r) => refKey(r) !== refKey(from)).map((r) => ({ value: refKey(r), label: `to ${r.label}` }))}
              onChange={(id) => {
                setCopyTo(id);
                setArmed(false);
              }}
            />
          </DockLine>
          {sameHome && (
            <DockLine>
              <Segmented
                value={way}
                options={WAYS}
                onChange={(next) => {
                  setWay(next);
                  setArmed(false);
                }}
              />
            </DockLine>
          )}
        </Dock>
      )}
      {tab === 'collection' && collection && (whole === 'duplicate' || intoId !== '') && file && (
        <Dock>
          <DockLine>
            {whole === 'duplicate' ? (
              <Field label="New name" value={wholeName} placeholder={copyName(collection.name, file.collections.map((c) => c.name))} onInput={setWholeName} onEnter={runWhole} />
            ) : (
              <Select label="Copy into" value={intoId} options={file.collections.filter((c) => c.id !== collection.id).map((c) => ({ value: c.id, label: c.name }))} onChange={setInto} />
            )}
          </DockLine>
          {whole === 'into' && (
            <DockLine>
              <Toggle label="Leave variables that are already there" checked={skipExisting} onChange={setSkipExisting} />
            </DockLine>
          )}
        </Dock>
      )}
      {tab === 'dark' && collection && dark && (
        <Dock>
          <DockLine>
            <Select hint="The light mode to start from" value={light} options={modeOptions.map((o) => ({ value: o.value, label: `From ${o.label}` }))} onChange={setDarkFrom} />
            <Select hint="Where the dark values go" value={darkTarget} options={[{ value: NEW_MODE, label: 'To a new mode' }].concat(modeOptions.filter((o) => o.value !== light).map((o) => ({ value: o.value, label: `To ${o.label}` })))} onChange={setDarkTo} />
          </DockLine>
          <DockLine>
            <Select hint="The least contrast a colour may have against the background" value={floor} options={FLOORS} onChange={setFloor} />
            {darkTarget === NEW_MODE ? <Field value={darkName} placeholder="Mode name" onInput={setDarkName} /> : <span />}
          </DockLine>
          <DockLine>
            <Slider label="Black point" value={blackPoint} min={0} max={30} suffix="%" onInput={setBlackPoint} />
          </DockLine>
        </Dock>
      )}

      <Footer meta={busy && seen > 0 ? `Setting modes again · ${seen.toLocaleString('en')} layers` : tab === 'copy' ? (copyPlan ? `${copyPlan.same} already the same` : '') : collection ? `${pluralize(members.length, 'variable')} · ${pluralize(modes.length, 'mode')}` : ''}>
        {tab === 'compare' && report && report.missing > 0 && modes.length > 1 && (
          <Button onClick={() => setFilter(filter === 'missing' ? 'all' : 'missing')}>{filter === 'missing' ? 'Show all' : `Show ${report.missing} missing`}</Button>
        )}
        {tab === 'copy' && (
          <Button variant="primary" disabled={busy || copies.length === 0} onClick={runCopy}>
            {copies.length === 0 ? 'Copy values' : `${trading ? 'Trade' : armed ? 'Replace' : 'Copy'} ${pluralize(copies.length, 'value')}`}
          </Button>
        )}
        {tab === 'dark' && (
          <Button variant="primary" disabled={busy || !dark || (dark.rows.length === 0 && dark.aliases === 0) || (darkTarget === NEW_MODE && darkName.trim() === '')} onClick={runDark}>
            {dark && dark.rows.length > 0 ? `Generate ${dark.rows.length} dark` : 'Generate dark mode'}
          </Button>
        )}
        {tab === 'modes' && pending && (
          <>
            <Button variant="quiet" disabled={busy} onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button variant={pending.kind === 'delete' ? 'danger' : 'primary'} disabled={busy} onClick={runPending}>
              {pending.kind === 'delete' ? 'Delete' : 'Move'} {modeLabel(pending.mode)}
            </Button>
          </>
        )}
        {tab === 'modes' && !pending && (
          <Button variant="primary" disabled={busy || addName.trim() === ''} onClick={runAdd}>
            Add mode
          </Button>
        )}
        {tab === 'collection' && whole === 'duplicate' && (
          <Button variant="primary" disabled={busy || !collection} onClick={runWhole}>
            Duplicate {members.length > 0 ? pluralize(members.length, 'variable') : ''}
          </Button>
        )}
        {tab === 'collection' && whole === 'into' && (
          <Button variant="primary" disabled={busy || !wholePlan || wholePlan.create.length + wholePlan.update.length === 0} onClick={runWhole}>
            Copy {wholePlan ? wholePlan.create.length + wholePlan.update.length : ''}
          </Button>
        )}
      </Footer>
    </>
  );
}
