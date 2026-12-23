// Import tokens, UI side: take a file or pasted text, show per collection what would change, then write it.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, DropZone, Footer, Icon, IconButton, IconTile, Kbd, Meter, Notice, Progress, Readout, Row, SectionHeader, Segmented, TextArea, Thumb, readText, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { pluralize, rgbToHex } from '@ofp/shared';
import { client } from '../client';
import { CollectionPicker, firstPick, targetOf, type Picked } from '../components/CollectionPicker';
import { Pair, Ramp, ValueTile } from '../components/parts';
import { Problems } from '../components/Problems';
import { SpecLead, specBinds, specText } from '../components/vars';
import { tileText, valueSwatch, valueText } from '../components/values';
import type { TokenCollection, TokenValue } from '../lib/model';
import { arrange, FORMAT_LABEL, parseTokens, type CssSplit, type GroupLayout, type ParsedFile } from '../lib/parse';
import { planImport, type PlannedCollection, type PlannedStyle, type PlannedVariable } from '../lib/plan';
import { STYLE_WORD } from '../lib/stylespec';
import type { ImportFile, ImportResult, ImportSource } from './import.main';

type Show = 'all' | 'live' | 'fixed';

const LAYOUTS: ReadonlyArray<Option<GroupLayout>> = [
  { value: 'collections', label: 'Collections' },
  { value: 'name', label: 'Names' },
  { value: 'modes', label: 'Modes' },
];
const THEMES: Option<GroupLayout> = { value: 'themes', label: 'Themes' };
const SPLITS: ReadonlyArray<Option<CssSplit>> = [
  { value: 'every', label: 'a/b/c' },
  { value: 'first', label: 'a/b-c' },
  { value: 'none', label: 'a-b-c' },
];
const ACCEPT = '.json,.tokens,.css,.scss,.txt';
const NESTED = 30;
const EXAMPLE = `{
  "color": {
    "$type": "color",
    "brand": { "$value": "#6A4366" },
    "surface": { "bg": { "$value": "#F1F3F5", "$extensions": { "mode": { "Dark": "#0A0C10" } } } },
    "text": {
      "primary": { "$value": "#12181F", "$extensions": { "mode": { "Dark": "#F1F3F5" } } },
      "link": { "$value": "{color.brand}" }
    },
    "focus": { "ring": { "$value": "rgba({color.brand}, 0.4)" } }
  },
  "space": {
    "$type": "dimension",
    "base": { "$value": "8px" },
    "card": { "$value": "{space.base} * 2" },
    "section": { "$value": "{space.card} * 3 + 4px" }
  },
  "type": {
    "title": {
      "$type": "typography",
      "$value": { "fontFamily": "Inter", "fontWeight": 600, "fontSize": "24px", "lineHeight": 1.25, "letterSpacing": "-0.02em" }
    }
  },
  "elevation": {
    "raised": {
      "$type": "shadow",
      "$value": { "color": "rgba({color.text.primary}, 0.16)", "offsetX": "0px", "offsetY": "4px", "blur": "{space.card}", "spread": "0px" }
    }
  }
}`;

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

/** The loaded source on one line. Dropping a file on it replaces the source. */
function SourceCard(props: { name: string; detail: string; failed: boolean; editing: boolean; onEdit: () => void; onClear: () => void; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      class={over ? 'tokens-source is-over' : 'tokens-source'}
      title="Drop another file here to replace this one"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (files.length > 0) props.onFiles(files.slice(0, 1));
      }}
    >
      <IconTile icon="file-code" tone={props.failed ? 'warning' : 'neutral'} />
      <span class="k-crow-text">
        <span class="k-crow-title">{props.name}</span>
        <span class="k-crow-sub">{props.detail}</span>
      </span>
      <IconButton icon="folder" label="Choose another file" onClick={() => input.current?.click()} />
      <IconButton icon="edit" label="Edit the text" active={props.editing} onClick={props.onEdit} />
      <IconButton icon="x" label="Remove this file" onClick={props.onClear} />
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        onChange={(e) => {
          const el = e.currentTarget as HTMLInputElement;
          const files = Array.from(el.files ?? []);
          el.value = '';
          if (files.length > 0) props.onFiles(files);
        }}
      />
    </div>
  );
}

const colorsOf = (collection: TokenCollection): string[] => {
  const out: string[] = [];
  for (const token of collection.tokens) {
    const value = token.values[collection.defaultModeId];
    if (value && value.kind === 'color' && out.length < 4) out.push(rgbToHex(value.color));
  }
  return out;
};

