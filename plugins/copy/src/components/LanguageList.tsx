// The full list of languages to tick, with the person's favourites and recent ones first.
import { Badge, Empty, IconButton, Row, SectionHeader } from '@ofp/kit';
import { filterLanguages, languageByCode, type Language } from '../lib/languages';

export function LanguageList(props: { filter: string; chosen: ReadonlyArray<string>; favourites: ReadonlyArray<string>; recent: ReadonlyArray<string>; onToggle: (language: Language) => void; onFavourites: (codes: string[]) => void }) {
  const { chosen, favourites } = props;
  const found = filterLanguages(props.filter);
  const searching = props.filter.trim() !== '';
  const known = (codes: ReadonlyArray<string>) => codes.map(languageByCode).filter((l): l is Language => l !== null);
  const recent = known(props.recent).filter((l) => favourites.indexOf(l.code) === -1);

  const row = (l: Language) => {
    const starred = favourites.indexOf(l.code) !== -1;
    return (
      <Row
        key={l.code}
        compact
        title={
          <>
            {l.name}
            {l.native !== l.name && (
              <span class="copy-native" lang={l.code} dir="auto">
                {l.native}
              </span>
            )}
          </>
        }
        checked={chosen.indexOf(l.code) !== -1}
        onCheck={() => props.onToggle(l)}
        trail={
          <>
            {l.rtl && <Badge kind="neutral">Right to left</Badge>}
            <span class={starred ? undefined : 'copy-star'}>
              <IconButton icon="star" size="s" active={starred} label={starred ? `Remove ${l.name} from favourites` : `Add ${l.name} to favourites`} onClick={() => props.onFavourites(starred ? favourites.filter((c) => c !== l.code) : favourites.concat(l.code))} />
            </span>
          </>
        }
      />
    );
  };

  if (searching) return found.length > 0 ? <>{found.map(row)}</> : <Empty icon="languages" title="No language by that name" hint="Search by its English name, its own name or its code." />;
  return (
    <>
      {favourites.length > 0 && <SectionHeader inset title="Favourites" />}
      {known(favourites).map(row)}
      {recent.length > 0 && <SectionHeader inset title="Recent" />}
      {recent.map(row)}
      <SectionHeader inset title="All languages" meta={String(found.length)} />
      {found.map(row)}
    </>
  );
}
