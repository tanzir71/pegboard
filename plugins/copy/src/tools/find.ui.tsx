// Find and replace, UI side: type a pattern, see every match in its sentence, replace one or all.
// The pattern is checked here as you type; searching and replacing happen in the sandbox with the same lib code.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Body, Button, Chip, Empty, Field, Footer, Icon, IconButton, Notice, Progress, Row, SectionHeader, Select, useSelection, useStored, useToast, type IconName, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Marked, oneLine } from '../components/Marked';
import { useShow } from '../components/show';
import { patternError, type FindOptions } from '../lib/find';
import type { FindKind, FindKinds, FindMatch, FindRequest, FindResult } from './find.main';

type Scope = 'selection' | 'page' | 'file';

interface Settings {
  /** The last search is kept, as in any find box, so closing the panel does not lose it. */
  query: string;
  replacement: string;
  scope: Scope;
  options: FindOptions;
  names: boolean;
  kinds: FindKinds;
}

const DEFAULTS: Settings = { query: '', replacement: '', scope: 'page', options: { matchCase: false, wholeWord: false, regex: false }, names: false, kinds: { text: true, props: false, styles: false, variables: false } };
const KINDS: ReadonlyArray<{ value: keyof FindKinds | 'names'; label: string; hint: string }> = [
  { value: 'text', label: 'Text', hint: 'The text on the canvas' },
  { value: 'props', label: 'Properties', hint: 'Component property names, and text values that no layer shows' },
  { value: 'variables', label: 'Variables', hint: 'String variables of this file, in every mode' },
  { value: 'styles', label: 'Styles', hint: 'Names and descriptions of the text styles in this file' },
  { value: 'names', label: 'Names', hint: 'Layer names. Not inside instances, and not text layers named after their own text' },
];
const KIND_ICON: Record<FindKind, IconName> = { text: 'text', name: 'layers', prop: 'component', style: 'type-size', variable: 'variable' };
const SCOPES: ReadonlyArray<Option<Scope>> = [
  { value: 'selection', label: 'Selection' },
  { value: 'page', label: 'This page' },
  { value: 'file', label: 'File' },
];

/** What the match is in, when it is not the text of a layer. */
const labelOf = (m: FindMatch) => (m.kind === 'name' ? 'Layer name' : m.label || '');
const keyOf = (m: FindMatch) => `${m.kind}:${m.id}:${m.field || ''}:${m.start}`;

