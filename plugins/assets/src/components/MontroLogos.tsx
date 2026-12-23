// Montro's logos: brand marks by field of work, in the owner's colour or in one colour of your own.
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, ColorField, Segmented, Select, useStored, type Option } from '@ofp/kit';
import { client } from '../client';
import { hexOr } from '../lib/hex';
import { DEFAULT_ICON_COLOR } from '../lib/iconify';
import { logoSvg, searchLogos, type MontroLogo, type MontroLogoGroup } from '../lib/montro';
import { loadMontroLogoPaths, loadMontroLogos, montroLogoPath } from '../net/montro';
import { errorText, useDebounced } from './hooks';
import { ShelfBrowser, type Shelf } from './ShelfBrowser';
import type { Hit } from './useInserter';

interface Prefs {
  group: string;
  paint: 'brand' | 'one';
  color: string;
}

const ALL = 'all';
const PAINTS: ReadonlyArray<Option<Prefs['paint']>> = [
  { value: 'brand', label: 'Brand' },
  { value: 'one', label: 'Mono' },
];
const PREFIX = 'montro-logo:';
const hitOf = (logo: MontroLogo): Hit => ({ id: PREFIX + logo.slug, title: logo.licence ? `${logo.title} (${logo.licence})` : logo.title });

interface Known {
  logo: MontroLogo;
  group: string;
}

export function MontroLogos(props: { query: string; onQuery: (query: string) => void; ready: boolean; size: number; beside: ComponentChildren; note: string; onSearchOthers: () => void; children?: ComponentChildren }) {
  const [stored, setPrefs] = useStored<Prefs>('flags.montro', { group: ALL, paint: 'brand', color: DEFAULT_ICON_COLOR });
  const patch = (next: Partial<Prefs>) => setPrefs({ ...stored, ...next });
  const [groups, setGroups] = useState<MontroLogoGroup[] | null>(null);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [arrived, setArrived] = useState(0);
  const query = useDebounced(props.query, 150).trim();

  useEffect(() => {
    let alive = true;
    loadMontroLogos().then(
      (next) => {
        if (!alive) return;
        setGroups(next);
        setProblem('');
      },
      (err: unknown) => alive && setProblem(errorText(err)),
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  const known = useMemo(() => {
    const map = new Map<string, Known>();
    for (const group of groups || []) for (const logo of group.logos) map.set(PREFIX + logo.slug, { logo, group: group.id });
    return map;
  }, [groups]);
  const group = groups && groups.some((g) => g.id === stored.group) ? stored.group : ALL;
  const shelves = useMemo<Shelf[]>(() => {
    if (!groups) return [];
    if (query !== '') {
      const found = searchLogos(groups, query);
      return found.length > 0 ? [{ id: 'found', title: 'Matches', hits: found.map(hitOf) }] : [];
    }
    return groups.filter((g) => group === ALL || g.id === group).map((g) => ({ id: g.id, title: g.title, hits: g.logos.map(hitOf) }));
  }, [groups, query, group]);

  const colorOf = (logo: MontroLogo) => (stored.paint === 'brand' ? logo.hex : hexOr(stored.color, DEFAULT_ICON_COLOR));
  const drawing = (hit: Hit, height?: number): string | undefined => {
    const at = known.get(hit.id);
    const path = at && montroLogoPath(at.group, at.logo.slug);
    return at && path ? logoSvg(path, { height, color: height === undefined && stored.paint === 'one' ? undefined : colorOf(at.logo) }) : undefined;
  };
  const load = (hits: ReadonlyArray<Hit>, onLoaded: () => void) => loadMontroLogoPaths(hits.map((h) => known.get(h.id)?.group).filter((id): id is string => id !== undefined), onLoaded);
  const total = known.size;
  const options: ReadonlyArray<Option> = [{ value: ALL, label: 'All groups' }].concat((groups || []).map((g) => ({ value: g.id, label: `${g.title} (${g.logos.length})` })));

  return (
    <ShelfBrowser
      query={props.query}
      onQuery={props.onQuery}
      placeholder={total > 0 ? `Search ${total} logos` : 'Search logos'}
      beside={props.beside}
      wideBeside
      controls={
        <>
          <Select hint="Group" value={query === '' ? group : ALL} options={options} onChange={(next) => (patch({ group: next }), props.onQuery(''))} />
          <Segmented value={stored.paint} options={PAINTS} onChange={(paint) => patch({ paint })} />
        </>
      }
      shelves={props.ready ? shelves : []}
      look={`${stored.paint}.${attempt}`}
      draw={(hit) => drawing(hit)}
      want={(hits) => load(hits, () => setArrived((n) => n + 1)).catch((err: unknown) => setProblem(errorText(err)))}
      arrived={arrived}
      busy={!groups && problem === ''}
      problem={problem}
      onRetry={() => (setProblem(''), setAttempt((n) => n + 1))}
      emptyIcon="search"
      empty={{ title: `No Montro logo matches “${query}”`, hint: 'Try the brand’s full name, or search Simple Icons.' }}
      columns={6}
      cellClass={stored.paint === 'brand' ? 'is-logo is-brand' : 'is-logo'}
      source={`Montro${total > 0 ? ` · ${total} logos` : ''}`}
      after={
        query !== '' ? (
          <Button block icon="search" onClick={props.onSearchOthers}>
            Search Simple Icons for “{query}”
          </Button>
        ) : null
      }
      note={`${props.note} A licence in brackets after a name is the owner’s own.`}
      dockMeta="Brand marks, see the note"
      pickKey="flags.montro.picked"
      noun="logo"
      plural="logos"
      size={props.size}
      insert={(p) => client.call('flags.insert', p)}
      build={async (hit) => {
        if (!drawing(hit, props.size)) await load([hit], () => undefined);
        const svg = drawing(hit, props.size);
        const at = known.get(hit.id);
        if (!svg || !at) throw new Error('Montro no longer has that logo.');
        return { svg, name: at.logo.title };
      }}
    >
      {props.children}
      {stored.paint === 'one' && <ColorField label="Colour" value={stored.color} onInput={(color) => patch({ color })} />}
    </ShelfBrowser>
  );
}
