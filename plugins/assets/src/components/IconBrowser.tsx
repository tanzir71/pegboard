// The search, pick and insert panel shared by Icons and by Flags and logos.
// The grid is the panel: search on top, results as cells, "insert as" settings docked above the footer.
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Cell, Cells, Empty, Footer, IconTile, Notice, Progress, Row, SearchField, SectionHeader, useStored, useToast, type IconName } from '@ofp/kit';
import { creditNote, describeSets, findSet, groupThousands, licenceChanged, parseIconId, type CollectionInfo, type IconSet } from '../lib/iconify';
import { loadCollections, loadIconSvg } from '../net/iconify';
import type { InsertParams, InsertResult } from '../sandbox/place';
import { bodySvg, countOf, takesStroke, withStroke } from './glyph';
import { errorText } from './hooks';
import { sizedSvg } from './iconData';
import { useIconSearch, type Hit, type SearchOptions } from './useIconSearch';

export interface BrowserProps {
  /** Every set this panel may show. Nothing outside it is ever requested. */
  sets: ReadonlyArray<IconSet>;
  /** The sets searched now: all of `sets` or some of them. */
  prefixes: ReadonlyArray<string>;
  /** What the search field shows. */
  query: string;
  onQuery: (query: string) => void;
  /** What is searched when it differs from the field, for example a category's word while the field is empty. */
  searchFor?: string;
  /** Where the picked items are kept, so a pick survives closing the panel until it is inserted or cleared. */
  pickKey: string;
  /** False until stored settings have loaded, so the first search is the right one. */
  ready: boolean;
  placeholder: string;
  /** What to say under "Search for …" when there is no query and nothing to show. */
  idleHint: string;
  /** The control on the search line: a set picker, or a switch between kinds. */
  beside: ComponentChildren;
  wideBeside?: boolean;
  /** Filter chips under the search line. */
  chips?: ComponentChildren;
  search?: SearchOptions;
  /** Completes a stored pick: adds a bundled icon's drawing, or moves a flag to the shape shown now. */
  resolve?: (hit: Hit) => Hit;
  /** Shown under the grid, for example a button that widens the search. */
  after?: ComponentChildren;
  columns: number;
  /** Draws one cell. `svg` is undefined while the preview loads. */
  cell: (hit: Hit, svg: string | undefined) => ComponentChildren;
  /** Height in px of what is inserted. */
  size: number;
  /** Hex for icons drawn in one colour. Sets with their own colours ignore it. */
  color: string;
  /** Stroke width for the sets that take one, or null to leave icons as drawn. */
  stroke: number | null;
  noun: string;
  plural: string;
  emptyIcon: IconName;
  /** The sandbox call that places one SVG on the canvas. */
  insert: (p: InsertParams) => Promise<InsertResult>;
  /** A line under the licences, for example the trademark reminder. */
  note?: string;
  /** The "insert as" rows. */
  children?: ComponentChildren;
}

function unique<T>(items: T[]): T[] {
  return items.filter((item, i) => items.indexOf(item) === i);
}