export function FindReplace() {
  const toast = useToast();
  const show = useShow();
  const selection = useSelection();
  const [stored, setStored, ready] = useStored<Settings>('find.settings', DEFAULTS);
  const settings: Settings = { ...DEFAULTS, ...stored, options: { ...DEFAULTS.options, ...(stored ? stored.options : {}) }, kinds: { ...DEFAULTS.kinds, ...(stored ? stored.kinds : {}) } };
  const { query, replacement, options, scope } = settings;
  const [result, setResult] = useState<FindResult | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState('');
  const ticket = useRef(0);
  const patch = (next: Partial<Settings>) => setStored({ ...settings, ...next });
  const option = (next: Partial<FindOptions>) => patch({ options: { ...options, ...next } });

  const invalid = patternError(query, options);
  const { kinds } = settings;
  const nowhere = !settings.names && !kinds.text && !kinds.props && !kinds.styles && !kinds.variables;
  // Styles and variables belong to the file, so on their own they need no pages.
  const inLayers = settings.names || kinds.text || kinds.props;
  const request = (): FindRequest => ({ query, options, names: settings.names, kinds, scope, replacement });

  const search = () => {
    const mine = ++ticket.current;
    if (query === '' || invalid || nowhere) {
      setResult(null);
      setProblem('');
      setBusy(false);
      return;
    }
    setBusy(true);
    client.call('find.search', request()).then(
      (next) => {
        if (mine !== ticket.current) return;
        setResult(next);
        setProblem('');
        setBusy(false);
      },
      (err: Error) => {
        if (mine !== ticket.current) return;
        setResult(null);
        setProblem(err.message);
        setBusy(false);
      },
    );
  };

  // Search as you type. The whole file loads every page, so that scope waits for Enter or the button.
  useEffect(() => {
    if (!ready) return;
    if (scope === 'file' && inLayers) {
      ticket.current++;
      setResult(null);
      setBusy(false);
      return;
    }
    const timer = setTimeout(search, 300);
    return () => clearTimeout(timer);
  }, [ready, query, replacement, scope, settings.names, kinds.text, kinds.props, kinds.styles, kinds.variables, options.matchCase, options.wholeWord, options.regex, scope === 'selection' ? selection : null]);

  const total = result ? result.total : 0;
  const unit = kinds.props || kinds.styles || kinds.variables ? 'place' : 'layer';

  const replaceOne = async (m: FindMatch) => {
    if (m.next === null) return;
    setBusy(true);
    try {
      const outcome = await client.call('find.replaceOne', { id: m.id, kind: m.kind, field: m.field, start: m.start, end: m.end, raw: m.raw, next: m.next });
      if (outcome === 'done') toast(m.next === '' ? 'Deleted' : 'Replaced');
      else if (outcome === 'stale') toast('It changed since the search. Searching again.', true);
      else if (outcome === 'font') toast('That layer uses a font that is not installed, so its text cannot be changed.', true);
      else if (outcome === 'locked') toast(m.kind === 'name' ? 'That layer name cannot be changed.' : 'Figma does not allow that change.', true);
      else toast('It is no longer in the file.', true);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not replace that match.', true);
    }
    search();
  };

  const replaceAll = async () => {
    setBusy(true);
    try {
      const done = await client.call('find.replaceAll', { ...request(), replacement });
      const notes: string[] = [];
      if (done.missingFont > 0) notes.push(`${pluralize(done.missingFont, 'layer')} skipped for a missing font`);
      if (done.lockedNames > 0) notes.push(`${pluralize(done.lockedNames, 'layer name')} could not be changed`);
      if (done.locked > 0) notes.push(`${pluralize(done.locked, 'property or style', 'properties or styles')} could not be changed`);
      toast(`Replaced ${pluralize(done.replaced, 'match', 'matches')} in ${pluralize(done.layers, unit)}${notes.length > 0 ? `. ${notes.join(', ')}.` : ''}`, done.replaced === 0);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not replace.', true);
    }
    search();
  };

  const verb = replacement === '' ? 'Delete' : 'Replace';
  const place = scope === 'selection' ? 'Selection' : scope === 'file' ? 'Whole file' : selection.pageName || 'This page';
  const waiting = scope === 'file' && inLayers && !result && query !== '' && !invalid && problem === '';

  return (
    <>
      <div class="copy-top">
        <div class="k-line">
          <Field value={query} mono={options.regex} placeholder={options.regex ? 'Find a pattern: (\\d+) items?' : 'Find'} onInput={(next) => patch({ query: next })} onEnter={search} />
          <span class="copy-icons">
            <IconButton icon="case" label="Match case" active={options.matchCase} onClick={() => option({ matchCase: !options.matchCase })} />
            <IconButton icon="whole-word" label="Whole words only" active={options.wholeWord} onClick={() => option({ wholeWord: !options.wholeWord })} />
            <IconButton icon="regex" label="Regular expression" active={options.regex} onClick={() => option({ regex: !options.regex })} />
          </span>
        </div>
        <div class="k-line">
          <Field value={replacement} mono={options.regex} placeholder={options.regex ? 'Replace with: $1 products' : 'Replace with'} onInput={(next) => patch({ replacement: next })} onEnter={search} />
          <span class="copy-scope">
            <Select hint="Where to look" value={scope} options={SCOPES} onChange={(next) => patch({ scope: next })} />
          </span>
        </div>
        <div class="k-chips copy-kinds" role="group" aria-label="What to search">
          {KINDS.map((k) => {
            const on = k.value === 'names' ? settings.names : kinds[k.value];
            return (
              <Chip key={k.value} selected={on} title={k.hint} onClick={() => patch(k.value === 'names' ? { names: !on } : { kinds: { ...kinds, [k.value]: !on } })}>
                {k.label}
              </Chip>
            );
          })}
        </div>
        {options.regex && !invalid && <span class="k-muted">In the replacement, $1 is the first group, $&amp; the whole match and \n a line break.</span>}
        {invalid && <Notice kind="warn">{invalid}</Notice>}
        {problem !== '' && <Notice kind="warn">{problem}</Notice>}
        {busy && !result && <Progress />}
      </div>

      <Body flush>
        {nowhere && query !== '' && <Empty icon="search" title="Pick where to look" hint="Turn on text, properties, variables, styles or names above." />}
        {ready && query === '' && <Empty icon="search" title="Type what to find" hint="Every match is listed here in its sentence, with the layer it sits in." />}
        {waiting && !busy && <Empty icon="file" title="Search every page" hint="All pages are loaded first, which takes a while in a large file. Press Enter or the button below to start." />}
        {result && total === 0 && <Empty icon="search" title="No matches" hint={scope === 'file' ? 'Nothing in this file reads like that. Check the options beside the find box.' : `Nothing in ${place} reads like that. Try the whole file, or check the options beside the find box.`} />}
        {result && total > 0 && (
          <>
            <SectionHeader inset title={`${pluralize(total, 'match', 'matches')} in ${pluralize(result.layers, unit)}`} meta={inLayers ? place : 'This file'} />
            {result.matches.map((m) => (
              <Row
                key={keyOf(m)}
                lead={<Icon name={KIND_ICON[m.kind]} size={14} class="k-muted" />}
                title={<Marked before={m.before} match={m.match} after={m.after} />}
                sub={options.regex && m.next !== null && m.next !== '' ? `Becomes ${oneLine(m.next)} · ${m.path}` : labelOf(m) !== '' ? `${labelOf(m)} · ${m.path}` : m.path}
                hint={labelOf(m) !== '' ? `${labelOf(m)}: ${m.path}` : m.path}
                selected={current === keyOf(m)}
                onClick={() => {
                  setCurrent(keyOf(m));
                  // A style or variable is not on the canvas.
                  if (m.kind !== 'style' && m.kind !== 'variable') show([m.id], scope === 'selection');
                }}
                trail={
                  <span class="copy-quiet">
                    <Button size="s" variant="quiet" disabled={busy || m.next === null || m.next === m.raw} onClick={() => replaceOne(m)}>
                      {verb}
                    </Button>
                  </span>
                }
              />
            ))}
            {result.truncated && <div class="copy-note">These are the first {result.matches.length}. The button below covers all {total}.</div>}
          </>
        )}
        {result && result.bound > 0 && (
          <div class="copy-note">
            {pluralize(result.bound, 'matching layer')} {result.bound === 1 ? 'shows' : 'show'} a variable and {result.bound === 1 ? 'is' : 'are'} left out. {kinds.variables ? 'Changing the variable changes them.' : 'Turn on Variables to change the text there.'}
          </div>
        )}
        {settings.names && query !== '' && <div class="copy-note">Layer names inside instances, and text layers named after their own text, are not searched.</div>}
      </Body>

      <Footer meta={query === '' ? '' : busy ? 'Working' : result ? (total > 0 ? `${pluralize(result.layers, unit)} will change` : 'No matches') : ''}>
        {waiting ? (
          <Button variant="primary" disabled={busy} onClick={search}>
            Find in file
          </Button>
        ) : (
          <Button variant="primary" disabled={busy || invalid !== null || total === 0} onClick={replaceAll}>
            {total > 0 ? `${verb} ${total}` : 'Replace'}
          </Button>
        )}
      </Footer>
    </>
  );
}
