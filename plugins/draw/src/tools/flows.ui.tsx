// Flows, UI side: the selected layers and the connectors as they will be drawn, the connectors already on the page
// with a way to reroute them, then the path style as tiles and the line as one-line settings.
import { useEffect, useState } from 'preact/hooks';
import { Body, Button, Card, Field, Footer, IconButton, IconTile, Row, Segmented, Slider, Stage, TilePicker, useStored, useToast, type Option, type TileOption } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { Colour } from '../components/Colour';
import { FlowStage } from '../components/FlowStage';
import { RouteGlyph } from '../components/glyphs';
import type { RouteStyle } from '../lib/routing';
import type { CapChoice, DashChoice, FlowScan, FlowSelection, FlowStyle } from './flows.main';

const STYLES: ReadonlyArray<TileOption<RouteStyle>> = [
  { value: 'straight', label: 'Straight', preview: <RouteGlyph style="straight" /> },
  { value: 'elbow', label: 'Elbow', preview: <RouteGlyph style="elbow" /> },
  { value: 'curved', label: 'Curved', preview: <RouteGlyph style="curved" /> },
];
const MODES: ReadonlyArray<Option<'chain' | 'hub'>> = [
  { value: 'chain', label: 'One to the next' },
  { value: 'hub', label: 'First to all' },
];
const CAPS: ReadonlyArray<Option<CapChoice>> = [
  { value: 'none', label: 'None' },
  { value: 'arrow', label: 'Arrow' },
  { value: 'triangle', label: 'Triangle' },
];
const DASHES: ReadonlyArray<Option<DashChoice>> = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
];
// The colour is content drawn on the canvas, not plugin UI.
const DEFAULT_STYLE: FlowStyle = { style: 'elbow', start: 'none', end: 'arrow', weight: 2, color: '#0D99FF', dash: 'solid', label: '' };
const EMPTY: FlowSelection = { layers: [], total: 0, connectors: 0 };
const STAGE = 160;

export function Flows() {
  const toast = useToast();
  const [style, setStyle] = useStored<FlowStyle>('flows.style', DEFAULT_STYLE);
  const [mode, setMode] = useStored<'chain' | 'hub'>('flows.mode', 'chain');
  const [found, setFound] = useState<FlowSelection>(EMPTY);
  const [scan, setScan] = useState<FlowScan | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (next: Partial<FlowStyle>) => setStyle({ ...style, ...next });

  // The sandbox keeps the order layers were selected in, so ask it again every time the selection changes.
  // The scan only counts; nothing on the page changes until Reroute is pressed.
  const refresh = () => {
    client.call('flows.selection').then(setFound, (err: Error) => toast(err.message, true));
    client.call('flows.scan').then(setScan, () => setScan(null));
  };
  useEffect(() => {
    refresh();
    return client.on('selection', refresh);
  }, []);

  const count = found.total;
  const fail = (err: Error) => {
    setBusy(false);
    toast(err.message, true);
  };
  const connect = () => {
    setBusy(true);
    client.call('flows.connect', { mode, style }).then((res) => {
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
    client.call('flows.reroute').then((res) => {
      setBusy(false);
      refresh();
      const parts = [`${res.rerouted} rerouted`];
      if (res.removed > 0) parts.push(`${res.removed} removed`);
      if (res.strayLabels > 0) parts.push(`${pluralize(res.strayLabels, 'stray label')} removed`);
      toast(parts.join(', '));
    }, fail);
  };

  const stale = scan ? scan.moved + scan.missing + scan.strayLabels : 0;
  const findings: string[] = [];
  if (scan && scan.moved > 0) findings.push(`${scan.moved} moved`);
  if (scan && scan.missing > 0) findings.push(`${scan.missing} cut off`);
  if (scan && scan.strayLabels > 0) findings.push(pluralize(scan.strayLabels, 'stray label'));

  return (
    <>
      <Body>
        <div class="draw-stage">
          {count >= 2 ? (
            <FlowStage layers={found.layers} mode={mode} style={style} height={STAGE} />
          ) : (
            <Stage height={STAGE}>
              <div class="draw-hint">
                <IconTile icon="pointer" tone="neutral" />
                <span class="k-strong">Select two or more layers</span>
                <span>Click the first, then shift-click the rest in the order the arrows should run.</span>
              </div>
            </Stage>
          )}
        </div>
        {scan && (scan.total > 0 || scan.strayLabels > 0) && (
          <Card>
            <Row
              compact
              lead={<IconTile icon="flow" tone={stale > 0 ? 'warning' : 'neutral'} size="s" />}
              title={pluralize(scan.total, 'connector')}
              sub={stale > 0 ? findings.join(' · ') : 'All up to date on this page'}
              trail={
                <>
                  <IconButton icon="refresh" size="s" label="Check this page again" onClick={refresh} />
                  {stale > 0 && (
                    <Button size="s" disabled={busy} onClick={reroute}>
                      Reroute {stale}
                    </Button>
                  )}
                </>
              }
            />
          </Card>
        )}
        <TilePicker value={style.style} options={STYLES} columns={3} onChange={(next) => patch({ style: next })} />
        <div class="draw-props">
          <Segmented label="Connect" value={mode} options={MODES} onChange={setMode} />
          <Segmented label="Start" value={style.start} options={CAPS} onChange={(start) => patch({ start })} />
          <Segmented label="End" value={style.end} options={CAPS} onChange={(end) => patch({ end })} />
          <Segmented label="Line" value={style.dash} options={DASHES} onChange={(dash) => patch({ dash })} />
          <Slider label="Weight" value={style.weight} min={1} max={12} step={0.5} suffix=" px" onInput={(weight) => patch({ weight })} />
          <Colour label="Colour" value={style.color} onChange={(color) => patch({ color })} />
          <Field label="Label" value={style.label} placeholder="Optional, at the midpoint" onInput={(label) => patch({ label })} />
        </div>
        <span class="k-muted">Connectors stay put when layers move, until you reroute. A path goes around the two layers it joins, not around layers in between.</span>
      </Body>
      <Footer meta={count >= 2 ? `Draws ${pluralize(count - 1, 'connector')}` : 'Nothing to connect yet'}>
        <Button variant="primary" disabled={busy || count < 2} onClick={connect}>
          {count >= 2 ? `Connect ${count} layers` : 'Connect'}
        </Button>
      </Footer>
    </>
  );
}
