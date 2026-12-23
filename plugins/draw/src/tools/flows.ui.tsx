// Flows, UI side. Connect opens on the selected layers and the connectors as they will be drawn, and turns into an
// editor when connectors are selected. On this page lists every connector, with the switch that lets them follow.
import { useEffect, useRef, useState } from 'preact/hooks';
import './flows.css';
import { Badge, Body, Button, Card, Empty, Field, Footer, IconTile, Row, Segmented, Select, Slider, Stage, Swatch, Tabs, TilePicker, Toggle, useStored, useToast, type Option, type TileOption } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour } from '../components/Colour';
import { FlowStage, stageLinks } from '../components/FlowStage';
import { RouteGlyph } from '../components/glyphs';
import type { CapChoice, DashChoice, FlowStyle, FullFlowStyle } from '../lib/flowStyle';
import type { Rect } from '../lib/geometry';
import type { ConnectMode, LabelSpot, RouteStyle, SideChoice } from '../lib/routing';
import type { FlowItem, FlowPicked, FlowScan, FlowSelection } from './flows.main';

const STYLES: ReadonlyArray<TileOption<RouteStyle>> = [
  { value: 'straight', label: 'Straight', preview: <RouteGlyph style="straight" /> },
  { value: 'elbow', label: 'Elbow', preview: <RouteGlyph style="elbow" /> },
  { value: 'curved', label: 'Curved', preview: <RouteGlyph style="curved" /> },
];
const MODES: ReadonlyArray<Option<ConnectMode>> = [
  { value: 'chain', label: 'In a chain' },
  { value: 'hub', label: 'First to all' },
  { value: 'converge', label: 'All to last' },
];
const CAPS: ReadonlyArray<Option<CapChoice>> = [
  { value: 'none', label: 'No head' },
  { value: 'arrow', label: 'Arrow' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'reversed', label: 'Reversed triangle' },
  { value: 'circle', label: 'Circle' },
  { value: 'diamond', label: 'Diamond' },
];
const SIDES: ReadonlyArray<Option<SideChoice>> = [
  { value: 'auto', label: 'Nearest side' },
  { value: 'top', label: 'Top' },
  { value: 'right', label: 'Right' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' },
];
const DASHES: ReadonlyArray<Option<DashChoice>> = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
];
const SPOTS: ReadonlyArray<Option<LabelSpot>> = [
  { value: 'start', label: 'Start' },
  { value: 'middle', label: 'Middle' },
  { value: 'end', label: 'End' },
];
// The colour is content drawn on the canvas, not plugin UI.
const DEFAULT_STYLE: FullFlowStyle = {
  style: 'elbow',
  start: 'none',
  end: 'arrow',
  weight: 2,
  color: '#0D99FF',
  dash: 'solid',
  label: '',
  fromSide: 'auto',
  toSide: 'auto',
  radius: 8,
  labelAt: 'middle',
  avoid: true,
  spread: true,
};
const EMPTY: FlowSelection = { layers: [], total: 0, connectors: 0 };
const STAGE = 168;
/** How long a setting has to rest before it is written to the selected connectors, so a drag is one undo step. */
const REST = 220;

type Tab = 'connect' | 'page';

