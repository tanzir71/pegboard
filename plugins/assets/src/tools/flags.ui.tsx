// Flags and logos, UI side: two flag sets, Montro's logos by group, and two larger brand sets to search.
// Flags are found by country name from a list kept in the plugin, because the sets name them by country code.
import type { ComponentChildren } from 'preact';
import { Chips, ColorField, Segmented, Select, useStored, type ChipOption, type Option } from '@ofp/kit';
import { client } from '../client';
import { IconBrowser } from '../components/IconBrowser';
import { MontroLogos } from '../components/MontroLogos';
import type { SearchOptions } from '../components/useIconSearch';
import { searchCountries } from '../lib/countries';
import { hexOr } from '../lib/hex';
import { BRAND_SETS, DEFAULT_ICON_COLOR, FLAG_SETS, findSet } from '../lib/iconify';

type Kind = 'flags' | 'logos';
type Shape = '4x3' | '1x1' | 'round';
type LogoStyle = 'montro' | 'simple-icons' | 'logos';

const KINDS: ReadonlyArray<Option<Kind>> = [
  { value: 'flags', label: 'Flags' },
  { value: 'logos', label: 'Logos' },
];
const SHAPES: ReadonlyArray<Option<Shape>> = [
  { value: '4x3', label: '4:3' },
  { value: '1x1', label: '1:1' },
  { value: 'round', label: 'Round' },
];
const LOGO_STYLES: ReadonlyArray<Option<LogoStyle>> = [
  { value: 'montro', label: 'Montro: 700 brands by group' },
  { value: 'simple-icons', label: 'Simple Icons: one colour' },
  { value: 'logos', label: 'SVG Logos: full colour' },
];
const SIZES: ReadonlyArray<Option> = ['16', '24', '32', '48', '64'].map((v) => ({ value: v, label: v }));
const BRANDS: ReadonlyArray<ChipOption> = ['Google', 'GitHub', 'Figma', 'Slack', 'Stripe'].map((label) => ({ value: label.toLowerCase(), label }));
const TRADEMARKS = 'Brand marks are trademarks of their owners. Check each brand’s guidelines before use.';

/** The icon id of a country's flag in one shape: "flag:fr-4x3", "flag:fr-1x1" or "circle-flags:fr". */
function flagId(code: string, shape: Shape): string {
  return shape === 'round' ? `circle-flags:${code}` : `flag:${code}-${shape}`;
}

/** The country or region code inside a flag id, whatever its shape. */
function flagCode(id: string): string {
  return id.replace(/^[a-z-]+:/, '').replace(/-(4x3|1x1)$/, '');
}

function hasShape(id: string, shape: Shape): boolean {
  return shape === 'round' ? id.indexOf('circle-flags:') === 0 : id.indexOf('flag:') === 0 && id.slice(-shape.length - 1) === `-${shape}`;
}

interface FlagPrefs {
  query: string;
  shape: Shape;
  size: string;
}

