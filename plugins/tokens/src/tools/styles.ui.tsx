// Styles to variables, UI side: one row per colour style, pick the ones to convert, then write them as variables.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Checkbox, Chips, Empty, Footer, Notice, Progress, Row, SearchField, Thumb, useStored, useToast, type ChipOption, type IconName } from '@ofp/kit';
import { pluralize, rgbToHex } from '@ofp/shared';
import { client } from '../client';
import { CollectionPicker, firstPick, targetOf, type Picked } from '../components/CollectionPicker';
import { Dock, DockLine } from '../components/parts';
import { Problems } from '../components/Problems';
import { colorText } from '../components/values';
import { safeVariableName } from '../lib/plan';
import type { StyleRow, StylesInfo, StylesResult } from './styles.main';

type State = 'new' | 'exists' | 'duplicate' | 'other';
type Filter = 'all' | 'new' | 'exists' | 'other';

interface View {
  style: StyleRow;
  /** The variable name the style becomes. */
  name: string;
  state: State;
}

const OTHER_ICON: Record<StyleRow['kind'], IconName> = { solid: 'swatches', gradient: 'blend', image: 'image', other: 'layers' };
const SEARCH_FROM = 9;

export function StylesToVariables() {
  const toast = useToast();
  const [info, setInfo] = useState<StylesInfo | null>(null);
  const [picked, setPicked] = useState<Picked>({ id: '', newName: 'Colour styles' });
  const [off, setOff] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [skipExisting, setSkipExisting] = useStored('styles.skipExisting', true);
  const [rebind, setRebind] = useStored('styles.rebind', false);
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState(0);
  const [result, setResult] = useState<StylesResult | null>(null);

  const reload = () =>
    client.call('styles.read').then(
      (next) => {
        setInfo(next);
        return next;
      },
      (err: Error) => {
        toast(err.message, true);
        return null;
      },
    );

  useEffect(() => {
    reload().then((next) => next && setPicked(firstPick(next.collections, 'Colour styles')));
    return client.on<{ seen: number }>('styles.progress', (p) => setSeen(p.seen));
  }, []);

  const collections = info ? info.collections : [];
  const target = targetOf(collections, picked);

  const views = useMemo((): View[] => {
    if (!info) return [];
    const hit = info.collections.find((c) => c.id === target.id);
    const taken = new Set(hit ? hit.names : []);
    const used = new Set<string>();
    return info.styles.map((style): View => {
      if (style.kind !== 'solid') return { style, name: '', state: 'other' };
      const name = safeVariableName(style.name);
      if (name === '') return { style, name, state: 'other' };
      if (used.has(name)) return { style, name, state: 'duplicate' };
      used.add(name);
      return { style, name, state: taken.has(name) ? 'exists' : 'new' };
    });
  }, [info, target.id]);

  const count = (state: Filter) => views.filter((v) => (state === 'other' ? v.state === 'other' || v.state === 'duplicate' : v.state === state)).length;
  const chips: Array<ChipOption<Filter>> = [{ value: 'all', label: 'All', count: views.length }];
  if (count('new') > 0) chips.push({ value: 'new', label: 'New', count: count('new') });
  if (count('exists') > 0) chips.push({ value: 'exists', label: 'Exists', count: count('exists') });
  if (count('other') > 0) chips.push({ value: 'other', label: 'Not convertible', count: count('other') });

  const q = query.trim().toLowerCase();
  const shown = views.filter((v) => {
    if (q !== '' && v.style.name.toLowerCase().indexOf(q) === -1) return false;
    if (filter === 'all') return true;
    return filter === 'other' ? v.state === 'other' || v.state === 'duplicate' : v.state === filter;
  });
  const selectable = (v: View) => v.state === 'new' || v.state === 'exists';
  const chosen = views.filter((v) => selectable(v) && off.indexOf(v.style.id) === -1);
  // With "skip existing" on, a chosen style whose name is taken is left as it is.
  const writes = chosen.filter((v) => !(skipExisting && v.state === 'exists'));
  const left = chosen.length - writes.length;
  const needsName = !target.id && target.name === '';

  if (info && info.styles.length === 0) {
    return (
      <Body>
        <Empty icon="swatches" title="No colour styles in this file" hint="Each local colour style shows here as a row, ready to become a colour variable. Text styles are out of scope." />
      </Body>
    );
  }

  const run = () => {
    if (busy || writes.length === 0) return;
    setBusy(true);
    setSeen(0);
    client
      .call('styles.convert', { collection: target, styleIds: chosen.map((v) => v.style.id), skipExisting, rebind })
      .then(
        (done) => {
          setResult(done);
          toast(`Created ${done.created}, updated ${done.updated}`);
          return reload();
        },
        (err: Error) => toast(err.message, true),
      )
      .then(() => setBusy(false));
  };

  const row = (v: View) => {
    const s = v.style;
    if (!selectable(v) || !s.color) {
      return (
        <Row
          key={s.id}
          lead={
            <>
              <span class="tokens-nobox" />
              {s.color ? <Thumb color={rgbToHex(s.color)} /> : <Thumb icon={OTHER_ICON[s.kind]} />}
            </>
          }
          title={s.name}
          sub={v.state === 'duplicate' ? 'Another style already takes this name' : s.reason || 'Not a solid colour'}
          trail={<Badge kind={v.state === 'duplicate' ? 'warn' : 'neutral'}>{v.state === 'duplicate' ? 'Duplicate' : 'Stays a style'}</Badge>}
        />
      );
    }
    const exists = v.state === 'exists';
    return (
      <Row
        key={s.id}
        lead={<Thumb color={rgbToHex(s.color)} />}
        title={s.name}
        sub={colorText(s.color) + (v.name !== s.name ? ` · becomes ${v.name}` : '')}
        trail={exists ? <Badge kind={skipExisting ? 'neutral' : 'warn'}>{skipExisting ? 'Exists' : 'Updates'}</Badge> : <Badge kind="info">New</Badge>}
        checked={off.indexOf(s.id) === -1}
        onCheck={(on) => setOff(on ? off.filter((id) => id !== s.id) : off.concat(s.id))}
      />
    );
  };

  return (
    <>
      <Body>
        <CollectionPicker label="Into" collections={collections} value={picked} onChange={setPicked} />
        {views.length >= SEARCH_FROM && <SearchField value={query} placeholder={`Search ${views.length} styles`} onInput={setQuery} />}
        {chips.length > 2 && <Chips value={filter} options={chips} onChange={setFilter} />}
        {busy && <Progress />}
        {busy && rebind && seen > 0 && <span class="k-muted">Checked {seen} layers</span>}
        {result && (
          <Notice>
            {result.collection}: created {result.created}, updated {result.updated}
            {result.skippedExisting > 0 ? `, left ${result.skippedExisting} that already exist` : ''}.
            {result.rebound
              ? ` Re-bound ${pluralize(result.rebound.paints, 'fill or stroke', 'fills and strokes')} on ${pluralize(result.rebound.layers, 'layer')}.` +
                (result.rebound.insideInstances > 0 ? ` ${pluralize(result.rebound.insideInstances, 'instance layer')} left alone.` : '') +
                (result.rebound.missingFonts > 0 ? ` ${pluralize(result.rebound.missingFonts, 'text layer')} skipped: a font is missing.` : '') +
                (result.rebound.failed > 0 ? ` ${pluralize(result.rebound.failed, 'layer')} could not be changed.` : '')
              : ''}
          </Notice>
        )}
        {result && <Problems title="Not converted" problems={result.skipped} />}
        <div>{shown.map(row)}</div>
        {shown.length === 0 && <span class="k-muted">No styles match.</span>}
        <Notice>Colour styles only. A text style holds several values at once, so number tokens from text styles are out of scope. A style's opacity becomes the variable's alpha.</Notice>
      </Body>
      <Dock>
        <DockLine>
          <Checkbox checked={skipExisting} onChange={setSkipExisting}>
            Skip existing names
          </Checkbox>
          <Checkbox checked={rebind} onChange={setRebind}>
            Re-bind layers on page
          </Checkbox>
        </DockLine>
      </Dock>
      <Footer meta={`Into ${target.name || 'a new collection'}${left > 0 ? ` · ${left} left as is` : ''}`}>
        <Button variant="primary" disabled={busy || writes.length === 0 || needsName} onClick={run}>
          Convert {writes.length > 0 ? writes.length : ''}
        </Button>
      </Footer>
    </>
  );
}