export function Flows() {
  const toast = useToast();
  const [stored, setStyle] = useStored<FlowStyle>('flows.style', DEFAULT_STYLE);
  const [mode, setMode] = useStored<ConnectMode>('flows.mode', 'chain');
  const [follow, setFollow, followReady] = useStored<boolean>('flows.follow', true);
  const [tab, setTab] = useStored<Tab>('flows.tab', 'connect');
  const [found, setFound] = useState<FlowSelection>(EMPTY);
  const [around, setAround] = useState<Rect[]>([]);
  const [picked, setPicked] = useState<FlowPicked | null>(null);
  const [scan, setScan] = useState<FlowScan | null>(null);
  const [items, setItems] = useState<FlowItem[]>([]);
  const [busy, setBusy] = useState(false);
  // Settings saved before the newer ones existed get those at their usual value.
  const next: FullFlowStyle = { ...DEFAULT_STYLE, ...stored };

  const fail = (err: Error) => {
    setBusy(false);
    toast(err.message, true);
  };

  // The sandbox keeps the order layers were selected in, so ask it again every time the selection changes.
  // Only the latest answer counts: a slow one for an earlier selection must not overwrite it.
  const asked = useRef(0);
  const refresh = () => {
    const turn = ++asked.current;
    const now = <T,>(set: (value: T) => void) => (value: T) => {
      if (turn === asked.current) set(value);
    };
    client.call('flows.selection').then(now(setFound), fail);
    client.call('flows.around').then(now(setAround), () => setAround([]));
    client.call('flows.picked').then(now(setPicked), () => setPicked(null));
    client.call('flows.scan').then(now(setScan), () => setScan(null));
    client.call('flows.list').then(now(setItems), () => setItems([]));
  };
  useEffect(() => {
    refresh();
    const offs = [client.on('selection', refresh), client.on('flows.changed', refresh)];
    return () => offs.forEach((off) => off());
  }, []);
  useEffect(() => {
    if (!followReady) return;
    client.call('flows.follow', { on: follow }).catch(fail);
    return () => void client.call('flows.follow', { on: false }).catch(() => undefined);
  }, [follow, followReady]);

  // Edits to selected connectors are collected for a moment and then written in one go.
  const waiting = useRef<{ ids: string[]; patch: Partial<FlowStyle>; timer: number } | null>(null);
  const flush = () => {
    const edit = waiting.current;
    if (!edit) return;
    waiting.current = null;
    window.clearTimeout(edit.timer);
    client.call('flows.restyle', { ids: edit.ids, patch: edit.patch }).then(refresh, fail);
  };
  useEffect(() => flush, []);

  const count = found.total;
  const editing = picked !== null && count < 2;
  const style = editing ? picked.style : next;
  const isMixed = (key: keyof FlowStyle) => editing && picked.mixed.indexOf(key) !== -1;
  const patch = (change: Partial<FullFlowStyle>) => {
    if (!editing) {
      setStyle({ ...next, ...change });
      return;
    }
    setPicked({
      ...picked,
      style: { ...picked.style, ...change },
      mixed: picked.mixed.filter((key) => !(key in change)),
      links: picked.links.map((l) => (l.faint ? l : { ...l, style: { ...l.style, ...change } })),
    });
    const before = waiting.current;
    if (before && before.ids.join() !== picked.ids.join()) flush();
    else if (before) window.clearTimeout(before.timer);
    waiting.current = { ids: picked.ids, patch: { ...(waiting.current?.patch ?? {}), ...change }, timer: window.setTimeout(flush, REST) };
  };
  /** A choice shows nothing as chosen while the selected connectors differ in it. */
  const shown = <K extends keyof FullFlowStyle>(key: K): FullFlowStyle[K] => (isMixed(key) ? ('' as FullFlowStyle[K]) : style[key]);

  const connect = () => {
    setBusy(true);
    client.call('flows.connect', { mode, style: next }).then((res) => {
      setBusy(false);
      refresh();
      const parts: string[] = [];
      if (res.created > 0) parts.push(`${pluralize(res.created, 'connector')} drawn`);
      if (res.updated > 0) parts.push(`${res.updated} restyled`);
      toast(parts.join(', ') || 'Nothing to connect');
    }, fail);
  };
  const reroute = () => {
    setBusy(true);
    client.call('flows.reroute', { all: true }).then((res) => {
      setBusy(false);
      refresh();
      const parts = [`${pluralize(res.rerouted, 'connector')} re-routed`];
      if (res.removed > 0) parts.push(`${res.removed} removed`);
      if (res.strayLabels > 0) parts.push(`${pluralize(res.strayLabels, 'stray label')} removed`);
      toast(parts.join(', '));
    }, fail);
  };

  const total = scan ? scan.total : found.connectors;
  const tabs: ReadonlyArray<Option<Tab>> = [
    { value: 'connect', label: editing ? 'Edit' : 'Connect' },
    { value: 'page', label: total > 0 ? `On this page ${total}` : 'On this page' },
  ];

  if (tab === 'page') {
    const losses: string[] = [];
    if (scan && scan.missing > 0) losses.push(`${pluralize(scan.missing, 'connector')} that lost a layer`);
    if (scan && scan.strayLabels > 0) losses.push(pluralize(scan.strayLabels, 'stray label'));
    const pickedIds = picked ? picked.ids : [];
    return (
      <>
        <Tabs value={tab} tabs={tabs} onChange={setTab} />
        <Body>
          <div class="draw-props">
            <Toggle label="Follow layers when they move" checked={follow} onChange={setFollow} />
            <span class="k-muted">Works only while Flows is open. After that, use Re-route all.</span>
          </div>
          {items.length > 0 ? (
            <Card>
              {items.map((it) => (
                <Row
                  key={it.id}
                  compact
                  lead={<Swatch color={it.color} size={10} round />}
                  title={`${it.from} → ${it.to}`}
                  sub={it.label}
                  selected={pickedIds.indexOf(it.id) !== -1}
                  hint="Select this connector"
                  onClick={() => client.call('flows.focus', { id: it.id }).then(undefined, fail)}
                  trail={it.state === 'ok' ? undefined : <Badge kind={it.state === 'cut' ? 'fail' : 'warn'}>{it.state === 'cut' ? 'Lost a layer' : 'Moved'}</Badge>}
                />
              ))}
            </Card>
          ) : (
            <Empty icon="flow" title="No connectors on this page" hint="Select two or more layers and connect them." />
          )}
          {total > items.length && items.length > 0 && <span class="k-muted">{total - items.length} more not listed.</span>}
        </Body>
        <Footer meta={losses.length > 0 ? `Removes ${losses.join(' and ')}` : scan && scan.moved > 0 ? `${scan.moved} moved` : total > 0 ? 'All up to date' : ''}>
          <Button variant="primary" disabled={busy || (total === 0 && losses.length === 0)} onClick={reroute}>
            Re-route all
          </Button>
        </Footer>
      </>
    );
  }

  return (
    <>
      <Tabs value={tab} tabs={tabs} onChange={setTab} />
      <Body>
        <div class="draw-stage">
          {editing ? (
            <FlowStage layers={picked.layers} links={picked.links} others={picked.others} height={STAGE} />
          ) : count >= 2 ? (
            <FlowStage layers={found.layers} links={stageLinks(found.layers.length, mode, next)} others={next.avoid ? around : []} height={STAGE} />
          ) : (
            <Stage height={STAGE}>
              <div class="draw-hint">
                <IconTile icon="pointer" tone="neutral" />
                <span class="k-strong">Select two or more layers</span>
                <span>Click the first, then shift-click the rest in the order the arrows should run. Select a connector to change it.</span>
              </div>
            </Stage>
          )}
        </div>
        <TilePicker value={shown('style')} options={STYLES} columns={3} onChange={(value) => patch({ style: value })} />
        <div class="draw-props">
          {!editing && <Segmented label="Connect" value={mode} options={MODES} onChange={setMode} />}
          <div class="draw-end">
            <Select label="Start" placeholder="Mixed" value={shown('start')} options={CAPS} onChange={(start) => patch({ start })} />
            <Select hint="Side the connector leaves from" placeholder="Mixed" value={shown('fromSide')} options={SIDES} onChange={(fromSide) => patch({ fromSide })} />
          </div>
          <div class="draw-end">
            <Select label="End" placeholder="Mixed" value={shown('end')} options={CAPS} onChange={(end) => patch({ end })} />
            <Select hint="Side the connector arrives at" placeholder="Mixed" value={shown('toSide')} options={SIDES} onChange={(toSide) => patch({ toSide })} />
          </div>
          <Segmented label="Line" value={shown('dash')} options={DASHES} onChange={(dash) => patch({ dash })} />
          <Slider label="Weight" value={style.weight} min={1} max={12} step={0.5} suffix=" px" onInput={(weight) => patch({ weight })} />
          {style.style === 'elbow' && <Slider label="Corners" value={style.radius} min={0} max={48} suffix=" px" onInput={(radius) => patch({ radius })} />}
          <Colour label="Colour" value={style.color} onChange={(color) => patch({ color })} />
          <Field label="Label" value={isMixed('label') ? '' : style.label} placeholder={isMixed('label') ? 'Mixed' : 'Optional'} onInput={(label) => patch({ label })} />
          {style.label.trim() !== '' && <Segmented label="Label at" value={shown('labelAt')} options={SPOTS} onChange={(labelAt) => patch({ labelAt })} />}
          <div class="draw-pairs">
            <Toggle label="Space lines apart" checked={style.spread} onChange={(spread) => patch({ spread })} />
            {style.style !== 'straight' && <Toggle label="Go around layers" checked={style.avoid} onChange={(avoid) => patch({ avoid })} />}
          </div>
        </div>
      </Body>
      {editing ? (
        <Footer meta={`Editing ${pluralize(picked.ids.length, 'connector')}`}>
          <Button
            onClick={() => {
              setStyle({ ...picked.style, label: next.label });
              toast('New connectors will look like this one');
            }}
          >
            Use for new ones
          </Button>
        </Footer>
      ) : (
        <Footer meta={count >= 2 ? `Draws ${pluralize(count - 1, 'connector')}` : 'Nothing to connect yet'}>
          <Button variant="primary" disabled={busy || count < 2} onClick={connect}>
            {count >= 2 ? `Connect ${count} layers` : 'Connect'}
          </Button>
        </Footer>
      )}
    </>
  );
}
