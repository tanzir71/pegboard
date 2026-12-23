// Bulk edit, UI side: the file's variables as a table. Click a value to change it, or tick rows and pick an action.
// Whatever an action would do is written into the rows it changes before anything is applied.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, Checkbox, Chips, Empty, Field, Footer, Icon, IconButton, Notice, NumberField, Progress, SearchField, Segmented, Select, Slider, Toggle, useToast, type IconName, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Dock, DockLine, Pair } from '../components/parts';
import { Problems } from '../components/Problems';
import { More, scopeText, varCss, varInput, varText } from '../components/vars';
import { CODE_PATTERNS, planBulk, SCOPES, searchPattern, type BulkAction, type CellEdit, type NameCase, type NumberOp, type VarChange } from '../lib/bulk';
import type { Problem } from '../lib/plan';
import { faultOf, groupOf, indexVars, leafOf, resolveVar, reverseRefs, type Platform, type VarFile, type VarIndex, type VarInfo } from '../lib/vars';

type ActionId = Exclude<BulkAction['kind'], 'values'>;

const ACTIONS: ReadonlyArray<{ id: ActionId; label: string; icon: IconName }> = [
  { id: 'rename', label: 'Rename', icon: 'edit' },
  { id: 'group', label: 'Move to group', icon: 'folder' },
  { id: 'color', label: 'Adjust colours', icon: 'droplet' },
  { id: 'number', label: 'Change numbers', icon: 'calculator' },
  { id: 'scopes', label: 'Scopes', icon: 'target' },
  { id: 'code', label: 'Code syntax', icon: 'code' },
  { id: 'publish', label: 'Publishing', icon: 'eye-off' },
  { id: 'delete', label: 'Delete', icon: 'trash' },
];
const CASES: ReadonlyArray<Option<NameCase>> = [
  { value: 'keep', label: 'Keep case' },
  { value: 'lower', label: 'lower case' },
  { value: 'upper', label: 'UPPER CASE' },
  { value: 'kebab', label: 'kebab-case' },
  { value: 'snake', label: 'snake_case' },
  { value: 'camel', label: 'camelCase' },
  { value: 'pascal', label: 'PascalCase' },
  { value: 'title', label: 'Title Case' },
  { value: 'sentence', label: 'Sentence case' },
];
const OPS: ReadonlyArray<Option<NumberOp>> = [
  { value: 'multiply', label: 'Multiply' },
  { value: 'add', label: 'Add' },
  { value: 'round', label: 'Round to' },
  { value: 'set', label: 'Set' },
];
const PLATFORMS: ReadonlyArray<Option<Platform>> = [
  { value: 'WEB', label: 'Web' },
  { value: 'ANDROID', label: 'Android' },
  { value: 'iOS', label: 'iOS' },
];
const PUBLISH: ReadonlyArray<Option<'hide' | 'show'>> = [
  { value: 'hide', label: 'Hide from publishing' },
  { value: 'show', label: 'Publish' },
];
const EVERYWHERE = 'ALL_SCOPES';
const ALL = '__all';
const PAGE = 120;

const cellKey = (id: string, mode: string) => `${id}|${mode}`;

/** Every group in a list of names, with the ones inside it: "text", "text/link". */
function groupsOf(names: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  for (const name of names) {
    const parts = groupOf(name).split('/');
    for (let i = 1; i <= parts.length; i++) if (parts[0] !== '') seen.add(parts.slice(0, i).join('/'));
  }
  return Array.from(seen).sort();
}

