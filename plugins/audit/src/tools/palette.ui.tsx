// Palette contrast, UI side: one pair as real text, then every text colour against every background with its ratio and level.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Footer, IconButton, Notice, Progress, Row, SectionHeader, Segmented, Select, Swatch, copyText, saveFile, safeName, useSelection, useStored, useToast, type BadgeKind, type ChipOption } from '@ofp/kit';
import { pluralize, rgbToHex } from '@ofp/shared';
import { client } from '../client';
import { Loading, Top } from '../components/parts';
import { LEVELS, LEVEL_HINT, LEVEL_MIN, LEVEL_TEXT, baseFor, buildGrid, countLevels, firstPair, gridToCsv, gridToMarkdown, guessRole, nearestPassing, pairOf, scoreText, seen, splitRoles, type Method, type Pair, type PairLevel, type Role } from '../lib/palette';
import { thousands } from '../lib/scope';
import type { PaletteData, PaletteSource, SourceColour } from './palette.main';

type Filter = 'all' | PairLevel;
type Change = 'text' | 'back';

/** Backgrounds on show at once, so the grid never scrolls sideways. */
const PAGE = 5;
/** What fits a table on the canvas that a person can still read. */
const TABLE = { texts: 40, backs: 20 };
const ROWS = 60;

const BADGE: Record<PairLevel, BadgeKind> = { best: 'pass', good: 'pass', large: 'warn', fail: 'fail' };
const ROLE_NEXT: Record<Role, Record<Change, Role>> = {
  both: { text: 'back', back: 'text' },
  text: { text: 'none', back: 'both' },
  back: { text: 'both', back: 'none' },
  none: { text: 'text', back: 'back' },
};
const hasRole = (role: Role, side: Change) => role === 'both' || role === side;
/** "muted" of "text/muted": the end of a name says the most in a narrow column. */
const tail = (name: string) => name.split('/').pop() as string;