export function ImportTokens() {
  const toast = useToast();
  const [source, setSource] = useState<ImportSource | null>(null);
  const [editing, setEditing] = useState(false);
  const [layout, setLayout] = useStored<GroupLayout>('import.layout', 'collections');
  const [cssSplit, setCssSplit] = useStored<CssSplit>('import.cssSplit', 'every');
  const [existing, setExisting] = useState<ImportFile | null>(null);
  const [picked, setPicked] = useState<Picked>({ id: '', newName: 'Tokens' });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [show, setShow] = useState<Show>('all');
  const saver = useRef(0);

  const reload = () =>
    client.call('import.read').then(
      (set) => {
        setExisting(set);
        return set;
      },
      (err: Error) => {
        toast(err.message, true);
        return null;
      },
    );

  /** Takes a new source and remembers it on this machine, so the panel opens on it next time. */
  const take = (next: ImportSource | null, wait = 0) => {
    setSource(next);
    setResult(null);
    window.clearTimeout(saver.current);
    saver.current = window.setTimeout(() => {
      client.call('import.remember', { source: next }).catch(() => undefined);
    }, wait);
  };

  useEffect(() => {
    reload().then((set) => set && setPicked(firstPick(set.collections.map((c) => ({ id: c.id, name: c.name, count: c.tokens.length })), 'Tokens')));
    client.call('import.last').then(
      (last) => last && setSource((now) => now || last),
      () => undefined,
    );
    const stop = client.on<{ done: number; total: number }>('import.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 0));
    // Pasting anywhere outside a text box loads the clipboard as the source.
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
      const pasted = e.clipboardData ? e.clipboardData.getData('text') : '';
      if (pasted.trim() === '') return;
      e.preventDefault();
      take({ name: 'Pasted text', text: pasted });
    };
    document.addEventListener('paste', onPaste);
    return () => {
      stop();
      document.removeEventListener('paste', onPaste);
    };
  }, []);

  const collections = useMemo(() => (existing ? existing.collections.map((c) => ({ id: c.id, name: c.name, count: c.tokens.length })) : []), [existing]);
  const text = source ? source.text : '';

  const parsed = useMemo((): { file: ParsedFile | null; error: string } => {
    if (text.trim() === '') return { file: null, error: '' };
    try {
      return { file: parseTokens(text), error: '' };
    } catch (err) {
      return { file: null, error: err instanceof Error ? err.message : 'Could not read this text.' };
    }
  }, [text]);
  const file = parsed.file;

  const target = targetOf(collections, picked);
  const arranged = useMemo(() => (file ? arrange(file, { layout, collection: target, cssSplit }) : null), [file, layout, cssSplit, target.id, target.name]);
  const plan = useMemo(() => (arranged && existing ? planImport(arranged.groups, existing, { styles: arranged.styles, extras: file ? file.extras : [], styleNames: existing.styleNames }) : null), [arranged, existing, file]);
  const problems = useMemo(() => (file && arranged && plan ? file.problems.concat(arranged.problems, plan.problems) : []), [file, arranged, plan]);

  const styles = plan ? plan.styles : [];
  const variableWrites = plan ? plan.create + plan.update : 0;
  const writes = variableWrites + styles.length;
  const isLive = (v: PlannedVariable) => v.values.some((x) => x.value.kind === 'alias');
  const isFixed = (v: PlannedVariable) => v.values.some((x) => x.formula !== undefined);
  const wanted = (v: PlannedVariable) => (show === 'live' ? isLive(v) : show === 'fixed' ? isFixed(v) : true);
  const planned = plan ? plan.collections.reduce((all, c) => all.concat(c.variables), [] as PlannedVariable[]) : [];
  const live = planned.filter(isLive).length;
  const fixed = planned.filter(isFixed).length;
  const shown = plan ? plan.collections.filter((c) => c.variables.some(wanted)) : [];
  const shows: ReadonlyArray<ChipOption<Show>> = [
    { value: 'all', label: 'All', count: planned.length },
    { value: 'live', label: 'Live references', count: live },
    { value: 'fixed', label: 'Worked out', count: fixed },
  ];
  const newCollections = shown.filter((c) => c.id === null).length;
  const newModes = shown.reduce((sum, c) => sum + c.addModes.length, 0);
  const isJson = !!file && file.format !== 'css';
  // In the collections layout only tokens outside any group need a collection picked for them.
  const themed = isJson && file !== null && layout === 'themes' && file.themes.length > 0;
  const needsTarget = !!file && !themed && file.tokens.length > 0 && (!isJson || layout === 'name' || layout === 'modes' || file.tokens.some((t) => t.path.length < 2));
  const needsName = needsTarget && !target.id && target.name === '';

  const load = (files: File[]) => {
    readText(files[0]).then(
      (content) => take({ name: files[0].name, text: content }),
      () => toast('Could not read that file.', true),
    );
  };

  const run = () => {
    if (!arranged || busy) return;
    setBusy(true);
    setProgress(0);
    client
      .call('import.apply', { groups: arranged.groups, styles: arranged.styles, extras: file ? file.extras : [] })
      .then(
        (done) => {
          setResult(done);
          toast(`Created ${done.created + (done.styles ? done.styles.created : 0)}, updated ${done.updated + (done.styles ? done.styles.updated : 0)}`);
          return reload();
        },
        (err: Error) => toast(err.message, true),
      )
      .then(() => setBusy(false));
  };

  const editor = editing && (
    <TextArea mono rows={7} value={text} placeholder="W3C design-token JSON, Tokens Studio JSON, or CSS custom properties" onInput={(next) => take(next === '' ? null : { name: source ? source.name : 'Pasted text', text: next }, 600)} />
  );

  if (!source) {
    return (
      <>
        <Body>
          <DropZone accept={ACCEPT} title="Drop a token file" hint="JSON or CSS. Click to browse." onFiles={load} />
          <div class="k-line">
            <Button size="s" variant="quiet" icon="edit" onClick={() => setEditing(!editing)}>
              Paste text
            </Button>
            <Button size="s" variant="quiet" icon="file-code" onClick={() => take({ name: 'Example tokens', text: EXAMPLE })}>
              Try an example
            </Button>
            <span class="k-grow" />
            <span class="k-line k-muted">
              <Kbd>{isMac ? 'Cmd' : 'Ctrl'}</Kbd>
              <Kbd>V</Kbd>
            </span>
          </div>
          {editor}
          {existing && existing.collections.length > 0 && (
            <div>
              <SectionHeader title="In this file" meta={pluralize(existing.collections.length, 'collection')} />
              {existing.collections.map((c) => (
                <Row key={c.id} lead={<Ramp colors={colorsOf(c)} />} title={c.name} sub={`${pluralize(c.tokens.length, 'variable')} · ${c.modes.map((m) => m.name).join(', ')}`} />
              ))}
            </div>
          )}
        </Body>
        <Footer meta="No file yet">
          <Button variant="primary" disabled>
            Import
          </Button>
        </Footer>
      </>
    );
  }

  /** The value an existing variable holds now, in the mode a planned value is for. */
  const before = (pc: PlannedCollection, name: string, mode: string): { value: TokenValue | undefined; modeName: string } => {
    const c = existing && pc.id ? existing.collections.find((x) => x.id === pc.id) : undefined;
    if (!c) return { value: undefined, modeName: mode };
    const m = mode === '' ? c.modes.find((x) => x.id === c.defaultModeId) : c.modes.find((x) => x.name === mode);
    const token = c.tokens.find((t) => t.name === name);
    return { value: token && m ? token.values[m.id] : undefined, modeName: m ? m.name : mode };
  };

  const variableRow = (pc: PlannedCollection, pv: PlannedVariable) => {
    const changed = pv.values.filter((v) => v.changed);
    const first = pv.action === 'create' || changed.length === 0 ? pv.values.find((v) => v.mode === '') || pv.values[0] : changed[0];
    const state = pv.action === 'create' ? <Badge kind="info">New</Badge> : pv.action === 'update' ? <Badge kind="warn">Update</Badge> : undefined;
    if (!first) return <Row key={pv.name} lead={<IconTile icon="text" tone="neutral" />} title={pv.name} sub="Description changes" trail={state} />;
    const next = first.value;
    const nextColor = next.kind === 'color' ? rgbToHex(next.color) : null;
    const trail = (
      <>
        {isLive(pv) && <Badge kind="component">Live</Badge>}
        {isFixed(pv) && <Badge>Fixed</Badge>}
        {state}
      </>
    );
    const written = first.formula !== undefined ? `${first.formula} = ${valueText(next)}` : valueText(next);
    const hint = pv.values.map((v) => `${v.mode === '' ? '' : `${v.mode}: `}${v.formula !== undefined ? `${v.formula} = ` : ''}${valueText(v.value)}`).join('\n');
    if (pv.action !== 'update') {
      const lead = nextColor ? <Thumb color={nextColor} /> : next.kind === 'alias' ? <IconTile icon="link" tone="neutral" /> : <ValueTile>{tileText(next)}</ValueTile>;
      return <Row key={pv.name} lead={lead} title={pv.name} sub={written + (pv.values.length > 1 ? ` · ${pluralize(pv.values.length, 'mode')}` : '')} hint={hint} trail={trail} />;
    }
    const old = before(pc, pv.name, first.mode);
    const oldColor = existing ? valueSwatch(existing, old.value, old.modeName) : null;
    const lead = nextColor ? <Pair a={oldColor} b={nextColor} /> : next.kind === 'alias' ? <IconTile icon="link" tone="neutral" /> : <ValueTile>{tileText(next)}</ValueTile>;
    const where = first.mode !== '' || pv.values.length > 1 ? ` · ${old.modeName}` : '';
    const more = changed.length > 1 ? ` · +${changed.length - 1}` : '';
    return <Row key={pv.name} lead={lead} title={pv.name} sub={`${valueText(old.value)} to ${written}${where}${more}`} hint={hint} trail={trail} />;
  };

  const styleRow = (s: PlannedStyle) => {
    const binds = specBinds(s.spec);
    return (
      <Row
        key={`${s.spec.kind} ${s.spec.name}`}
        lead={<SpecLead spec={s.spec} />}
        title={s.spec.name}
        sub={`${specText(s.spec)}${binds > 0 ? ` · ${binds} bound` : ''}`}
        hint={binds > 0 ? `${pluralize(binds, 'field')} follow a variable` : undefined}
        trail={s.action === 'create' ? <Badge kind="info">New</Badge> : <Badge kind="warn">Update</Badge>}
      />
    );
  };
  const stylesRow = () => {
    const words = (['paint', 'text', 'effect'] as const).map((k) => [styles.filter((s) => s.spec.kind === k).length, STYLE_WORD[k].toLowerCase()] as const).filter(([n]) => n > 0);
    const isOpen = open['\nstyles'] === undefined ? styles.length <= 8 : open['\nstyles'];
    const fresh = styles.filter((s) => s.action === 'create').length;
    return (
      <div>
        <Row
          lead={<SpecLead spec={styles[0].spec} />}
          title="Styles"
          sub={words.map(([n, word]) => pluralize(n, word)).join(', ')}
          trail={
            <>
              {fresh > 0 && <Badge kind="info">New {fresh}</Badge>}
              {styles.length - fresh > 0 && <Badge kind="warn">Updates {styles.length - fresh}</Badge>}
              <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={12} class="k-muted" />
            </>
          }
          onClick={() => setOpen({ ...open, '\nstyles': !isOpen })}
        />
        {isOpen && (
          <div class="tokens-nest">
            {styles.slice(0, NESTED).map(styleRow)}
            {styles.length > NESTED && <div class="k-muted">And {styles.length - NESTED} more</div>}
          </div>
        )}
      </div>
    );
  };

  const collectionRow = (pc: PlannedCollection, index: number) => {
    const create = pc.variables.filter((v) => v.action === 'create').length;
    const update = pc.variables.filter((v) => v.action === 'update').length;
    const changes = pc.variables.filter((v) => (show === 'all' ? v.action !== 'unchanged' : wanted(v)));
    const c = existing && pc.id ? existing.collections.find((x) => x.id === pc.id) : undefined;
    const modes = (c ? c.modes.map((m) => m.name) : [pc.renameDefault || 'Mode 1']).concat(pc.addModes);
    const colors: string[] = [];
    for (const v of pc.variables) {
      const value = v.values.length > 0 ? v.values[0].value : undefined;
      if (value && value.kind === 'color' && colors.length < 4) colors.push(rgbToHex(value.color));
    }
    // The first collection with something to review starts open.
    const firstWithChanges = shown.findIndex((x) => x.variables.some((v) => v.action !== 'unchanged'));
    const isOpen = open[pc.name] === undefined ? show !== 'all' || index === firstWithChanges : open[pc.name];
    return (
      <div key={pc.name}>
        <Row
          lead={<Ramp colors={colors} />}
          title={pc.name}
          sub={`${pc.id === null ? 'New collection · ' : ''}${pluralize(pc.variables.length, 'variable')} · ${modes.join(', ')}`}
          trail={
            <>
              {create > 0 && <Badge kind="info">New {create}</Badge>}
              {update > 0 && <Badge kind="warn">Updates {update}</Badge>}
              {changes.length === 0 && <Badge>Unchanged</Badge>}
              {changes.length > 0 && <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={12} class="k-muted" />}
            </>
          }
          onClick={changes.length > 0 ? () => setOpen({ ...open, [pc.name]: !isOpen }) : undefined}
        />
        {isOpen && changes.length > 0 && (
          <div class="tokens-nest">
            {changes.slice(0, NESTED).map((pv) => variableRow(pc, pv))}
            {changes.length > NESTED && <div class="k-muted">And {changes.length - NESTED} more</div>}
          </div>
        )}
      </div>
    );
  };

  const detail = file ? `${FORMAT_LABEL[file.format]} · ${pluralize(file.tokens.length + file.styles.length, 'token')}${file.modes.length > 0 ? ` · ${file.modes.join(', ')}` : ''}` : parsed.error ? 'Could not be read' : 'Empty';
  const meta = plan
    ? [newCollections > 0 ? pluralize(newCollections, 'new collection') : '', newModes > 0 ? pluralize(newModes, 'new mode') : '', problems.length > 0 ? `${problems.length} skipped` : ''].filter(Boolean).join(' · ') || 'Nothing skipped'
    : '';

  return (
    <>
      <Body>
        <SourceCard
          name={source.name}
          detail={detail}
          failed={parsed.error !== ''}
          editing={editing}
          onEdit={() => setEditing(!editing)}
          onClear={() => {
            take(null);
            setEditing(false);
          }}
          onFiles={load}
        />
        {editor}
        {parsed.error && <Notice kind="warn">{parsed.error}</Notice>}
        {busy && <Progress value={progress} />}
        {plan && (
          <div class="k-stack">
            <Readout value={writes} caption={writes === 0 ? `Nothing to change · ${plan.unchanged} already match` : `${plan.create} new · ${plan.update} updated${styles.length > 0 ? ` · ${pluralize(styles.length, 'style')}` : ` · ${plan.unchanged} unchanged`}`} />
            <Meter
              parts={[
                { value: plan.create, kind: 'info', label: 'new' },
                { value: plan.update, kind: 'warn', label: 'updated' },
                { value: plan.unchanged, kind: 'rest', label: 'unchanged' },
              ]}
            />
          </div>
        )}
        {file && isJson && file.groups.length > 0 && <Segmented label="Groups become" value={layout === 'themes' && file.themes.length === 0 ? 'collections' : layout} options={file.themes.length > 0 ? LAYOUTS.concat(THEMES) : LAYOUTS} onChange={setLayout} />}
        {file && !isJson && <Segmented label="Dashes become" value={cssSplit} options={SPLITS} onChange={setCssSplit} />}
        {needsTarget && <CollectionPicker label={isJson && layout === 'collections' ? 'Ungrouped into' : 'Collection'} collections={collections} value={picked} onChange={setPicked} />}
        {live + fixed > 0 && <Chips value={show} options={shows} onChange={setShow} />}
        {shown.length > 0 && <div>{shown.map(collectionRow)}</div>}
        {show === 'all' && styles.length > 0 && stylesRow()}
        {fixed > 0 && !result && <Notice>Figma variables cannot hold a sum. {pluralize(fixed, 'token')} with maths or a colour change {fixed === 1 ? 'is' : 'are'} written as the result, and will not follow the variables {fixed === 1 ? 'it was' : 'they were'} worked out from.</Notice>}
        {file && file.borders > 0 && !result && <Notice>Figma has no border style, so {pluralize(file.borders, 'border')} became a colour and a width variable each.</Notice>}
        {result && (
          <Notice>
            Created {result.created} and updated {result.updated}. {pluralize(result.aliases, 'reference')} written as aliases.
            {result.styles ? ` Styles: ${result.styles.created} created, ${result.styles.updated} updated.` : ''}
            {result.modesAdded.length > 0 ? ` New modes: ${result.modesAdded.join(', ')}.` : ''}
          </Notice>
        )}
        {newModes > 0 && !result && <Notice>A new mode needs room in the file's Figma plan. If there is none, the values for that mode are skipped and listed here.</Notice>}
        <Problems title={result ? 'Not written' : 'Skipped'} problems={result ? result.skipped : problems} />
      </Body>
      <Footer meta={meta}>
        <Button variant="primary" disabled={busy || !plan || writes === 0 || needsName} onClick={run}>
          Import {writes > 0 ? writes : ''}
        </Button>
      </Footer>
    </>
  );
}
