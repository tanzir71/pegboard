// The Montro library in the Icons panel: every category on its own shelf, five styles and three kinds of corner,
// and a search that runs in the plugin.
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, ColorField, Segmented, Select, Slider, useStored, type Option } from '@ofp/kit';
import { client } from '../client';
import { hexOr } from '../lib/hex';
import { DEFAULT_ICON_COLOR, groupThousands, iconTitle } from '../lib/iconify';
import { MONTRO_CORNERS, MONTRO_STROKE, MONTRO_STYLES, montroSvg, styleHasStroke, type MontroCorners, type MontroIndex, type MontroLook, type MontroPart, type MontroStyle } from '../lib/montro';
import { prepareSearch, searchMontro, type Matches } from '../lib/montroSearch';
import { loadMontroDrawings, loadMontroIndex, loadMontroSearch, montroDrawing } from '../net/montro';
import { GlyphChoice } from './GlyphChoice';
import { errorText, useDebounced } from './hooks';
import { CORNER_SAMPLES, POPULAR, STYLE_SAMPLES } from './montroStarter';
import { ShelfBrowser, type Shelf } from './ShelfBrowser';
import type { Hit } from './useInserter';

interface Prefs extends MontroLook {
  category: string;
  size: string;
  color: string;
  stroke: number;
}

const ALL = 'all';
const DEFAULTS: Prefs = { style: 'line', corners: 'rounded', category: ALL, size: '24', color: DEFAULT_ICON_COLOR, stroke: MONTRO_STROKE };
const SIZES: ReadonlyArray<Option> = ['16', '20', '24', '32', '48'].map((v) => ({ value: v, label: v }));
const MIN_STROKE = 0.75;
const MAX_STROKE = 3;

const PREFIX = 'montro:';
/** "bold_ar" reads as "Bold (ar)". */
const hitOf = (name: string): Hit => ({ id: PREFIX + name, title: iconTitle(name.replace(/_([a-z]+)$/, ' ($1)')) });
const nameOf = (hit: Hit): string => hit.id.slice(PREFIX.length);

const STARTER = new Map<string, ReadonlyArray<MontroPart>>(POPULAR);
const POPULAR_HITS = POPULAR.map(([name]) => hitOf(name));
/** What can be found with no connection. */
const STARTER_SEARCH = prepareSearch(POPULAR.map(([name]) => ({ name, tags: [], use: '', aliases: [], nearest: [], category: '', made: false })));

const LOOKS = MONTRO_STYLES.map((s) => ({ ...s, svg: montroSvg(STYLE_SAMPLES[s.value], { corners: 'rounded' }) }));
const CORNERS = MONTRO_CORNERS.map((c) => ({ ...c, svg: montroSvg(CORNER_SAMPLES[c.value], { corners: c.value }) }));

/** Shelves for a category: what was drawn one by one, then the same subjects with a badge or in a frame. */
function categoryShelves(index: MontroIndex, id: string): Shelf[] {
  const category = index.categories.find((c) => c.id === id);
  if (!category) return [];
  const shelves: Shelf[] = [];
  if (category.drawn.length > 0) shelves.push({ id, title: category.title, hits: category.drawn.map(hitOf) });
  if (category.made.length > 0) shelves.push({ id: `${id}.made`, title: shelves.length > 0 ? 'With badges and frames' : category.title, hits: category.made.map(hitOf) });
  return shelves;
}

