// Modes, UI side: compare a collection's modes, copy one into another, generate a dark mode, or add a mode.
// Every tab opens on the variables themselves; the settings sit in a bar above the footer.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Field, Footer, IconButton, IconTile, Notice, Row, Select, Slider, Tabs, useToast, type ChipOption, type Option } from '@ofp/kit';
import { pluralize, rgbToHex } from '@ofp/shared';
import { client } from '../client';
import { Dock, DockLine, Pair, ValueTile } from '../components/parts';
import { Problems } from '../components/Problems';
import { sameStored, tileText, valueSwatch, valueText } from '../components/values';
import { planDark } from '../lib/darkmode';
import type { TokenSet, TokenValue } from '../lib/model';
import { compareModes, type ModeRow } from '../lib/modes';
import type { Problem } from '../lib/plan';

type Tab = 'compare' | 'copy' | 'dark' | 'add';
type Filter = 'all' | 'missing' | 'identical';

const TABS: ReadonlyArray<Option<Tab>> = [
  { value: 'compare', label: 'Compare' },
  { value: 'copy', label: 'Copy' },
  { value: 'dark', label: 'Dark mode' },
  { value: 'add', label: 'Add mode' },
];
const FLOORS: ReadonlyArray<Option<string>> = [
  { value: '4.5', label: 'Contrast 4.5 to 1' },
  { value: '3', label: 'Contrast 3 to 1' },
  { value: '7', label: 'Contrast 7 to 1' },
  { value: '0', label: 'Any contrast' },
];
const NEW_MODE = '__new';
const MAX_ROWS = 200;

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

  const [copyFrom, setCopyFrom] = useState('');
  const [copyTo, setCopyTo] = useState('');
  const [armed, setArmed] = useState(false);

  const [darkFrom, setDarkFrom] = useState('');
  const [darkTo, setDarkTo] = useState(NEW_MODE);
  const [darkName, setDarkName] = useState('Dark');
  const [floor, setFloor] = useState('4.5');
  // Above 0, so white lands on a dark grey and near-white surfaces stay apart instead of all turning black.
  const [blackPoint, setBlackPoint] = useState(12);

  const [addName, setAddName] = useState('');

  const reload = (): Promise<TokenSet | null> =>
    client.call('modes.read').then(
      (next) => {
        setSet(next);
        return next;
      },
      (err: Error) => {
        toast(err.message, true);
        return null;
      },
    );

  useEffect(() => {
    reload();
  }, []);

  const collection = set ? set.collections.find((c) => c.id === collectionId) || set.collections[0] : undefined;
  const modes = collection ? collection.modes : [];
  const modeOptions: Array<Option<string>> = modes.map((m) => ({ value: m.id, label: m.name }));
  const has = (id: string) => modes.some((m) => m.id === id);
  const modeLabel = (id: string) => {
    const hit = modes.find((m) => m.id === id);
    return hit ? hit.name : '';
  };

  // Fall back to sensible modes whenever the collection changes or a picked mode is gone.
  const from = has(copyFrom) ? copyFrom : collection ? collection.defaultModeId : '';
  const to = has(copyTo) && copyTo !== from ? copyTo : (modes.find((m) => m.id !== from) || { id: '' }).id;
  const light = has(darkFrom) ? darkFrom : collection ? collection.defaultModeId : '';
  const darkTarget = has(darkTo) && darkTo !== light ? darkTo : NEW_MODE;

  const report = useMemo(() => (set && collection ? compareModes(set, collection) : null), [set, collection]);
  const rows = report ? report.rows.filter((r) => (filter === 'missing' ? r.missing.length > 0 : filter === 'identical' ? r.identical : true)) : [];
  const copies = collection && to !== '' ? collection.tokens.filter((t) => t.values[from] !== undefined && !sameStored(t.values[from], t.values[to])) : [];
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
    toast(err.message, true);
  };

  const runCopy = () => {
    if (!collection || busy) return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    start();
    client
      .call('modes.copy', { collectionId: collection.id, from, to })
      .then((done) => finish(`Copied ${pluralize(done.copied, 'value')} from ${modeLabel(from)} to ${modeLabel(to)}. ${done.same} were already the same.`, done.failed), refuse)
      .then(() => setBusy(false));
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
        {set && collection && (
          <div class="k-line">
            <Select
              hint="Collection"
              value={collection.id}
              options={set.collections.map((c) => ({ value: c.id, label: `${c.name} · ${pluralize(c.modes.length, 'mode')}` }))}
              onChange={(id) => {
                setCollectionId(id);
                setArmed(false);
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

        {tab === 'copy' && collection && (
          <>
            {modes.length < 2 && <Empty icon="copy" title="This collection has one mode" hint="Add a second mode first, then copy values into it." />}
            {modes.length > 1 && copies.length === 0 && <Empty icon="circle-check" title="Nothing to copy" hint={`${modeLabel(to)} already holds the same values as ${modeLabel(from)}.`} />}
            {armed && <Notice kind="warn">{`This replaces what ${modeLabel(to)} holds for ${pluralize(copies.length, 'variable')}. Press the button again to go ahead. Undo brings the old values back.`}</Notice>}
            <div>
              {copies.slice(0, MAX_ROWS).map((t) => (
                <Row key={t.name} lead={tile(t.values[to], modeLabel(to), t.values[from], modeLabel(from))} title={t.name} sub={`${valueText(t.values[to])} to ${valueText(t.values[from])}`} trail={t.values[to] === undefined ? <Badge kind="info">New</Badge> : undefined} />
              ))}
            </div>
            {copies.length > MAX_ROWS && <span class="k-muted">The first {MAX_ROWS} of {copies.length} are shown.</span>}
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

        {tab === 'add' && collection && (
          <>
            <div>
              {modes.map((m) => (
                <Row key={m.id} lead={<IconTile icon="contrast" tone="neutral" />} title={m.name} sub={`${collection.tokens.filter((t) => t.values[m.id] !== undefined).length} of ${pluralize(collection.tokens.length, 'variable')} set`} trail={m.id === collection.defaultModeId ? <Badge>Default</Badge> : undefined} />
              ))}
            </div>
            <Field icon="plus" value={addName} placeholder="Name of the new mode" onInput={setAddName} onEnter={runAdd} />
            <Notice>How many modes a collection can hold depends on the file's Figma plan. If there is no room, nothing is added and the reason is shown here.</Notice>
          </>
        )}
      </Body>

      {tab === 'copy' && collection && modes.length > 1 && (
        <Dock>
          <DockLine>
            <Select
              hint="Copy from this mode"
              value={from}
              options={modeOptions.map((o) => ({ value: o.value, label: `From ${o.label}` }))}
              onChange={(id) => {
                setCopyFrom(id);
                setArmed(false);
              }}
            />
            <Select
              hint="Copy into this mode"
              value={to}
              options={modeOptions.filter((o) => o.value !== from).map((o) => ({ value: o.value, label: `To ${o.label}` }))}
              onChange={(id) => {
                setCopyTo(id);
                setArmed(false);
              }}
            />
          </DockLine>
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

      <Footer meta={collection ? `${pluralize(collection.tokens.length, 'variable')} · ${pluralize(modes.length, 'mode')}` : ''}>
        {tab === 'compare' && report && report.missing > 0 && modes.length > 1 && (
          <Button onClick={() => setFilter(filter === 'missing' ? 'all' : 'missing')}>{filter === 'missing' ? 'Show all' : `Show ${report.missing} missing`}</Button>
        )}
        {tab === 'copy' && (
          <Button variant="primary" disabled={busy || modes.length < 2 || copies.length === 0} onClick={runCopy}>
            {copies.length === 0 ? 'Copy values' : `${armed ? 'Replace' : 'Copy'} ${pluralize(copies.length, 'value')}`}
          </Button>
        )}
        {tab === 'dark' && (
          <Button variant="primary" disabled={busy || !dark || (dark.rows.length === 0 && dark.aliases === 0) || (darkTarget === NEW_MODE && darkName.trim() === '')} onClick={runDark}>
            {dark && dark.rows.length > 0 ? `Generate ${dark.rows.length} dark` : 'Generate dark mode'}
          </Button>
        )}
        {tab === 'add' && (
          <Button variant="primary" disabled={busy || addName.trim() === ''} onClick={runAdd}>
            Add mode
          </Button>
        )}
      </Footer>
    </>
  );
}
