// A library to scroll through: named shelves of items, each loaded when it comes into view.
// Used by Montro's icons and logos and by the emoji sets. Search results are shelves too.
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, Cell, Cells, Empty, Footer, Notice, Progress, SearchField, SectionHeader, type IconName } from '@ofp/kit';
import { countOf } from './glyph';
import { useInserter, type Hit, type InserterOptions } from './useInserter';

export interface Shelf {
  id: string;
  title: string;
  hits: ReadonlyArray<Hit>;
  /** A way to see more of this shelf, at the end of its heading. */
  more?: { label: string; onClick: () => void };
}

/** Scrolls the list to a shelf. Shelves keep their full height from the start, so this lands in the right place. */
export function goToShelf(id: string): void {
  for (const el of Array.from(document.querySelectorAll('[data-shelf]'))) if (el.getAttribute('data-shelf') === id) el.scrollIntoView();
}

export interface ShelfBrowserProps extends InserterOptions {
  query: string;
  onQuery: (query: string) => void;
  placeholder: string;
  /** The control beside the search field. */
  beside: ComponentChildren;
  wideBeside?: boolean;
  /** A second line of controls that decide what the shelves show. */
  controls?: ComponentChildren;
  shelves: ReadonlyArray<Shelf>;
  /** Changes when every item is drawn differently or can be asked for again, so what is in view is loaded once more. */
  look: string;
  /** The SVG of an item, 1em tall, or undefined while it is not there yet. */
  draw: (hit: Hit) => string | undefined;
  /** Asks for the drawings of a shelf that has come into view. */
  want: (hits: ReadonlyArray<Hit>) => void;
  /** Counts up whenever more drawings have arrived. */
  arrived: number;
  busy: boolean;
  problem: string;
  onRetry: () => void;
  emptyIcon: IconName;
  empty: { title: string; hint: string };
  columns: number;
  /** Added to every drawing. */
  cellClass?: string;
  /** Stroke width shown in the grid, in the item's own units. */
  stroke?: number;
  /** Where the items come from, on the left of the footer when nothing is picked. */
  source: string;
  after?: ComponentChildren;
  note?: string;
  /** The "insert as" rows and what is said on their heading. */
  dockMeta: string;
  children?: ComponentChildren;
}

/** The panel is 360 px wide with 12 px on each side. Known in advance, so shelves can keep their place before they are drawn. */
const WIDTH = 336;
const GAP = 8;

/** Rows drawn and loaded together. A long shelf comes in pieces, so opening it does not ask for hundreds of drawings. */
const BLOCK_ROWS = 8;

interface GridProps {
  columns: number;
  look: string;
  arrived: number;
  picked: ReadonlyArray<Hit>;
  draw: ShelfBrowserProps['draw'];
  want: ShelfBrowserProps['want'];
  toggle: (hit: Hit) => void;
  cellClass: string;
}