export function Palette() {
  const toast = useToast();
  const sel = useSelection();
  const [source, setSource, ready] = useStored<PaletteSource>('palette.source', 'variables');
  const [method, setMethod] = useStored<Method>('palette.method', 'wcag');
  const [roles, setRoles] = useStored<Record<string, Role>>('palette.roles', {});
  const [data, setData] = useState<PaletteData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [picking, setPicking] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<{ text: string; back: string } | null>(null);
  const [change, setChange] = useState<Change>('text');
  const [limit, setLimit] = useState(ROWS);
  const turn = useRef(0);

  const read = (from: PaletteSource, collection?: string, mode?: string, keep = false) => {
    const mine = ++turn.current;
    setBusy(true);
    client.call('palette.read', { source: from, collection, mode }).then(
      (next) => {
        if (mine !== turn.current) return;
        setData(next);
        setError('');
        setBusy(false);
        if (keep) return;
        setPage(0);
        setOpen(null);
        setLimit(ROWS);
      },
      (err: Error) => {
        if (mine !== turn.current) return;
        setError(err.message);
        setBusy(false);
      },
    );
  };
  useEffect(() => {
    if (ready) read(source);
  }, [ready]);
  // Colours off the canvas follow what is selected.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else if (source === 'selection') read('selection');
  }, [sel]);

  const colours = data ? data.colours : [];
  const roleOf = (c: SourceColour): Role => roles[c.id] || c.used || guessRole(c.name, c.scopes);
  const { texts, backs } = useMemo(() => splitRoles(colours, roleOf), [data, roles]);
  const modeName = data ? (data.modes.find((m) => m.id === data.mode) || { name: '' }).name : '';
  const base = baseFor(modeName);
  const grid = useMemo(() => buildGrid(texts, backs, method, base), [texts, backs, method, modeName]);
  const counts = useMemo(() => countLevels(grid), [grid]);

  if (!data) {
    return (
      <>
        <Body flush>{error && !busy ? <Empty icon="alert" title="Could not read the colours" hint={error} /> : <Loading text="Reading colours" />}</Body>
        <Footer meta="" />
      </>
    );
  }

  const choose = (next: PaletteSource) => {
    setSource(next);
    read(next);
  };
  const sources = (
    <div class="audit-pairline">
      <span class="audit-fill">
        <Segmented
          value={source}
          options={[
            { value: 'variables', label: 'Variables' },
            { value: 'styles', label: 'Styles' },
            { value: 'selection', label: 'Selection' },
          ]}
          onChange={choose}
        />
      </span>
      <IconButton icon="sliders" label="Choose text and background colours" active={picking} disabled={colours.length === 0} onClick={() => setPicking(!picking)} />
    </div>
  );
  const collections = source === 'variables' && data.collections.length > 0 && (data.collections.length > 1 || data.modes.length > 1) && (
    <div class="audit-pairline">
      {data.collections.length > 1 && (
        <span class="audit-fill">
          <Select hint="Collection" value={data.collection} options={data.collections.map((c) => ({ value: c.id, label: c.name }))} onChange={(id) => read('variables', id)} />
        </span>
      )}
      {data.modes.length > 1 && (
        <span class="audit-fill">
          {data.modes.length <= 3 ? (
            <Segmented value={data.mode} options={data.modes.map((m) => ({ value: m.id, label: m.name }))} onChange={(id) => read('variables', data.collection, id, true)} />
          ) : (
            <Select hint="Mode" value={data.mode} options={data.modes.map((m) => ({ value: m.id, label: m.name }))} onChange={(id) => read('variables', data.collection, id, true)} />
          )}
        </span>
      )}
    </div>
  );

  if (colours.length === 0) {
    const hint = source === 'variables' ? 'This file has no colour variables. Use its styles or the layers you select.' : source === 'styles' ? 'This file has no colour styles with one solid colour.' : 'Select a frame to compare the colours in it.';
    return (
      <>
        <Body flush>
          <Top>{sources}</Top>
          {busy ? <Loading text="Reading colours" /> : <Empty icon="palette" title={source === 'selection' ? 'Select a frame' : 'No colours here'} hint={hint} />}
        </Body>
        <Footer meta={`${pluralize(data.collections.reduce((n, c) => n + c.count, 0), 'variable')}, ${pluralize(data.styles, 'style')}`} />
      </>
    );
  }

  // The pair on show: the one that was clicked, as long as both of its colours are still in the grid.
  const clicked = open && texts.find((t) => t.id === open.text) && backs.find((b) => b.id === open.back);
  const pair: Pair | null = clicked ? pairOf(texts.find((t) => t.id === open.text) as SourceColour, backs.find((b) => b.id === open.back) as SourceColour, method, base) : firstPair(grid);
  const goal = LEVEL_MIN[method].good;
  const passes = pair !== null && pair.score >= goal;
  const fixed = pair && !passes ? nearestPassing(pair, change, goal, method, base) : null;
  const changed = pair ? ((change === 'text' ? pair.text : pair.back) as SourceColour) : null;

  const write = () => {
    if (!changed || !changed.target || !fixed || busy) return;
    setBusy(true);
    client.call('palette.apply', { target: changed.target, hex: fixed }).then(
      (res) => {
        toast(`${res.name} is now ${fixed}`);
        read(source, data.collection, data.mode, true);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };

  const matches = (p: Pair) => (filter === 'all' || p.level === filter) && (p.text.id !== p.back.id || filter === 'all');
  const pages = Math.max(1, Math.ceil(backs.length / PAGE));
  const at = Math.min(page, pages - 1);
  const from = at * PAGE;
  const cols = backs.slice(from, from + PAGE);
  const rows = grid.filter((row) => row.slice(from, from + PAGE).some(matches));
  const total = counts.best + counts.good + counts.large + counts.fail;
  const chips: Array<ChipOption<Filter>> = [{ value: 'all', label: 'All', count: total }];
  for (const level of LEVELS) if (counts[level] > 0) chips.push({ value: level, label: LEVEL_TEXT[method][level], count: counts[level] });

  const title = `Palette contrast${source === 'variables' ? `, ${(data.collections.find((c) => c.id === data.collection) || { name: '' }).name}${data.modes.length > 1 ? ` ${modeName}` : ''}` : source === 'styles' ? ', styles' : ', selection'}`;
  const place = () => {
    if (busy) return;
    const t = texts.slice(0, TABLE.texts);
    const b = backs.slice(0, TABLE.backs);
    const cells = grid.slice(0, TABLE.texts).map((row) =>
      row.slice(0, TABLE.backs).map((p) => {
        const { fg, bg } = seen(p.text, p.back, base);
        return { score: scoreText(p.score, method), level: p.level, fg: rgbToHex(fg), bg: rgbToHex(bg), same: p.text.id === p.back.id };
      }),
    );
    const plain = (c: SourceColour) => ({ id: c.id, name: c.name, hex: c.hex, alpha: c.alpha });
    const cut = t.length < texts.length || b.length < backs.length;
    setBusy(true);
    client
      .call('palette.place', {
        key: `${source}/${data.collection}/${data.mode}/${method}`,
        title,
        sub: `${pluralize(t.length, 'text colour')} on ${pluralize(b.length, 'background')}. ${method === 'wcag' ? 'WCAG 2 contrast ratio' : 'APCA lightness contrast, Lc'}.`,
        method,
        texts: t.map(plain),
        backs: b.map(plain),
        cells,
        note: cut ? `The first ${t.length} of ${texts.length} text colours and ${b.length} of ${backs.length} backgrounds.` : '',
      })
      .then(
        (res) => {
          setBusy(false);
          toast(`${res.updated ? 'Updated the table' : 'Placed a table'} with ${pluralize(res.pairs, 'pair')}${cut ? '. The rest is in the CSV' : ''}`);
        },
        (err: Error) => {
          setBusy(false);
          toast(err.message, true);
        },
      );
  };

  return (
    <>
      <Body flush>
        <Top>
          {sources}
          {collections}
          {busy && <Progress />}
          {!picking && pair && <PairView pair={pair} method={method} base={base} />}
          {!picking && pair && !passes && changed && (
            <div class="audit-pairline">
              <span class="audit-swapside is-wide">
                <Segmented
                  value={change}
                  options={[
                    { value: 'text', label: 'Text' },
                    { value: 'back', label: 'Background' },
                  ]}
                  onChange={setChange}
                />
              </span>
              {fixed ? (
                <>
                  <Swatch color={fixed} />
                  <span class="k-grow k-clip" title={changed.target ? targetText(changed) : changed.locked}>
                    {fixed}, {scoreText(pairOf(change === 'text' ? { ...pair.text, hex: fixed } : pair.text, change === 'back' ? { ...pair.back, hex: fixed } : pair.back, method, base).score, method)}
                  </span>
                  {changed.target ? (
                    <Button size="s" disabled={busy} title={`Save to the ${changed.target.kind}. ${targetText(changed)}`} onClick={write}>
                      Save
                    </Button>
                  ) : (
                    <Button size="s" title={changed.locked} onClick={() => (copyText(fixed) ? toast(`Copied ${fixed}`) : toast('Could not copy', true))}>
                      Copy
                    </Button>
                  )}
                </>
              ) : (
                <span class="k-muted k-grow">No lightness of this {change === 'text' ? 'text' : 'background'} colour gets there. Change the other one.</span>
              )}
            </div>
          )}
          {!picking && !passes && fixed && changed && changed.target && changed.target.name !== changed.name && <span class="k-muted">{targetText(changed)}</span>}
          {!picking && <Chips value={filter} options={chips} onChange={setFilter} />}
        </Top>

        {picking ? (
          <>
            <SectionHeader inset title={`${texts.length} text, ${backs.length} background`}>
              <Button size="s" disabled={Object.keys(roles).length === 0} title="Back to the guess from scopes and names" onClick={() => setRoles({})}>
                Reset
              </Button>
            </SectionHeader>
            {colours.map((c) => {
              const role = roleOf(c);
              const chip = (side: Change, text: string) => (
                <button type="button" class={`k-chip${hasRole(role, side) ? ' is-selected' : ''}`} aria-pressed={hasRole(role, side)} onClick={() => setRoles({ ...roles, [c.id]: ROLE_NEXT[role][side] })}>
                  {text}
                </button>
              );
              return (
                <Row
                  key={c.id}
                  lead={<Swatch color={c.hex} size={20} />}
                  title={c.name}
                  sub={c.alpha < 1 ? `${c.hex} ${Math.round(c.alpha * 100)}%` : c.hex}
                  trail={
                    <span class="audit-side">
                      {chip('text', 'Text')}
                      {chip('back', 'Background')}
                    </span>
                  }
                />
              );
            })}
          </>
        ) : (
          <>
            <div class="audit-end">
              <div class="audit-pairline">
                <span class="audit-swapside">
                  <Segmented
                    value={method}
                    options={[
                      { value: 'wcag', label: 'WCAG' },
                      { value: 'apca', label: 'APCA' },
                    ]}
                    onChange={(m) => {
                      setMethod(m);
                      setFilter('all');
                    }}
                  />
                </span>
                <span class="k-grow" />
                {pages > 1 && (
                  <>
                    <IconButton size="s" icon="chevron-left" label="Earlier backgrounds" disabled={at === 0} onClick={() => setPage(at - 1)} />
                    <span class="k-muted">
                      {from + 1} to {Math.min(backs.length, from + PAGE)} of {backs.length}
                    </span>
                    <IconButton size="s" icon="chevron-right" label="More backgrounds" disabled={at === pages - 1} onClick={() => setPage(at + 1)} />
                  </>
                )}
              </div>
            </div>
            {texts.length === 0 || backs.length === 0 ? (
              <Empty icon="palette" title={texts.length === 0 ? 'No text colours' : 'No backgrounds'} hint="Nothing here is named or scoped that way. Choose them yourself.">
                <Button size="s" onClick={() => setPicking(true)}>
                  Choose colours
                </Button>
              </Empty>
            ) : (
              <div class="audit-grid" style={{ gridTemplateColumns: `76px repeat(${cols.length}, minmax(0, 1fr))` }}>
                <span class="audit-grid-head" />
                {cols.map((b) => (
                  <span key={b.id} class="audit-grid-head" title={`${b.name} ${b.hex}`}>
                    <Swatch color={b.hex} />
                    <span>{tail(b.name)}</span>
                  </span>
                ))}
                {rows.slice(0, limit).map((row) => [
                  <span key={row[0].text.id} class="audit-grid-name" title={`${row[0].text.name} ${row[0].text.hex}`}>
                    <span>{tail(row[0].text.name)}</span>
                  </span>,
                  ...row.slice(from, from + PAGE).map((p) => {
                    const { fg, bg } = seen(p.text, p.back, base);
                    const same = p.text.id === p.back.id;
                    const on = pair !== null && pair.text.id === p.text.id && pair.back.id === p.back.id;
                    return (
                      <button
                        key={`${p.text.id} ${p.back.id}`}
                        type="button"
                        disabled={same}
                        class={`audit-cell${same ? '' : ` is-${p.level}`}${on ? ' is-open' : ''}${matches(p) ? '' : ' is-off'}`}
                        title={`${p.text.name} on ${p.back.name}. ${LEVEL_HINT[method][p.level]}`}
                        onClick={() => setOpen({ text: p.text.id, back: p.back.id })}
                      >
                        <span style={{ color: rgbToHex(fg), background: rgbToHex(bg) }}>{same ? '\u00A0' : scoreText(p.score, method)}</span>
                        <span>{same ? 'Same' : LEVEL_TEXT[method][p.level]}</span>
                      </button>
                    );
                  }),
                ])}
              </div>
            )}
            {rows.length === 0 && texts.length > 0 && backs.length > 0 && <div class="audit-hint">None on these backgrounds. {pages > 1 ? 'Look at the next ones.' : ''}</div>}
            {rows.length > limit && (
              <div class="audit-more">
                <span class="k-muted k-grow">
                  {limit} of {rows.length} text colours shown
                </span>
                <Button size="s" onClick={() => setLimit(limit + ROWS)}>
                  Show more
                </Button>
              </div>
            )}
            {(data.more > 0 || colours.some((c) => c.alpha < 1)) && (
              <div class="audit-end">
                <Notice>
                  {data.more > 0 ? `${thousands(data.more)} more colours left out. ` : ''}
                  {colours.some((c) => c.alpha < 1) ? `See-through colours are measured over ${base.r === 0 ? 'black' : 'white'}.` : ''}
                </Notice>
              </div>
            )}
          </>
        )}
      </Body>
      {picking ? (
        <Footer meta={title}>
          <Button variant="primary" onClick={() => setPicking(false)}>
            Done
          </Button>
        </Footer>
      ) : (
        <Footer meta={`${texts.length} × ${backs.length} colours`}>
          <IconButton icon="refresh" label="Read the colours again" disabled={busy} onClick={() => read(source, data.collection, data.mode, true)} />
          <IconButton icon="csv" label="Save every pair as CSV" disabled={total === 0} onClick={() => saveFile(`${safeName(title)}.csv`, gridToCsv(texts, backs, base), 'text/csv')} />
          <IconButton icon="copy" label="Copy the grid as Markdown" disabled={total === 0} onClick={() => (copyText(gridToMarkdown(title, grid, method)) ? toast('Copied the grid as Markdown') : toast('Could not copy', true))} />
          <Button variant="primary" disabled={busy || total === 0} onClick={place}>
            Place report
          </Button>
        </Footer>
      )}
    </>
  );
}

/** Where a new colour ends up, and what else changes with it. */
function targetText(c: SourceColour): string {
  const t = c.target;
  if (!t) return c.locked || '';
  const others = t.shared > 0 ? ` ${pluralize(t.shared, 'other variable')} ${t.shared === 1 ? 'uses' : 'use'} it too.` : '';
  return t.name === c.name ? `Changes ${t.name}.${others}` : `${tail(c.name)} takes its colour from ${t.name}, so that is what changes.${others}`;
}

/** The two colours doing their job: a headline and small running text, with the score beside them. */
function PairView(props: { pair: Pair; method: Method; base: { r: number; g: number; b: number } }) {
  const { pair, method } = props;
  const { fg, bg } = seen(pair.text, pair.back, props.base);
  return (
    <>
      <div class="audit-sample-stage" style={{ color: rgbToHex(fg), background: rgbToHex(bg) }}>
        <span>
          <b>Your order is on its way</b>
          <i>Parcel 4821 leaves the warehouse today at 16:00.</i>
        </span>
      </div>
      <div class="audit-pairline">
        <span class="k-figure">{scoreText(pair.score, method)}</span>
        <span class="k-grow k-clip" title={`${pair.text.name} ${pair.text.hex} on ${pair.back.name} ${pair.back.hex}`}>
          {pair.text.name} on {pair.back.name}
        </span>
        <Badge kind={BADGE[pair.level]}>{LEVEL_TEXT[method][pair.level]}</Badge>
      </div>
    </>
  );
}