export function IconBrowser(props: BrowserProps) {
  const toast = useToast();
  const search = useIconSearch(props.searchFor ?? props.query, props.prefixes, props.ready, props.search);
  const [stored, setStored] = useStored<Hit[]>(props.pickKey, []);
  const setPicked = (hits: Hit[]) => setStored(hits.map((h) => ({ id: h.id, title: h.title })));
  const resolve = props.resolve;
  const picked = useMemo(() => (resolve ? stored.map(resolve) : stored), [stored, props.search?.localKey]);
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const scope = props.sets.filter((s) => props.prefixes.indexOf(s.prefix) !== -1);

  // Live set details: the licence the service reports today, checked against the one this plugin lists.
  const [live, setLive] = useState<Record<string, CollectionInfo>>({});
  useEffect(() => {
    const ctrl = new AbortController();
    loadCollections(props.sets.map((s) => s.prefix), ctrl.signal).then(setLive, () => undefined);
    return () => ctrl.abort();
  }, [props.sets]);

  const isPicked = (id: string) => picked.some((h) => h.id === id);
  const toggle = (hit: Hit) => {
    if (run) return;
    setPicked(isPicked(hit.id) ? picked.filter((h) => h.id !== hit.id) : picked.concat(hit));
  };

  const insertAll = async () => {
    if (run || picked.length === 0) return;
    const todo = picked.slice();
    setRun({ done: 0, total: todo.length });
    const left: Hit[] = [];
    let added = 0;
    let reason = '';
    for (let i = 0; i < todo.length; i++) {
      const hit = todo[i];
      const ref = parseIconId(hit.id);
      const set = ref ? findSet(props.sets, ref.prefix) : null;
      try {
        if (!ref || !set) throw new Error('That item is not in an allowed set.');
        // Sets with their own colours (flags, full-colour logos) are taken as they are.
        const color = set.palette ? undefined : props.color;
        // What the grid already holds needs no second request.
        const drawn = hit.body === undefined ? search.preview(hit) : undefined;
        let svg =
          hit.body !== undefined
            ? bodySvg(hit.body, hit.grid || 24, { height: props.size, color })
            : drawn
              ? sizedSvg(drawn, { height: props.size, color })
              : await loadIconSvg(hit.id, { height: props.size, color });
        if (props.stroke !== null && takesStroke(ref.prefix)) svg = withStroke(svg, props.stroke);
        await props.insert({ svg, name: ref.name, size: props.size });
        added++;
      } catch (err) {
        left.push(hit);
        reason = reason || errorText(err);
      }
      setRun({ done: i + 1, total: todo.length });
    }
    setRun(null);
    setPicked(left);
    if (added > 0) toast(`Added ${countOf(added, props.noun, props.plural)}`);
    if (left.length > 0) toast(`${countOf(left.length, props.noun, props.plural)} not added. ${reason}`, true);
  };

  // The sets to show a licence for: those of the picked items, else the one set the grid is showing.
  const setsOf = (hits: ReadonlyArray<Hit>) =>
    unique(hits.map((h) => parseIconId(h.id)?.prefix || ''))
      .map((prefix) => findSet(props.sets, prefix))
      .filter((s): s is IconSet => s !== null);
  const gridSets = setsOf(search.hits);
  const shown = picked.length > 0 ? setsOf(picked) : gridSets.length === 1 ? gridSets : scope.length === 1 ? scope : [];
  const from = shown.length === 1 ? shown[0].name : shown.length > 1 ? `${shown.length} sets` : '';
  const licences = unique((shown.length > 0 ? shown : scope).map((s) => (licenceChanged(s, live[s.prefix]) && live[s.prefix].licence) || s.licence));
  const meta =
    picked.length > 0
      ? `${picked.length} selected${from ? ` · ${from}` : ''}`
      : search.hits.length > 0
        ? `${countOf(search.hits.length, props.noun, props.plural)}${search.more ? ' and more' : ''}${from ? ` · ${from}` : ''}`
        : describeSets(scope);

  return (
    <>
      <div class="assets-bar">
        <div class={props.wideBeside ? 'assets-searchline is-wide' : 'assets-searchline'}>
          <SearchField value={props.query} placeholder={props.placeholder} onInput={props.onQuery} />
          {props.beside}
        </div>
        {props.chips}
        <div class="assets-busy">{run ? <Progress value={run.done / run.total} /> : search.status === 'loading' ? <Progress /> : null}</div>
      </div>

      <Body flush>
        <div class="assets-results">
          {(search.status === 'error' || search.failedPreviews > 0) && (
            <Notice kind="warn">
              <span class="assets-retry">
                <span class="k-grow">
                  {search.status === 'error'
                    ? search.error
                    : `${countOf(search.failedPreviews, 'preview', 'previews')} did not load. Check your connection, or wait a minute if you have searched a lot.`}
                </span>
                <Button size="s" onClick={search.retry}>
                  Try again
                </Button>
              </span>
            </Notice>
          )}

          {search.hits.length > 0 && (
            <Cells columns={props.columns}>
              {search.hits.map((hit) => (
                <Cell key={hit.id} selected={isPicked(hit.id)} title={hit.title} onClick={() => toggle(hit)}>
                  {props.cell(hit, search.preview(hit))}
                </Cell>
              ))}
            </Cells>
          )}
          {search.hits.length === 0 && search.status === 'ok' && (
            <Empty icon={props.emptyIcon} title={`No ${props.plural} match "${search.query}"`} hint={scope.length < props.sets.length ? 'Try another word, or search every set.' : 'Try another word.'} />
          )}
          {search.hits.length === 0 && search.status === 'idle' && <Empty icon={props.emptyIcon} title={`Search for ${props.plural}`} hint={props.idleHint} />}
          {search.more && (
            <Button block onClick={search.showMore}>
              Show more
            </Button>
          )}
          {search.status !== 'error' && props.after}

          <div>
            {shown.length === 0 && <Row compact lead={<IconTile icon="badge-check" tone="success" size="s" />} title={`${scope.length} open sets`} sub={unique(scope.map((s) => s.licence)).join(', ')} trail={<Badge kind="pass">No credit needed</Badge>} />}
            {shown.map((set) => {
              const info = live[set.prefix];
              const note = creditNote(set, info);
              return (
                <Row
                  key={set.prefix}
                  compact
                  lead={<IconTile icon="badge-check" tone={note === 'No credit needed' ? 'success' : 'warning'} size="s" />}
                  title={set.name}
                  sub={`${info ? info.licence || set.licence : set.licence}${info ? ` · ${groupThousands(info.total)} in the set` : ''}`}
                  trail={<Badge kind={note === 'No credit needed' ? 'pass' : 'warn'}>{note}</Badge>}
                />
              );
            })}
          </div>
          {shown
            .filter((set) => licenceChanged(set, live[set.prefix]))
            .map((set) => (
              <Notice key={set.prefix} kind="warn">
                The service now lists {set.name} under {live[set.prefix]?.licence || live[set.prefix]?.spdx}, not {set.licence}. Read the licence before you use it.
              </Notice>
            ))}
          {props.note && <span class="k-muted">{props.note}</span>}
        </div>
      </Body>

      {props.children && (
        <div class="assets-dock">
          <SectionHeader title="Insert as" meta={licences.length > 2 ? `${licences.length} open licences` : `${licences.join(' and ')} licence`} />
          {props.children}
        </div>
      )}
      <Footer meta={meta}>
        {picked.length > 0 && (
          <Button variant="quiet" disabled={!!run} onClick={() => setPicked([])}>
            Clear
          </Button>
        )}
        <Button variant="primary" disabled={picked.length === 0 || !!run} onClick={insertAll}>
          {picked.length > 0 ? `Insert ${picked.length}` : `Insert ${props.plural}`}
        </Button>
      </Footer>
    </>
  );
}