function Block(props: GridProps & { hits: ReadonlyArray<Hit> }) {
  const { hits, columns } = props;
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    const watch = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && setNear(true), { root: el.closest('.k-body'), rootMargin: '400px 0px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, [near]);
  useEffect(() => {
    if (near) props.want(hits);
  }, [near, hits, props.look]);

  const height = Math.ceil(hits.length / columns) * ((WIDTH - GAP * (columns - 1)) / columns + GAP) - GAP;
  const mine = new Set(props.picked.map((h) => h.id));
  const pickedHere = hits.reduce((key, h) => (mine.has(h.id) ? `${key}|${h.id}` : key), '');
  // A few thousand cells can be on the page, so a block is only built again when something in it changed.
  const cells = useMemo(
    () => (
      <Cells columns={columns}>
        {hits.map((hit) => {
          const svg = props.draw(hit);
          return (
            <Cell key={hit.id} selected={mine.has(hit.id)} title={hit.title} onClick={() => props.toggle(hit)}>
              {svg && <span class={props.cellClass} dangerouslySetInnerHTML={{ __html: svg }} />}
            </Cell>
          );
        })}
      </Cells>
    ),
    [hits, columns, props.look, props.arrived, pickedHere, props.toggle, props.cellClass, near],
  );
  return <div ref={box}>{near ? cells : <div style={{ height: `${height}px` }} />}</div>;
}

function ShelfView(props: GridProps & { shelf: Shelf }) {
  const { shelf, columns } = props;
  const blocks = useMemo(() => {
    const size = columns * BLOCK_ROWS;
    const out: Array<ReadonlyArray<Hit>> = [];
    for (let i = 0; i < shelf.hits.length; i += size) out.push(shelf.hits.slice(i, i + size));
    return out;
  }, [shelf.hits, columns]);
  return (
    <div class="assets-shelf" data-shelf={shelf.id}>
      <SectionHeader title={shelf.title} meta={shelf.hits.length}>
        {shelf.more && (
          <button type="button" class="k-link" onClick={shelf.more.onClick}>
            {shelf.more.label}
          </button>
        )}
      </SectionHeader>
      {blocks.map((hits) => (
        <Block key={hits[0].id} {...props} hits={hits} />
      ))}
    </div>
  );
}

export function ShelfBrowser(props: ShelfBrowserProps) {
  const { picked, toggle, clear, run, insertAll } = useInserter(props);
  // The cells keep one click handler for their whole life; it always reaches the picks of the moment.
  const latest = useRef(toggle);
  latest.current = toggle;
  const [pick] = useState(() => (hit: Hit) => latest.current(hit));

  return (
    <>
      <div class="assets-bar">
        <div class={props.wideBeside ? 'assets-searchline is-wide' : 'assets-searchline'}>
          <SearchField value={props.query} placeholder={props.placeholder} onInput={props.onQuery} />
          {props.beside}
        </div>
        {props.controls && <div class="assets-controls">{props.controls}</div>}
        <div class="assets-busy">{run ? <Progress value={run.done / run.total} /> : props.busy ? <Progress /> : null}</div>
      </div>

      <Body flush>
        <div class="assets-results is-shelves" style={props.stroke === undefined ? undefined : { '--assets-stroke': String(props.stroke) }}>
          {props.problem !== '' && (
            <Notice kind="warn">
              <span class="assets-retry">
                <span class="k-grow">{props.problem}</span>
                <Button size="s" onClick={props.onRetry}>
                  Try again
                </Button>
              </span>
            </Notice>
          )}
          {props.shelves.map((shelf) => (
            <ShelfView
              key={shelf.id}
              shelf={shelf}
              columns={props.columns}
              look={props.look}
              arrived={props.arrived}
              picked={picked}
              draw={props.draw}
              want={props.want}
              toggle={pick}
              cellClass={`assets-glyph ${props.stroke === undefined ? '' : 'has-stroke '}${props.cellClass || ''}`}
            />
          ))}
          {props.shelves.length === 0 && !props.busy && props.problem === '' && <Empty icon={props.emptyIcon} title={props.empty.title} hint={props.empty.hint} />}
          {props.after}
          {props.note && <span class="k-muted">{props.note}</span>}
        </div>
      </Body>

      {props.children && (
        <div class="assets-dock">
          <SectionHeader title="Insert as" meta={props.dockMeta} />
          {props.children}
        </div>
      )}
      <Footer meta={picked.length > 0 ? `${picked.length} selected` : props.source}>
        {picked.length > 0 && (
          <Button variant="quiet" disabled={!!run} onClick={clear}>
            Clear
          </Button>
        )}
        <Button variant="primary" disabled={picked.length === 0 || !!run} onClick={insertAll}>
          {picked.length > 0 ? `Insert ${countOf(picked.length, props.noun, props.plural)}` : `Insert ${props.plural}`}
        </Button>
      </Footer>
    </>
  );
}