function FlagBrowser(props: { beside: ComponentChildren }) {
  const [prefs, setPrefs, ready] = useStored<FlagPrefs>('flags.flags', { query: '', shape: '4x3', size: '24' });
  const patch = (next: Partial<FlagPrefs>) => setPrefs({ ...prefs, ...next });
  const shape = prefs.shape;
  const search: SearchOptions = {
    local: (query, _prefixes, limit) =>
      searchCountries(query)
        .slice(0, limit)
        .map((c) => ({ id: flagId(c.code, shape), title: c.name })),
    localKey: shape,
    keep: (id) => hasShape(id, shape),
  };
  const look = shape === '4x3' ? 'assets-flag' : shape === '1x1' ? 'assets-flag is-square' : 'assets-flag is-round';

  return (
    <IconBrowser
      sets={FLAG_SETS}
      prefixes={[shape === 'round' ? 'circle-flags' : 'flag']}
      query={prefs.query}
      onQuery={(query) => patch({ query })}
      pickKey="flags.flags.picked"
      ready={ready}
      placeholder="Search countries"
      idleHint="Type a country name or its two-letter code."
      beside={props.beside}
      wideBeside
      search={search}
      // Picked flags follow the shape: France stays picked when 4:3 becomes Round.
      resolve={(hit) => ({ id: flagId(flagCode(hit.id), shape), title: hit.title })}
      columns={5}
      // Until a flag has loaded, its cell shows the country code, so the grid is never blank.
      cell={(hit, svg) => (svg ? <span class={look} dangerouslySetInnerHTML={{ __html: svg }} /> : <span class="assets-code">{flagCode(hit.id).toUpperCase()}</span>)}
      size={Number(prefs.size) || 24}
      color={DEFAULT_ICON_COLOR}
      stroke={null}
      noun="flag"
      plural="flags"
      emptyIcon="flag"
      insert={(p) => client.call('flags.insert', p)}
      note={`Flags load from api.iconify.design. ${TRADEMARKS}`}
    >
      <Segmented label="Shape" value={shape} options={SHAPES} onChange={(next) => patch({ shape: next })} />
      <Segmented label="Height" value={prefs.size} options={SIZES} onChange={(size) => patch({ size })} />
    </IconBrowser>
  );
}

interface LogoPrefs {
  query: string;
  style: LogoStyle;
  size: string;
  color: string;
}

function LogoBrowser(props: { beside: ComponentChildren }) {
  const [stored, setPrefs, ready] = useStored<LogoPrefs>('flags.logos', { query: '', style: 'montro', size: '24', color: DEFAULT_ICON_COLOR });
  const patch = (next: Partial<LogoPrefs>) => setPrefs({ ...stored, ...next });
  const set = findSet(BRAND_SETS, stored.style);
  const prefs = { ...stored, style: set ? stored.style : 'montro' };
  const source = <Select label="Set" value={prefs.style} options={LOGO_STYLES} onChange={(style) => patch({ style })} />;
  const size = <Segmented label="Height" value={prefs.size} options={SIZES} onChange={(next) => patch({ size: next })} />;

  if (!set) {
    return (
      <MontroLogos query={prefs.query} onQuery={(query) => patch({ query })} ready={ready} size={Number(prefs.size) || 24} beside={props.beside} note={TRADEMARKS} onSearchOthers={() => patch({ style: 'simple-icons' })}>
        {source}
        {size}
      </MontroLogos>
    );
  }
  const typed = prefs.query.trim() !== '';
  return (
    <IconBrowser
      sets={BRAND_SETS}
      prefixes={[set.prefix]}
      query={prefs.query}
      onQuery={(query) => patch({ query })}
      searchFor={typed ? prefs.query : BRANDS[0].value}
      pickKey="flags.logos.picked"
      ready={ready}
      placeholder={`Search ${set.name}`}
      idleHint="Type a brand name, or pick one of the searches above."
      beside={props.beside}
      wideBeside
      chips={<Chips value={typed ? prefs.query.trim().toLowerCase() : BRANDS[0].value} options={BRANDS} onChange={(query) => patch({ query })} />}
      columns={6}
      cell={(_hit, svg) => (svg ? <span class={set.palette ? 'assets-glyph is-logo is-brand' : 'assets-glyph is-logo'} dangerouslySetInnerHTML={{ __html: svg }} /> : null)}
      size={Number(prefs.size) || 24}
      color={hexOr(prefs.color, DEFAULT_ICON_COLOR)}
      stroke={null}
      noun="logo"
      plural="logos"
      emptyIcon="search"
      insert={(p) => client.call('flags.insert', p)}
      note={TRADEMARKS}
    >
      {source}
      {size}
      {!set.palette && <ColorField label="Colour" value={prefs.color} onInput={(color) => patch({ color })} />}
    </IconBrowser>
  );
}

export function Flags() {
  const [kind, setKind] = useStored<Kind>('flags.kind', 'flags');
  const beside = <Segmented value={kind} options={KINDS} onChange={setKind} />;
  return kind === 'flags' ? <FlagBrowser key="flags" beside={beside} /> : <LogoBrowser key="logos" beside={beside} />;
}
