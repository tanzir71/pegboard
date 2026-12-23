// Every pattern as a small live picture in its own colours, group by group. Pictures are drawn when they come into view.
import { useMemo, useState } from 'preact/hooks';
import { Button, Empty, SearchField, SectionHeader, Select } from '@ofp/kit';
import { PATTERNS, PATTERN_GROUPS, thumbSvg, type PatternDef } from '../lib/patterns';
import { LazyPicture } from './LazyPicture';

const WIDTH = 62;
const HEIGHT = 48;

/** Whether every word typed is in the name, the group or the other names of a pattern. */
export function matchesPattern(p: PatternDef, query: string): boolean {
  const text = `${p.label} ${p.group} ${p.tags ?? ''}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export function PatternGrid(props: { value: string; onPick: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const found = useMemo(() => PATTERNS.filter((p) => (group === '' || p.group === group) && matchesPattern(p, query.trim())), [query, group]);
  const groups = PATTERN_GROUPS.filter((g) => found.some((p) => p.group === g));
  return (
    <>
      <div class="pattern-find">
        <SearchField value={query} onInput={setQuery} placeholder="Search patterns" />
        <Select value={group} hint="Show one group" options={[{ value: '', label: `All ${PATTERNS.length}` }].concat(PATTERN_GROUPS.map((g) => ({ value: g, label: g })))} onChange={setGroup} />
      </div>
      {found.length === 0 && (
        <Empty title="No pattern has that name">
          <Button
            onClick={() => {
              setQuery('');
              setGroup('');
            }}
          >
            Show all patterns
          </Button>
        </Empty>
      )}
      {groups.map((g) => (
        <section key={g} class="pattern-group">
          <SectionHeader title={g} />
          <div class="pattern-grid">
            {found
              .filter((p) => p.group === g)
              .map((p) => (
                <button key={p.id} type="button" class={p.id === props.value ? 'pattern-thumb is-selected' : 'pattern-thumb'} title={p.label} aria-label={p.label} aria-pressed={p.id === props.value} onClick={() => props.onPick(p.id)}>
                  <LazyPicture id={`pattern ${p.id}`} draw={() => thumbSvg(p.id, WIDTH, HEIGHT)} />
                </button>
              ))}
          </div>
        </section>
      ))}
    </>
  );
}
