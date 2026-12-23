// Emoji, UI side: four open sets by group, in any skin tone, placed as vectors.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { ColorField, Segmented, Select, useStored, type Option } from '@ofp/kit';
import { client } from '../client';
import { sizedSvg } from '../components/iconData';
import { errorText, useDebounced } from '../components/hooks';
import { cachedPreview, loadPreviews } from '../components/previews';
import { ShelfBrowser, goToShelf, type Shelf } from '../components/ShelfBrowser';
import type { Hit } from '../components/useInserter';
import { EMOJI_SETS, POPULAR_EMOJI, SKIN_TONES, groupFace, searchEmoji, toned, type EmojiSet, type SkinTone } from '../lib/emoji';
import { hexOr } from '../lib/hex';
import { DEFAULT_ICON_COLOR, findSet, iconTitle } from '../lib/iconify';
import { loadEmojiSet } from '../net/emoji';
import { loadIconSvg } from '../net/iconify';

interface Prefs {
  query: string;
  set: string;
  tone: SkinTone;
  size: string;
  color: string;
}

const DEFAULTS: Prefs = { query: '', set: EMOJI_SETS[0].prefix, tone: 'none', size: '32', color: DEFAULT_ICON_COLOR };
const SETS: ReadonlyArray<Option> = EMOJI_SETS.map((s) => ({ value: s.prefix, label: s.name }));
const SIZES: ReadonlyArray<Option> = ['16', '24', '32', '48', '64', '96'].map((v) => ({ value: v, label: v }));
const TONE_NAMES: Record<SkinTone, string> = { none: 'Default', light: 'Light', 'medium-light': 'Medium light', medium: 'Medium', 'medium-dark': 'Medium dark', dark: 'Dark' };

export function Emoji() {
  const [stored, setPrefs, ready] = useStored<Prefs>('emoji.options', DEFAULTS);
  const prefs = { ...DEFAULTS, ...stored };
  const patch = (next: Partial<Prefs>) => setPrefs({ ...prefs, ...next });
  const set = findSet(EMOJI_SETS, prefs.set) || EMOJI_SETS[0];
  const [held, setHeld] = useState<EmojiSet | null>(null);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [arrived, setArrived] = useState(0);
  const query = useDebounced(prefs.query, 150).trim();
  // The last set stays out of sight while the next one loads: its pictures are not the ones asked for.
  const emoji = held && held.prefix === set.prefix ? held : null;

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    loadEmojiSet(set.prefix).then(
      (next) => {
        if (!alive) return;
        setHeld(next);
        setProblem('');
      },
      (err: unknown) => alive && setProblem(errorText(err)),
    );
    return () => {
      alive = false;
    };
  }, [ready, set.prefix, attempt]);

  // The picks keep the plain name, so they follow the set and the skin tone.
  const nameOf = (hit: Hit) => hit.id.slice(hit.id.indexOf(':') + 1);
  const idOf = (hit: Hit) => `${set.prefix}:${emoji ? toned(emoji, nameOf(hit), prefs.tone) : nameOf(hit)}`;
  const shelves = useMemo<Shelf[]>(() => {
    if (!emoji) return [];
    const shelf = (id: string, title: string, names: ReadonlyArray<string>): Shelf => ({ id, title, hits: names.map((name) => ({ id: `emoji:${name}`, title: iconTitle(name) })) });
    if (query !== '') {
      const found = searchEmoji(emoji, query);
      return found.length > 0 ? [shelf('found', 'Matches', found)] : [];
    }
    const popular = POPULAR_EMOJI.filter((name) => emoji.all.has(name));
    return [shelf('popular', 'Popular', popular), ...emoji.groups.map((g) => shelf(g.id, g.title, g.names))];
  }, [emoji, query]);

  const want = (hits: ReadonlyArray<Hit>) => {
    loadPreviews(hits.map(idOf), new AbortController().signal, () => setArrived((n) => n + 1)).then((failed) => {
      if (failed > 0) setProblem('Some emoji did not load. Check your connection, or wait a minute if you have looked at a lot.');
    });
  };
  useEffect(() => {
    if (emoji) want(emoji.groups.map((g) => ({ id: `emoji:${groupFace(g)}`, title: g.title })));
  }, [emoji]);
  const height = Number(prefs.size) || 32;
  const color = set.palette ? undefined : hexOr(prefs.color, DEFAULT_ICON_COLOR);

  return (
    <ShelfBrowser
      query={prefs.query}
      onQuery={(next) => patch({ query: next })}
      placeholder="Search emoji"
      beside={<Select hint="Emoji set" value={set.prefix} options={SETS} onChange={(next) => patch({ set: next })} />}
      wideBeside
      controls={
        <div class="assets-groups" role="group" aria-label="Go to a group">
          {(emoji ? emoji.groups : []).map((g) => (
            <button key={g.id} type="button" title={g.title} aria-label={g.title} disabled={query !== ''} onClick={() => goToShelf(g.id)}>
              <span class="assets-glyph is-group" dangerouslySetInnerHTML={{ __html: cachedPreview(`${set.prefix}:${groupFace(g)}`) || '' }} />
            </button>
          ))}
        </div>
      }
      shelves={shelves}
      look={`${set.prefix}.${prefs.tone}.${attempt}`}
      draw={(hit) => cachedPreview(idOf(hit)) || undefined}
      want={want}
      arrived={arrived}
      busy={!emoji && problem === ''}
      problem={problem}
      onRetry={() => (setProblem(''), setAttempt((n) => n + 1))}
      emptyIcon="smile"
      empty={{ title: `No emoji match “${query}”`, hint: 'Try another word, for example what it shows.' }}
      columns={6}
      cellClass="is-emoji"
      source={set.name}
      note="Emoji load from api.iconify.design. The search runs in the plugin, so your words are not sent."
      dockMeta={`${set.licence} licence, no credit needed`}
      pickKey="emoji.picked"
      noun="emoji"
      plural="emoji"
      size={height}
      insert={(p) => client.call('emoji.insert', p)}
      build={async (hit) => {
        const id = idOf(hit);
        const drawn = cachedPreview(id);
        return { svg: drawn ? sizedSvg(drawn, { height, color }) : await loadIconSvg(id, { height, color }), name: id.slice(id.indexOf(':') + 1) };
      }}
    >
      <Segmented label="Size" value={prefs.size} options={SIZES} onChange={(size) => patch({ size })} />
      {set.palette ? (
        <div class="k-field">
          <span class="k-label">Skin tone</span>
          <div class="k-seg" role="radiogroup" aria-label="Skin tone">
            {SKIN_TONES.map((tone) => (
              <button key={tone} type="button" role="radio" aria-checked={tone === prefs.tone} aria-label={TONE_NAMES[tone]} title={TONE_NAMES[tone]} class={tone === prefs.tone ? 'is-selected' : undefined} onClick={() => patch({ tone })}>
                <span class={`assets-tone is-${tone}`} />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <ColorField label="Colour" value={prefs.color} onInput={(next) => patch({ color: next })} />
      )}
    </ShelfBrowser>
  );
}
