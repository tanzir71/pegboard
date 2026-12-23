// Icons, UI side: opens on the Montro library, with ten more open icon sets a click away.
import { Chips, ColorField, Segmented, Select, Slider, useStored, type ChipOption, type Option } from '@ofp/kit';
import { client } from '../client';
import { IconBrowser } from '../components/IconBrowser';
import { DEFAULT_STROKE, MAX_STROKE, MIN_STROKE, clampStroke, takesStroke, withStroke } from '../components/glyph';
import { MontroIcons } from '../components/MontroIcons';
import { hexOr } from '../lib/hex';
import { DEFAULT_ICON_COLOR, ICON_SETS, findSet } from '../lib/iconify';

interface Prefs {
  query: string;
  set: string;
  /** The word searched while nothing is typed. */
  topic: string;
  size: string;
  color: string;
  stroke: number;
}

const MONTRO = 'montro';
const ALL = 'all';
const DEFAULTS: Prefs = { query: '', set: MONTRO, topic: 'arrow', size: '24', color: DEFAULT_ICON_COLOR, stroke: DEFAULT_STROKE };
const SETS: ReadonlyArray<Option> = [
  { value: MONTRO, label: 'Montro' },
  { value: ALL, label: `${ICON_SETS.length} other sets` },
].concat(ICON_SETS.map((s) => ({ value: s.prefix, label: s.name })));
const SIZES: ReadonlyArray<Option> = ['16', '20', '24', '32', '48'].map((v) => ({ value: v, label: v }));
/** The other sets are searched by their service, so an empty field shows one of these searches instead of nothing. */
const TOPICS: ReadonlyArray<ChipOption> = [
  { value: 'arrow', label: 'Arrows' },
  { value: 'user', label: 'People' },
  { value: 'image', label: 'Media' },
  { value: 'chart', label: 'Charts' },
  { value: 'weather', label: 'Weather' },
];

function glyph(svg: string | undefined) {
  return svg ? <span class="assets-glyph" dangerouslySetInnerHTML={{ __html: svg }} /> : null;
}

export function Icons() {
  const [stored, setPrefs, ready] = useStored<Prefs>('icons.library', DEFAULTS);
  const prefs = { ...DEFAULTS, ...stored };
  const patch = (next: Partial<Prefs>) => setPrefs({ ...prefs, ...next });
  const one = findSet(ICON_SETS, prefs.set);
  const set = one ? one.prefix : prefs.set === ALL ? ALL : MONTRO;
  const beside = <Select hint="Icon set" value={set} options={SETS} onChange={(next) => patch({ set: next })} />;

  if (set === MONTRO) {
    return <MontroIcons query={prefs.query} onQuery={(query) => patch({ query })} ready={ready} beside={beside} others={ICON_SETS.length} onSearchOthers={() => patch({ set: ALL })} />;
  }

  const prefixes = one ? [one.prefix] : ICON_SETS.map((s) => s.prefix);
  const strokes = prefixes.some(takesStroke);
  const stroke = clampStroke(prefs.stroke);
  const typed = prefs.query.trim() !== '';
  return (
    <IconBrowser
      sets={ICON_SETS}
      prefixes={prefixes}
      query={prefs.query}
      onQuery={(query) => patch({ query })}
      searchFor={typed ? prefs.query : prefs.topic}
      pickKey="icons.picked"
      ready={ready}
      placeholder={one ? `Search ${one.name}` : `Search ${ICON_SETS.length} icon sets`}
      idleHint="Type a word, or pick one of the groups above."
      beside={beside}
      chips={<Chips value={typed ? '' : prefs.topic} options={TOPICS} onChange={(topic) => patch({ topic, query: '' })} />}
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