export function MontroIcons(props: { query: string; onQuery: (query: string) => void; ready: boolean; beside: ComponentChildren; onSearchOthers: () => void; others: number }) {
  const [stored, setPrefs] = useStored<Prefs>('icons.montro', DEFAULTS);
  const prefs: Prefs = { ...DEFAULTS, ...stored };
  const patch = (next: Partial<Prefs>) => setPrefs({ ...prefs, ...next });
  const [index, setIndex] = useState<MontroIndex | null>(null);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [arrived, setArrived] = useState(0);
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState<Matches | null>(null);
  const query = useDebounced(props.query, 150).trim();

  useEffect(() => {
    let alive = true;
    loadMontroIndex().then(
      (next) => {
        if (!alive) return;
        setIndex(next);
        setProblem('');
      },
      (err: unknown) => alive && setProblem(errorText(err)),
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (query === '' || !props.ready) {
      setMatches(null);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    loadMontroSearch().then(
      (words) => {
        if (!alive) return;
        setMatches(searchMontro(words, query));
        setProblem('');
        setSearching(false);
      },
      (err: unknown) => {
        if (!alive) return;
        setMatches(searchMontro(STARTER_SEARCH, query));
        setProblem(errorText(err));
        setSearching(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [query, props.ready, attempt]);

  const category = index && index.categories.some((c) => c.id === prefs.category) ? prefs.category : ALL;
  const shelves = useMemo<Shelf[]>(() => {
    if (query !== '') {
      if (!matches) return [];
      const found: Shelf[] = [
        { id: 'best', title: 'Matches', hits: matches.best.map(hitOf) },
        { id: 'made', title: 'With badges and frames', hits: matches.made.map(hitOf) },
      ];
      return found.filter((s) => s.hits.length > 0);
    }
    if (index && category !== ALL) return categoryShelves(index, category);
    const popular: Shelf[] = [{ id: 'popular', title: 'Popular', hits: POPULAR_HITS }];
    if (!index) return popular;
    return popular.concat(
      index.categories.map((c): Shelf => {
        const hits = (c.drawn.length > 0 ? c.drawn : c.made).map(hitOf);
        const more = c.drawn.length > 0 && c.made.length > 0 ? { label: `${c.made.length} more`, onClick: () => patch({ category: c.id }) } : undefined;
        return { id: c.id, title: c.title, hits, more };
      }),
    );
  }, [index, query, matches, category, stored]);

  const plain = prefs.style === 'line' && prefs.corners === 'rounded';
  const parts = (name: string): ReadonlyArray<MontroPart> | undefined => (index && montroDrawing(index, prefs, name)) || (plain ? STARTER.get(name) : undefined);
  const want = (hits: ReadonlyArray<Hit>) => {
    if (!index) return;
    const names = hits.map(nameOf).filter((name) => !parts(name));
    loadMontroDrawings(index, prefs, names, () => setArrived((n) => n + 1)).catch((err: unknown) => setProblem(errorText(err)));
  };

  const strokes = styleHasStroke(prefs.style);
  const total = index ? index.total : 0;
  const options: ReadonlyArray<Option> = [{ value: ALL, label: 'All categories' }].concat(index ? index.categories.map((c) => ({ value: c.id, label: `${c.title} (${c.drawn.length + c.made.length})` })) : []);

  return (
    <ShelfBrowser
      query={props.query}
      onQuery={props.onQuery}
      placeholder={total > 0 ? `Search ${groupThousands(total)} icons` : 'Search icons'}
      beside={props.beside}
      controls={
        <>
          <Select hint="Category" value={query === '' ? category : ALL} options={options} onChange={(next) => (patch({ category: next }), props.onQuery(''))} />
          <GlyphChoice<MontroStyle> label="Style" value={prefs.style} options={LOOKS} onChange={(style) => patch({ style })} />
        </>
      }
      shelves={shelves}
      look={`${prefs.style}.${prefs.corners}.${index ? 1 : 0}.${attempt}`}
      draw={(hit) => {
        const drawing = parts(nameOf(hit));
        return drawing && montroSvg(drawing, { corners: prefs.corners });
      }}
      want={want}
      arrived={arrived}
      busy={searching || (!index && problem === '')}
      problem={problem}
      onRetry={() => (setProblem(''), setAttempt((n) => n + 1))}
      emptyIcon="shapes"
      empty={{ title: `No Montro icon matches “${query}”`, hint: 'Try another word, or search the other sets.' }}
      columns={6}
      stroke={strokes ? prefs.stroke : undefined}
      source={`Montro${total > 0 ? ` · ${groupThousands(total)} icons` : ''}`}
      after={
        query !== '' && !searching ? (
          <Button block icon="search" onClick={props.onSearchOthers}>
            Search {props.others} other sets for “{query}”
          </Button>
        ) : null
      }
      note="Drawings load from tanzir71.github.io. The search runs in the plugin, so your words are not sent."
      dockMeta="MIT licence, no credit needed"
      pickKey="icons.montro.picked"
      noun="icon"
      plural="icons"
      size={Number(prefs.size) || 24}
      insert={(p) => client.call('icons.insert', p)}
      build={async (hit) => {
        const name = nameOf(hit);
        if (!parts(name)) {
          const known = index || (await loadMontroIndex());
          await loadMontroDrawings(known, prefs, [name], () => undefined);
          const loaded = montroDrawing(known, prefs, name);
          if (!loaded) throw new Error(`Montro has no drawing for ${name} in this style.`);
          return { svg: montroSvg(loaded, { corners: prefs.corners, stroke: prefs.stroke, height: Number(prefs.size) || 24, color: hexOr(prefs.color, DEFAULT_ICON_COLOR) }), name };
        }
        return { svg: montroSvg(parts(name) || [], { corners: prefs.corners, stroke: prefs.stroke, height: Number(prefs.size) || 24, color: hexOr(prefs.color, DEFAULT_ICON_COLOR) }), name };
      }}
    >
      <div class="k-field assets-sizeline">
        <span class="k-label">Size, corners</span>
        <Segmented value={prefs.size} options={SIZES} onChange={(size) => patch({ size })} />
        <GlyphChoice<MontroCorners> label="Corners" value={prefs.corners} options={CORNERS} onChange={(corners) => patch({ corners })} />
      </div>
      <ColorField label="Colour" value={prefs.color} onInput={(color) => patch({ color })} />
      {strokes && <Slider label="Stroke" value={prefs.stroke} min={MIN_STROKE} max={MAX_STROKE} step={0.25} suffix=" px" onInput={(stroke) => patch({ stroke })} />}
    </ShelfBrowser>
  );
}
