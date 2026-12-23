// Charts, UI side: the live chart stays on top, over the type, the data and the style. Selecting a chart that is
// already on the canvas loads it here, and the blue button then draws it again in its own frame.
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, Footer, IconButton, Notice, Stage, Tabs, copyText, safeName, saveFile, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { ChartData } from '../components/ChartData';
import { ChartStyle } from '../components/ChartStyle';
import { ChartTypes } from '../components/ChartTypes';
import { layoutChart } from '../lib/charts/layout';
import { previewScene } from '../lib/charts/preview';
import { isSample, sampleFor } from '../lib/charts/samples';
import { changeType, fromOld, optionsOf, readState, replaceTable, setOptions, startState, writeSaved, type ChartState, type OldOptions } from '../lib/charts/state';
import { sceneSvg } from '../lib/charts/svg';
import { fluidSvg } from '../lib/previews';
import type { PlacedChart } from './charts.main';
import './charts.css';

type Tab = 'type' | 'data' | 'style';
const TABS: ReadonlyArray<Option<Tab>> = [
  { value: 'type', label: 'Type' },
  { value: 'data', label: 'Data' },
  { value: 'style', label: 'Style' },
];

const STAGE = 208;
/** The room for a chart inside the stage. */
const ROOM = { w: 312, h: STAGE - 24 };

/** A placed chart as it opens in the panel: what was saved on it, at the size its frame has now. */
function fromPlaced(placed: PlacedChart): ChartState | null {
  const state = readState(placed.saved);
  return state && setOptions(state, { width: placed.width, height: placed.height });
}

