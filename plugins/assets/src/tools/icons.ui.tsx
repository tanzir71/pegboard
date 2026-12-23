// Icons, UI side: search the allowed open icon sets, pick several, and insert them as vector layers.
import { Button, Chips, ColorField, Segmented, Select, Slider, useStored, type ChipOption, type Option } from '@ofp/kit';
import { client } from '../client';
import { CATEGORIES, categoryNames, categoryOf, matchNames, type CategoryId } from '../components/categories';
import { IconBrowser } from '../components/IconBrowser';
import { DEFAULT_STROKE, MAX_STROKE, MIN_STROKE, clampStroke, takesStroke, withStroke } from '../components/glyph';
import { STARTER_GRID, STARTER_ICONS, STARTER_PREFIX } from '../components/starter';
import type { Hit, SearchOptions } from '../components/useIconSearch';
import { hexOr } from '../lib/hex';
import { DEFAULT_ICON_COLOR, ICON_SETS, findSet, iconTitle } from '../lib/iconify';

interface Prefs {
  query: string;
  set: string;
  category: CategoryId;
  size: string;
  color: string;
  stroke: number;
}

const ALL = 'all';
const DEFAULTS: Prefs = { query: '', set: ALL, category: 'all', size: '24', color: DEFAULT_ICON_COLOR, stroke: DEFAULT_STROKE };
const SETS: ReadonlyArray<Option> = [{ value: ALL, label: 'All sets' }].concat(ICON_SETS.map((s) => ({ value: s.prefix, label: s.name })));
const SIZES: ReadonlyArray<Option> = ['16', '20', '24', '32', '48'].map((v) => ({ value: v, label: v }));

const STARTER = new Map<string, Hit>(STARTER_ICONS.map(([name, body]) => [`${STARTER_PREFIX}:${name}`, { id: `${STARTER_PREFIX}:${name}`, title: iconTitle(name), body, grid: STARTER_GRID }]));
const starterHits = (names: ReadonlyArray<string>): Hit[] => names.map((name) => STARTER.get(`${STARTER_PREFIX}:${name}`)).filter((h): h is Hit => h !== undefined);

const GROUPS: ReadonlyArray<ChipOption<CategoryId>> = CATEGORIES.map((c) => ({ value: c.id, label: c.label }));
const BUNDLED_GROUPS: ReadonlyArray<ChipOption<CategoryId>> = [{ value: 'all' as CategoryId, label: 'All', count: STARTER.size }].concat(
  CATEGORIES.map((c) => ({ value: c.id, label: c.label, count: categoryNames(c.id).length })),
);

function glyph(svg: string | undefined) {
  return svg ? <span class="assets-glyph" dangerouslySetInnerHTML={{ __html: svg }} /> : null;
}

export function Icons() {
  const [stored, setPrefs, ready] = useStored<Prefs>('icons.options', DEFAULTS);
  const prefs = { ...DEFAULTS, ...stored };
  const patch = (next: Partial<Prefs>) => setPrefs({ ...prefs, ...next });
  const one = findSet(ICON_SETS, prefs.set);
  const prefixes = one ? [one.prefix] : ICON_SETS.map((s) => s.prefix);
  const strokes = prefixes.some(takesStroke);
  const stroke = clampStroke(prefs.stroke);

  // With nothing typed, the panel shows the icons bundled with the plugin, by category. They need no request to draw or insert.
  // A set with no bundled icons is searched for the category's word instead, so its grid is filled too.
  const typed = prefs.query.trim() !== '';
  const bundled = prefixes.indexOf(STARTER_PREFIX) !== -1;
  const category: CategoryId = bundled || prefs.category !== 'all' ? prefs.category : 'arrows';
  const word = categoryOf(category)?.word ?? '';
  const search: SearchOptions = {
    local: (query) => (bundled ? starterHits(query === '' ? categoryNames(category) : matchNames(query)) : []),
    localKey: category,
  };
  const where = one ? one.name : `all ${ICON_SETS.length} sets`;

  return (
    <IconBrowser
      sets={ICON_SETS}
      prefixes={prefixes}
      query={prefs.query}
      onQuery={(query) => patch({ query })}
      searchFor={typed || bundled ? prefs.query : word}
      pickKey="icons.picked"
      ready={ready}
      placeholder={one ? `Search ${one.name}` : `Search ${ICON_SETS.length} icon sets`}
      idleHint="Type a word, or pick one of the groups above."
      beside={<Select hint="Icon set" value={one ? one.prefix : ALL} options={SETS} onChange={(set) => patch({ set })} />}
      chips={<Chips value={typed ? ('' as CategoryId) : category} options={bundled ? BUNDLED_GROUPS : GROUPS} onChange={(next) => patch({ category: next, query: '' })} />}
      search={search}
      resolve={(hit) => STARTER.get(hit.id) || hit}
      after={
        !typed && bundled && word !== '' ? (
          <Button block icon="search" onClick={() => patch({ query: word })}>
            Search {where} for “{word}”
          </Button>
        ) : null
      }
      columns={6}
      // The stroke shows in the grid as the slider moves, for the sets that are drawn with strokes.
      cell={(hit, svg) => glyph(svg && takesStroke(hit.id.split(':')[0]) ? withStroke(svg, stroke) : svg)}
      size={Number(prefs.size) || 24}
      color={hexOr(prefs.color, DEFAULT_ICON_COLOR)}
      stroke={strokes ? stroke : null}
      noun="icon"
      plural="icons"
      emptyIcon="shapes"
      insert={(p) => client.call('icons.insert', p)}
      note="Search results come from api.iconify.design. Only your search words are sent."
    >
      <Segmented label="Size" value={prefs.size} options={SIZES} onChange={(size) => patch({ size })} />
      <ColorField label="Colour" value={prefs.color} onInput={(color) => patch({ color })} />
      {strokes && <Slider label="Stroke" value={stroke} min={MIN_STROKE} max={MAX_STROKE} step={0.25} suffix=" px" onInput={(next) => patch({ stroke: next })} />}
    </IconBrowser>
  );
}
