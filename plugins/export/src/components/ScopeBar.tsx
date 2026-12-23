// Where the frames come from: the selection, the open page or the whole file, with a filter by name.
import { Body, Button, Empty, Field, Notice, Select, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import type { PageOrder } from '../lib/order';
import type { Scope } from '../lib/scope';
import type { FrameSet } from '../ui/frameset';

const ORDERS: ReadonlyArray<Option<PageOrder | 'own'>> = [
  { value: 'canvas', label: 'Canvas order' },
  { value: 'name', label: 'Name order' },
];
const OWN: Option<PageOrder | 'own'> = { value: 'own', label: 'Your order' };

const match = (scope: Scope) => ('match' in scope ? scope.match : '');

export function ScopeBar(props: { frames: FrameSet; locked?: boolean; /** Hide the order when it means nothing. */ plain?: boolean }) {
  const { frames } = props;
  const { scope } = frames;
  const sources: Array<Option<Scope['kind']>> = [
    { value: 'selection', label: 'Selected frames' },
    { value: 'page', label: scope.kind === 'page' && scope.id !== '' ? `All on ${scope.name}` : 'All on this page' },
    { value: 'file', label: 'All in this file' },
  ];
  if (scope.kind === 'section') sources.push({ value: 'section', label: `All in ${scope.name}` });
  if (scope.kind === 'picked') sources.push({ value: 'picked', label: 'Saved frames' });
  const pick = (kind: Scope['kind']) => {
    if (kind === 'selection') frames.setScope({ kind });
    if (kind === 'page') frames.setScope({ kind, id: '', name: '', match: match(scope) });
    if (kind === 'file') frames.setScope({ kind, match: match(scope) });
  };
  return (
    <div class="export-scope">
      <Select hint="Which frames" value={scope.kind} options={sources} disabled={props.locked} onChange={pick} />
      {'match' in scope && <Field icon="filter" value={scope.match} placeholder="Name has…" disabled={props.locked} onInput={(text) => frames.setScope({ ...scope, match: text })} />}
      {!props.plain && frames.pages.length > 1 && (
        <Select hint="Order" value={frames.own ? 'own' : frames.order} options={frames.own ? ORDERS.concat(OWN) : ORDERS} disabled={props.locked} onChange={(value) => value !== 'own' && frames.setOrder(value)} />
      )}
    </div>
  );
}

/** Offers the frames inside a selected frame that is only there to hold them, and says when placed shots are passed over. */
export function InsideNotice(props: { frames: FrameSet }) {
  const { frames } = props;
  const placed = (frames.list && frames.list.placed) || 0;
  if (placed > 0) {
    return (
      <Notice>
        {pluralize(placed, 'frame')} made with Place {placed === 1 ? 'is' : 'are'} not in this list. Select {placed === 1 ? 'it' : 'them'} on the canvas to export {placed === 1 ? 'it' : 'them'} too.
      </Notice>
    );
  }
  const inside = frames.scope.kind === 'selection' && frames.list ? frames.list.inside : undefined;
  if (!inside) return null;
  return (
    <Notice>
      {inside.name} holds {pluralize(inside.count, 'frame')}.{' '}
      <button type="button" class="k-link" onClick={() => frames.setScope({ kind: 'section', id: inside.id, name: inside.name, match: '' })}>
        Use those instead
      </button>
    </Notice>
  );
}

/** What a panel shows while it has no frames, with the two ways to get some without selecting. */
export function NoFrames(props: { frames: FrameSet; title: string; hint: string }) {
  const { scope, list } = props.frames;
  if (scope.kind !== 'selection') {
    return (
      <Body>
        <Empty icon="search" title="No frames found" hint={match(scope).trim() !== '' ? `Nothing here has "${match(scope).trim()}" in its name. Use * for any text, and commas between names.` : 'There are no visible frames here.'} />
      </Body>
    );
  }
  return (
    <Body>
      <Empty icon="selection" title={props.title} hint={props.hint} />
      <div class="export-start">
        <Button onClick={() => props.frames.setScope({ kind: 'page', id: '', name: '', match: '' })}>Use this page</Button>
        <Button onClick={() => props.frames.setScope({ kind: 'file', match: '' })}>Use the whole file</Button>
      </div>
      {list && list.skipped > 0 && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
    </Body>
  );
}