export function Charts() {
  const toast = useToast();
  const selection = useSelection();
  const [stored, setStored, ready] = useStored<ChartState | null>('charts.state', null);
  // What the first version of this tool remembered, for the first time this one opens.
  const [oldOptions, , readyOptions] = useStored<OldOptions | null>('charts.options', null);
  const [oldCsv, , readyCsv] = useStored<string | null>('charts.csv', null);
  const first = useMemo(() => startState(), []);
  const draft = useMemo(() => readState(stored) || (ready && readyOptions && readyCsv && fromOld(oldOptions, oldCsv)) || first, [stored, ready, readyOptions, readyCsv]);

  const [placed, setPlaced] = useState<PlacedChart | null>(null);
  /** Changes to placed charts that are not on the canvas yet, by layer id. */
  const [pending, setPending] = useState<Record<string, ChartState>>({});
  /** The chart that was inserted from the draft. Changes to it go on into the draft. */
  const born = useRef('');
  const [tab, setTab] = useState<Tab>('type');
  const [busy, setBusy] = useState(false);

  const open = useMemo(() => (placed ? fromPlaced(placed) : null), [placed]);
  const editing = placed !== null && open !== null;
  const state = (placed && open && pending[placed.id]) || open || draft;

  const change = (next: ChartState) => {
    if (placed && open) {
      setPending({ ...pending, [placed.id]: next });
      if (placed.id === born.current) setStored(next);
    } else setStored(next);
  };

  // Which answer is the latest, when the selection changes faster than the canvas replies.
  const asked = useRef(0);
  const seen = useRef<PlacedChart | null>(null);
  const look = useCallback(() => {
    const turn = ++asked.current;
    client.call('charts.selected').then(
      (found) => {
        if (turn !== asked.current) return;
        const last = seen.current;
        seen.current = found;
        setPlaced(found);
        // The frame was resized since: the changes waiting here follow it to its new size.
        if (found && last && last.id === found.id && (last.width !== found.width || last.height !== found.height)) {
          setPending((all) => (all[found.id] ? { ...all, [found.id]: setOptions(all[found.id], { width: found.width, height: found.height }) } : all));
        }
      },
      () => undefined,
    );
  }, []);
  useEffect(look, [selection]);

  const options = optionsOf(state);
  const scene = useMemo(() => layoutChart({ type: state.type, table: state.table, roles: state.roles, options }), [state]);
  const empty = scene.groups.length === 0;
  const svg = useMemo(() => (empty ? '' : fluidSvg(sceneSvg(previewScene(state, scene, ROOM)), ROOM.h)), [state, empty]);

  const run = (update: boolean) => {
    setBusy(true);
    const links = options.palette.kind === 'own' ? options.palette.links : undefined;
    const job: Promise<string> =
      update && placed
        ? client.call('charts.update', { id: placed.id, scene, saved: writeSaved(state), links }).then((res) => {
            setPending((all) => {
              const rest = { ...all };
              delete rest[placed.id];
              return rest;
            });
            look();
            return `Updated ${placed.name}, ${pluralize(res.layers, 'layer')}`;
          })
        : client.call('charts.draw', { scene, saved: writeSaved(state), links }).then((res) => {
            born.current = res.id;
            setStored(state);
            return `Inserted the chart as ${pluralize(res.layers, 'layer')}`;
          });
    job.then(
      (message) => {
        setBusy(false);
        toast(message);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };
  const locked = placed !== null && placed.locked;
  const canUpdate = editing && !locked;

  return (
    <div class="chart-panel" onMouseEnter={() => placed && look()}>
      <div class="chart-top">
        <div class={options.background ? 'draw-stage' : `draw-stage draw-chart is-${options.theme}`}>
          <Stage svg={empty ? undefined : svg} height={STAGE}>
            {empty && (
              <div class="draw-hint">
                <span>{scene.notes[0] || 'There is nothing to draw yet.'}</span>
                {isSample(state.table) ? (
                  <Button size="s" onClick={() => change(replaceTable(state, sampleFor(state.type)))}>
                    Use sample data
                  </Button>
                ) : (
                  tab !== 'data' && (
                    <Button size="s" onClick={() => setTab('data')}>
                      Open the data
                    </Button>
                  )
                )}
              </div>
            )}
          </Stage>
        </div>
      </div>
      <div class="chart-bar">
        <Tabs value={tab} tabs={TABS} onChange={setTab} />
        <IconButton icon="copy" label="Copy as SVG" disabled={empty} onClick={() => toast(copyText(sceneSvg(scene)) ? 'Copied the chart as SVG' : 'Could not reach the clipboard', false)} />
        <IconButton
          icon="download"
          label="Save as an SVG file"
          disabled={empty}
          onClick={() => {
            saveFile(`${safeName(scene.name)}.svg`, sceneSvg(scene), 'image/svg+xml');
            toast('Saved the chart as SVG');
          }}
        />
      </div>
      <Body key={tab}>
        {editing && locked && <Notice>This chart is part of an instance. Open its main component to change it, or insert a new one from here.</Notice>}
        {canUpdate && placed.edited && <Notice kind="warn">Layers in this chart were changed by hand. Updating draws them again.</Notice>}
        {!empty &&
          scene.notes.map((line) => (
            <Notice key={line} kind="warn">
              {line}
            </Notice>
          ))}
        {tab === 'type' &&
          <ChartTypes value={state.type} onPick={(type) => change(changeType(state, type))} />}
        {tab === 'data' && <ChartData key={placed ? placed.id : ''} state={state} onChange={change} />}
        {tab === 'style' && <ChartStyle state={state} onChange={change} />}
        {tab !== 'type' && scene.hints.map((line) => <span key={line} class="k-muted">{line}</span>)}
      </Body>
      <Footer meta={empty ? 'No data' : canUpdate ? placed.name : `${scene.count} · ${Math.round(options.width)} × ${Math.round(options.height)}`}>
        {canUpdate && (
          <Button disabled={empty || busy} onClick={() => run(false)}>
            Insert new
          </Button>
        )}
        <Button variant="primary" disabled={empty || busy} onClick={() => run(canUpdate)}>
          {canUpdate ? 'Update chart' : 'Insert chart'}
        </Button>
      </Footer>
    </div>
  );
}