/** One value. A click turns it into a text box; Enter or leaving the box keeps what was typed for the next save. */
function ValueCell(props: { ix: VarIndex; variable: VarInfo; mode: { id: string; name: string }; change?: VarChange; draft?: string; bad?: boolean; onDraft: (text: string | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { ix, variable, mode, change } = props;
  const now = variable.values[mode.id];
  const open = text !== null;
  // Taking the box away makes the browser send a blur, which must not save what Escape has just thrown out.
  const closed = useRef(false);
  useEffect(() => {
    if (!open || !input.current) return;
    closed.current = false;
    input.current.focus();
    input.current.select();
  }, [open]);
  const close = (keep: boolean) => {
    if (closed.current) return;
    closed.current = true;
    if (text !== null && keep) props.onDraft(text === varInput(ix, now) ? null : text);
    setText(null);
  };
  if (text !== null) {
    return (
      <input
        ref={input}
        class="tokens-cell is-open"
        value={text}
        spellcheck={false}
        aria-label={`${variable.name} in ${mode.name}`}
        onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
        onBlur={() => close(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') close(true);
          if (e.key === 'Escape') close(false);
        }}
      />
    );
  }
  const to = change && change.field === 'value' ? change.to : null;
  const value = to || now;
  const lost = value !== undefined && value.kind === 'alias' && !ix.byId.has(value.id) && !ix.outside.has(value.id);
  const css = varCss(ix, value, mode.name);
  const plain = value && value.kind === 'alias' ? resolveVar(ix, value, mode.name) : null;
  const label = props.bad ? props.draft || '' : value && value.kind === 'alias' ? varText(ix, value).split('/').slice(-2).join('/') : varText(ix, value);
  const hint = lost ? `${mode.name}: points to a variable that was deleted` : `${mode.name}: ${varText(ix, value)}${plain ? ` = ${varText(ix, plain)}` : ''}`;
  return (
    <button
      type="button"
      class={`tokens-cell${to ? ' is-changed' : ''}${props.bad ? ' is-bad' : ''}${value && value.kind === 'alias' ? ' is-ref' : ''}`}
      title={hint}
      disabled={variable.type === 'other'}
      onClick={() => setText(props.draft !== undefined ? props.draft : varInput(ix, now))}
    >
      {lost ? <Icon name="alert" size={12} /> : to && css !== null ? <Pair a={varCss(ix, now, mode.name)} b={css} /> : css !== null ? <span class="tokens-dot" style={{ background: css }} /> : null}
      <span class="k-clip">{lost ? 'Deleted' : label}</span>
    </button>
  );
}

export function BulkEdit() {
  const toast = useToast();
  const [file, setFile] = useState<VarFile | null>(null);
  const [collectionId, setCollectionId] = useState('');
  const [group, setGroup] = useState(ALL);
  const [search, setSearch] = useState('');
  const [brokenOnly, setBrokenOnly] = useState(false);
  const [shownMode, setShownMode] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<ActionId | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(-1);
  const [skipped, setSkipped] = useState<ReadonlyArray<Problem>>([]);

  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [regex, setRegex] = useState(false);
  const [matchCase, setMatchCase] = useState(true);
  const [lastOnly, setLastOnly] = useState(false);
  const [nameCase, setNameCase] = useState<NameCase>('keep');
  const [toGroup, setToGroup] = useState('');
  const [keepInner, setKeepInner] = useState(true);
  const [light, setLight] = useState(0);
  const [saturate, setSaturate] = useState(0);
  const [hue, setHue] = useState(0);
  const [alphaOn, setAlphaOn] = useState(false);
  const [alpha, setAlpha] = useState(100);
  const [op, setOp] = useState<NumberOp>('multiply');
  const [amount, setAmount] = useState(1.5);
  const [inMode, setInMode] = useState(ALL);
  const [scopes, setScopes] = useState<ReadonlyArray<string>>([EVERYWHERE]);
  const [platform, setPlatform] = useState<Platform>('WEB');
  const [patterns, setPatterns] = useState<Record<Platform, string>>({ WEB: CODE_PATTERNS.WEB[0], ANDROID: CODE_PATTERNS.ANDROID[0], iOS: CODE_PATTERNS.iOS[0] });
  const [publish, setPublish] = useState<'hide' | 'show'>('hide');
  const [keepValues, setKeepValues] = useState(true);

  const reload = () => client.call('bulk.read').then(setFile, (err: Error) => toast(err.message, true));
  useEffect(() => {
    reload();
    return client.on<{ done: number; total: number }>('bulk.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : -1));
  }, []);

  const ix = useMemo(() => (file ? indexVars(file) : null), [file]);
  const back = useMemo(() => (file ? reverseRefs(file) : new Map<string, string[]>()), [file]);
  const collection = file ? file.collections.find((c) => c.id === collectionId) || file.collections[0] : undefined;
  const own = useMemo(() => (file && collection ? file.variables.filter((v) => v.collectionId === collection.id) : []), [file, collection]);
  const broken = useMemo(() => new Set(ix ? own.filter((v) => faultOf(ix, v) !== null).map((v) => v.id) : []), [ix, own]);
  const groups = useMemo(() => groupsOf(own.map((v) => v.name)), [own]);
  const inGroup = groups.indexOf(group) === -1 ? ALL : group;
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return own.filter((v) => (inGroup === ALL || v.name.indexOf(`${inGroup}/`) === 0) && (!brokenOnly || broken.has(v.id)) && (q === '' || v.name.toLowerCase().indexOf(q) !== -1));
  }, [own, inGroup, brokenOnly, broken, search]);
  const chosen = useMemo(() => own.filter((v) => picked.has(v.id)), [own, picked]);

  const edits: CellEdit[] = Object.keys(drafts).map((key) => {
    const at = key.lastIndexOf('|');
    return { id: key.slice(0, at), mode: key.slice(at + 1), text: drafts[key] };
  });
  const editing = edits.length > 0;

  const action = useMemo((): BulkAction | null => {
    if (editing) return { kind: 'values', edits };
    if (kind === null || chosen.length === 0) return null;
    const modes = inMode === ALL ? null : [inMode];
    if (kind === 'rename') return { kind, find, replace, regex, matchCase, lastOnly, case: nameCase };
    if (kind === 'group') return { kind, to: toGroup.trim(), keepInner, from: inGroup === ALL ? '' : inGroup };
    if (kind === 'color') return { kind, shift: { light, saturate, hue, alpha: alphaOn ? alpha : null }, modes };
    if (kind === 'number') return { kind, op, amount, modes };
    if (kind === 'scopes') return { kind, scopes: scopes.slice() };
    if (kind === 'code') return { kind, platform, pattern: patterns[platform].trim() === '' ? null : patterns[platform] };
    if (kind === 'publish') return { kind, hidden: publish === 'hide' };
    return { kind: 'delete', keepValues };
  }, [drafts, kind, chosen, find, replace, regex, matchCase, lastOnly, nameCase, toGroup, keepInner, inGroup, light, saturate, hue, alphaOn, alpha, op, amount, inMode, scopes, platform, patterns, publish, keepValues]);

  const plan = useMemo(() => (file && action ? planBulk(file, chosen.map((v) => v.id), action) : null), [file, action, chosen]);
  const changes = useMemo(() => {
    const out = new Map<string, VarChange[]>();
    if (plan) for (const c of plan.changes) out.set(c.id, (out.get(c.id) || []).concat(c));
    return out;
  }, [plan]);
  const reasons = useMemo(() => {
    const out = new Map<string, string>();
    const more = new Map<string, number>();
    if (plan) {
      for (const p of plan.skipped) {
        if (out.has(p.name)) more.set(p.name, (more.get(p.name) || 0) + 1);
        else out.set(p.name, p.reason);
      }
    }
    more.forEach((n, name) => out.set(name, `${out.get(name)} · +${pluralize(n, 'mode')}`));
    return out;
  }, [plan]);

  if (file && file.collections.length === 0) {
    return (
      <Body>
        <Empty icon="table" title="No variables in this file" hint="Use Import tokens or Scales to make some, and they can be edited here." />
      </Body>
    );
  }
  if (!file || !ix || !collection) {
    return (
      <>
        <Body>
          <Progress />
        </Body>
        <Footer meta="Reading variables">
          <Button variant="primary" disabled>
            Apply
          </Button>
        </Footer>
      </>
    );
  }

  const wide = collection.modes.length > 2;
  const columns = wide ? [collection.modes.find((m) => m.id === shownMode) || collection.modes[0]] : collection.modes;
  const grid = { '--cols': `16px minmax(0, 1fr) repeat(${columns.length}, ${columns.length === 1 ? 132 : 88}px)` };
  const allPicked = rows.length > 0 && rows.every((v) => picked.has(v.id));
  const pick = (ids: ReadonlyArray<string>, on: boolean) => {
    const next = new Set(picked);
    for (const id of ids) if (on) next.add(id);
      else next.delete(id);
    setPicked(next);
    setSkipped([]);
  };
  const reset = () => {
    setPicked(new Set());
    setKind(null);
    setDrafts({});
    setLimit(PAGE);
    setSkipped([]);
  };

  const run = () => {
    if (busy || !action || !plan) return;
    setBusy(true);
    setSkipped([]);
    client
      .call('bulk.apply', { ids: chosen.map((v) => v.id), action })
      .then(
        (done) => {
          setSkipped(done.skipped);
          setDrafts({});
          if (done.deleted > 0) {
            setPicked(new Set());
            setKind(null);
          }
          setLight(0);
          setSaturate(0);
          setHue(0);
          toast(done.deleted > 0 ? `Deleted ${pluralize(done.deleted, 'variable')}` : `Changed ${pluralize(done.changed, 'variable')}`);
          return reload();
        },
        (err: Error) => toast(err.message, true),
      )
      .then(() => {
        setBusy(false);
        setProgress(-1);
      });
  };

  /** What the action does to one row, in words. Null when it does nothing. */
  const noteOf = (v: VarInfo): { text: string; bad?: boolean } | null => {
    const list = changes.get(v.id);
    if (!list) {
      const why = picked.has(v.id) || editing ? reasons.get(v.name) : undefined;
      return why ? { text: why, bad: true } : null;
    }
    const first = list[0];
    if (first.field === 'name') return { text: `was ${first.from}` };
    if (first.field === 'scopes') return { text: `${scopeText(v.type, first.from)} to ${scopeText(v.type, first.to)}` };
    if (first.field === 'syntax') return { text: `${first.from || 'None'} to ${first.to || 'none'}` };
    if (first.field === 'hidden') return { text: first.to ? 'Will be hidden from publishing' : 'Will be published' };
    if (first.field === 'delete') {
      const n = (back.get(v.id) || []).filter((id) => !picked.has(id)).length;
      return { text: n === 0 ? 'No other variable points to it' : `${pluralize(n, 'variable')} ${n === 1 ? 'points' : 'point'} to it`, bad: n > 0 && !keepValues };
    }
    const texts = list.filter((c) => c.field === 'value' && columns.some((m) => m.id === c.mode)).map((c) => (c.field === 'value' ? `${varText(ix, c.from)} to ${varText(ix, c.to)}` : ''));
    const elsewhere = list.length - texts.length;
    if (texts.length === 0) return { text: `Changes in ${pluralize(elsewhere, 'other mode')}` };
    return { text: texts.join(' · ') + (elsewhere > 0 ? ` · +${pluralize(elsewhere, 'mode')}` : '') };
  };

  const line = (v: VarInfo) => {
    const list = changes.get(v.id) || [];
    const renamed = list.length > 0 && list[0].field === 'name' ? list[0] : null;
    const gone = list.length > 0 && list[0].field === 'delete';
    const note = noteOf(v);
    const title = renamed && renamed.field === 'name' ? (groupOf(renamed.to) === groupOf(v.name) ? leafOf(renamed.to) : renamed.to) : leafOf(v.name);
    return (
      <div key={v.id} class={`tokens-tr${picked.has(v.id) ? ' is-picked' : ''}`} style={grid}>
        <Checkbox label={v.name} checked={picked.has(v.id)} onChange={(on) => pick([v.id], on)} />
        <span class="tokens-td-name" title={v.description === '' ? v.name : `${v.name}\n${v.description}`}>
          <span class="k-clip">
            {broken.has(v.id) && <Icon name="alert" size={12} class="is-warn" />}
            <span class={gone ? 'is-gone' : renamed ? 'is-new' : undefined}>{title}</span>
            {v.hidden && <Icon name="eye-off" size={12} />}
          </span>
        </span>
        {columns.map((mode) => {
          const key = cellKey(v.id, mode.id);
          const change = list.find((c) => c.field === 'value' && c.mode === mode.id);
          return (
            <ValueCell
              key={key}
              ix={ix}
              variable={v}
              mode={mode}
              change={change}
              draft={drafts[key]}
              bad={drafts[key] !== undefined && !change && reasons.has(v.name)}
              onDraft={(text) => {
                const next = { ...drafts };
                if (text === null) delete next[key];
                else next[key] = text;
                setDrafts(next);
              }}
            />
          );
        })}
        {note && <span class={`tokens-td-note${note.bad ? ' is-bad' : ''}`}>{note.text}</span>}
      </div>
    );
  };

  const shownRows = rows.slice(0, limit);
  const body: preact.ComponentChildren[] = [];
  let last = '\n';
  for (const v of shownRows) {
    const g = groupOf(v.name);
    if (g !== last) {
      last = g;
      const members = rows.filter((x) => groupOf(x.name) === g);
      body.push(
        <div key={`g:${g}`} class="tokens-tr is-group" style={grid}>
          <Checkbox label={g === '' ? 'No group' : g} checked={members.every((x) => picked.has(x.id))} onChange={(on) => pick(members.map((x) => x.id), on)} />
          <span class="k-clip">{g === '' ? 'No group' : g}</span>
          <span class="tokens-tr-count">{members.length}</span>
        </div>,
      );
    }
    body.push(line(v));
  }

  const types = new Set(chosen.map((v) => v.type));
  const scopeOptions = (['color', 'number', 'string'] as const).filter((t) => types.has(t)).reduce((all, t) => all.concat(SCOPES[t].filter((o) => !all.some((x) => x.id === o.id))), [] as Array<{ id: string; label: string }>);
  const toggleScope = (id: string) => {
    if (id === EVERYWHERE) setScopes(scopes.indexOf(EVERYWHERE) === -1 ? [EVERYWHERE] : []);
    else setScopes(scopes.indexOf(id) === -1 ? scopes.filter((s) => s !== EVERYWHERE).concat(id) : scopes.filter((s) => s !== id));
  };
  const badPattern = kind === 'rename' && regex && find !== '' ? searchPattern(find, true, matchCase) : null;
  const modePick = collection.modes.length > 1 && <Select hint="Which modes change" value={collection.modes.some((m) => m.id === inMode) ? inMode : ALL} options={[{ value: ALL, label: 'In every mode' }].concat(collection.modes.map((m) => ({ value: m.id, label: `In ${m.name}` })))} onChange={setInMode} />;
  const count = plan ? new Set(plan.changes.filter((c) => picked.has(c.id) || editing).map((c) => c.id)).size : 0;
  const verb: Record<ActionId, string> = { rename: 'Rename', group: 'Move', color: 'Change', number: 'Change', scopes: 'Change', code: 'Change', publish: publish === 'hide' ? 'Hide' : 'Publish', delete: 'Delete' };

  return (
    <>
      <div class="tokens-bar">
        <div class="k-line">
          <Select
            hint="Collection"
            value={collection.id}
            options={file.collections.map((c) => ({ value: c.id, label: c.name }))}
            onChange={(id) => {
              setCollectionId(id);
              setGroup(ALL);
              setBrokenOnly(false);
              reset();
            }}
          />
          <Select hint="Group" value={inGroup} options={[{ value: ALL, label: 'All groups' }].concat(groups.map((g) => ({ value: g, label: g })))} onChange={setGroup} />
        </div>
        <div class="k-line">
          <span class="k-grow">
            <SearchField value={search} placeholder={`Search ${pluralize(own.length, 'variable')}`} onInput={setSearch} />
          </span>
          {broken.size > 0 && (
            <button type="button" class={brokenOnly ? 'k-chip is-selected' : 'k-chip'} title="Variables that point to one that was deleted, or to themselves" onClick={() => setBrokenOnly(!brokenOnly)}>
              Broken {broken.size}
            </button>
          )}
          <IconButton icon="refresh" label="Read the file again" disabled={busy} onClick={reload} />
        </div>
        <div class="tokens-tr is-head" style={grid}>
          <Checkbox label="All variables shown" checked={allPicked} onChange={(on) => pick(rows.map((v) => v.id), on)} />
          <span>Name</span>
          {wide ? <Select hint="Mode" value={columns[0].id} options={collection.modes.map((m) => ({ value: m.id, label: m.name }))} onChange={setShownMode} /> : columns.map((m) => <span key={m.id} class="k-clip">{m.name}</span>)}
        </div>
      </div>
      <Body flush>
        <div class="tokens-table">
          {busy && <Progress value={progress >= 0 ? progress : undefined} />}
          {skipped.length > 0 && <Problems title="Not changed" problems={skipped} />}
          {body}
          {rows.length === 0 && <Empty icon="search" title="No variable matches" hint={brokenOnly ? 'None of the broken ones are in this group.' : 'Try another word or group.'} />}
          <More shown={limit} total={rows.length} onMore={() => setLimit(limit + 200)} />
        </div>
      </Body>
      {chosen.length > 0 && !editing && (
        <Dock>
          <DockLine>
            <span class="k-labeltext tokens-fixed">{chosen.length} ticked</span>
            <span class="tokens-tools">
              {ACTIONS.map((a) => (
                <IconButton key={a.id} icon={a.icon} label={a.label} active={kind === a.id} onClick={() => setKind(kind === a.id ? null : a.id)} />
              ))}
            </span>
          </DockLine>
          {kind === 'rename' && (
            <>
              <DockLine>
                <Field value={find} placeholder="Find" onInput={setFind} />
                <Field value={replace} placeholder={regex ? 'Replace, $1 for a group' : 'Replace with'} onInput={setReplace} />
              </DockLine>
              <DockLine>
                <span class="tokens-tools is-start">
                  <IconButton icon="case" label="Match case" active={matchCase} onClick={() => setMatchCase(!matchCase)} />
                  <IconButton icon="regex" label="Use a regular expression" active={regex} onClick={() => setRegex(!regex)} />
                  <IconButton icon="whole-word" label="Only the last part of the name, not its groups" active={lastOnly} onClick={() => setLastOnly(!lastOnly)} />
                </span>
                <Select hint="Case" value={nameCase} options={CASES} onChange={setNameCase} />
              </DockLine>
              {typeof badPattern === 'string' && <Notice kind="warn">{badPattern}</Notice>}
            </>
          )}
          {kind === 'group' && (
            <>
              <DockLine>
                <Field label="Group" value={toGroup} placeholder="No group" onInput={setToGroup} />
              </DockLine>
              {groups.length > 0 && (
                <div class="tokens-dock-chips">
                  <Chips value={toGroup} options={groups.slice(0, 8).map((g) => ({ value: g, label: g }))} onChange={setToGroup} />
                </div>
              )}
              <DockLine>
                <Toggle label={inGroup === ALL ? 'Keep the groups they are in, inside this one' : `Keep the groups inside ${inGroup}`} checked={keepInner} onChange={setKeepInner} />
              </DockLine>
            </>
          )}
          {kind === 'color' && (
            <>
              <DockLine>
                <Slider label="Lightness" value={light} min={-50} max={50} suffix="%" onInput={setLight} />
              </DockLine>
              <DockLine>
                <Slider label="Saturation" value={saturate} min={-100} max={100} suffix="%" onInput={setSaturate} />
              </DockLine>
              <DockLine>
                <Slider label="Hue" value={hue} min={-180} max={180} suffix="°" onInput={setHue} />
              </DockLine>
              <DockLine>
                <span class="tokens-fixed">
                  <Checkbox checked={alphaOn} onChange={setAlphaOn}>
                    Opacity
                  </Checkbox>
                </span>
                {alphaOn ? <Slider value={alpha} min={0} max={100} suffix="%" onInput={setAlpha} /> : <span class="k-muted">As it is</span>}
                {modePick}
              </DockLine>
            </>
          )}
          {kind === 'number' && (
            <>
              <DockLine>
                <Segmented value={op} options={OPS} onChange={setOp} />
              </DockLine>
              <DockLine>
                <NumberField value={amount} step={0.25} suffix={op === 'multiply' ? 'times' : op === 'round' ? 'nearest' : 'px'} onInput={setAmount} />
                {modePick}
              </DockLine>
            </>
          )}
          {kind === 'scopes' && (
            <div class="tokens-dock-chips">
              <div class="k-chips">
                {[{ id: EVERYWHERE, label: 'Everywhere' }].concat(scopeOptions).map((o) => (
                  <button key={o.id} type="button" class={scopes.indexOf(o.id) === -1 ? 'k-chip' : 'k-chip is-selected'} aria-pressed={scopes.indexOf(o.id) !== -1} onClick={() => toggleScope(o.id)}>
                    {o.label}
                  </button>
                ))}
              </div>
              {scopes.length === 0 && <span class="k-muted">With none chosen, they are left out of every picker.</span>}
            </div>
          )}
          {kind === 'code' && (
            <>
              <DockLine>
                <Segmented value={platform} options={PLATFORMS} onChange={setPlatform} />
              </DockLine>
              <DockLine>
                <Field mono value={patterns[platform]} placeholder="Empty takes the code syntax away" onInput={(text) => setPatterns({ ...patterns, [platform]: text })} />
              </DockLine>
              <div class="tokens-dock-chips">
                <Chips value={patterns[platform]} options={CODE_PATTERNS[platform].map((p) => ({ value: p, label: p }))} onChange={(p) => setPatterns({ ...patterns, [platform]: p })} />
              </div>
            </>
          )}
          {kind === 'publish' && (
            <DockLine>
              <Segmented value={publish} options={PUBLISH} onChange={setPublish} />
            </DockLine>
          )}
          {kind === 'delete' && (
            <DockLine>
              <Toggle label="Give their value to variables that point to them" checked={keepValues} onChange={setKeepValues} />
            </DockLine>
          )}
        </Dock>
      )}
      <Footer
        meta={
          editing
            ? plan && plan.skipped.length > 0
              ? `${plan.skipped.length} cannot be saved`
              : 'Not saved yet'
            : kind === 'delete' && chosen.length > 0
              ? 'Usage shows which layers use them'
              : plan && count < chosen.length
                ? `${chosen.length - count} ${chosen.length - count === 1 ? 'stays' : 'stay'} as ${chosen.length - count === 1 ? 'it is' : 'they are'}`
                : chosen.length > 0
                  ? ''
                  : 'Tick rows to change many at once'
        }
      >
        {editing && (
          <Button variant="quiet" onClick={() => setDrafts({})}>
            Discard
          </Button>
        )}
        <Button variant={kind === 'delete' && !editing ? 'danger' : 'primary'} disabled={busy || !plan || plan.changes.length === 0} onClick={run}>
          {editing ? `Save ${plan ? plan.changes.length : 0}` : kind === null ? 'Apply' : `${verb[kind]} ${count > 0 ? count : ''}`}
        </Button>
      </Footer>
    </>
  );
}
