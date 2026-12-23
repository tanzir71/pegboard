// Specs, UI side. Sheet writes a component up beside it; Redlines draws sizes and spacing over a frame, shown first
// on a small drawing of it.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Empty, Footer, Notice, Progress, PropertyRow, Segmented, Tabs, Toggle, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { LayerCard, sizeText } from '../components/parts';
import { SpecStage } from '../components/SpecStage';
import { InkPicker, SheetPanel } from '../components/SheetPanel';
import { blankNode, type SnapNode } from '../lib/snapshot';
import { SPEC_COLOURS, collectColours, collectTextStyles, normalizeHex, planSpecs, type SpecStatus } from '../lib/specs';
import type { SpecsDrawParams, SpecsDrawResult } from './specs.main';

const DEFAULTS: SpecsDrawParams = { size: true, spacing: true, depth: 1, callouts: false, colour: SPEC_COLOURS[0].hex };
const DEPTHS: ReadonlyArray<Option<string>> = [
  { value: '1', label: 'This frame' },
  { value: '2', label: '2 levels' },
  { value: '3', label: '3 levels' },
];

interface Target {
  status: SpecStatus;
  /** The layers of the frame, for the drawing. A bare box when a Specs group is selected instead of its frame. */
  root: SnapNode;
}

type Tab = 'sheet' | 'redlines';
const TABS: ReadonlyArray<Option<Tab>> = [
  { value: 'sheet', label: 'Sheet' },
  { value: 'redlines', label: 'Redlines' },
];

export function Specs() {
  const [tab, setTab] = useStored<Tab>('specs.tab', 'sheet');
  return (
    <>
      <Tabs value={tab} tabs={TABS} onChange={setTab} />
      {tab === 'sheet' ? <SheetPanel /> : <Redlines />}
    </>
  );
}

function Redlines() {
  const toast = useToast();
  const selection = useSelection();
  const [options, setOptions] = useStored<SpecsDrawParams>('specs.options', DEFAULTS);
  const [target, setTarget] = useState<Target | null>(null);
  const [last, setLast] = useState<SpecsDrawResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.all([client.call('specs.status'), client.call('code.read')]).then(
      ([status, read]) => {
        if (!alive) return;
        const root = read.snapshot ? read.snapshot.root : null;
        // code.read gives the selected layer, which is the frame to mark unless its Specs group is what is selected.
        const same = root !== null && status.kind === 'frame' && root.name === status.name;
        setTarget({ status, root: root && same ? root : blankNode({ name: status.name, width: status.width, height: status.height }) });
      },
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [selection, tick]);
  useEffect(() => setLast(null), [selection]);

  const root = target ? target.root : null;
  const plan = useMemo(() => (root ? planSpecs(root, options) : null), [root, options.size, options.spacing, options.depth]);
  const callouts = useMemo(() => (root ? { textStyles: collectTextStyles(root), colours: collectColours(root) } : null), [root]);
  const patch = (next: Partial<SpecsDrawParams>) => setOptions({ ...options, ...next });

  if (!target || !root || !plan || !callouts) {
    return (
      <Body>
        <Progress />
      </Body>
    );
  }
  const { status } = target;
  if (status.kind === 'none') {
    return (
      <Body>
        <Empty icon="ruler" title="Select a frame" hint="Its sizes and spacing are drawn over and around it, in one group named Specs." />
      </Body>
    );
  }

  const colour = normalizeHex(options.colour);
  const ready = status.reason === '';
  const known = root.id !== '';
  const nothingOn = !options.size && !options.spacing && !options.callouts;

  const draw = () => {
    if (!colour) return;
    setBusy(true);
    client.call('specs.draw', { ...options, colour }).then(
      (result) => {
        setBusy(false);
        setLast(result);
        setTick(tick + 1);
        toast(`${result.replaced ? 'Replaced' : 'Drew'} specs for ${result.name}`);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };
  const remove = () => {
    client.call('specs.remove', { all: false }).then(
      (result) => {
        setLast(null);
        setTick(tick + 1);
        toast(result.removed > 0 ? `Removed ${pluralize(result.removed, 'Specs group')}` : 'No specs to remove for this selection', result.removed === 0);
      },
      (err: Error) => toast(err.message, true),
    );
  };

  if (!ready) {
    return (
      <>
        <Body>
          <Empty icon="frame" title={status.name || 'This layer cannot be marked'} hint={status.reason} />
        </Body>
        <Footer>
          {status.hasSpecs && (
            <Button disabled={busy} onClick={remove}>
              Remove
            </Button>
          )}
        </Footer>
      </>
    );
  }

  const marks: string[] = [];
  if (options.spacing && known) marks.push(pluralize(plan.bands.length, 'spacing mark'));
  if (options.callouts && known) marks.push(pluralize(callouts.textStyles.length + callouts.colours.length, 'callout'));
  const meta = nothingOn ? 'Nothing to draw' : marks.length > 0 ? marks.join(' · ') : options.size ? 'Width and height' : 'One group named Specs';

  const notes: string[] = [];
  if (options.spacing && !status.autoLayout) notes.push('This frame has no auto-layout, so only auto-layout frames inside it get padding and gap marks.');
  const rotated = last ? last.rotated : plan.rotated;
  if (options.spacing && rotated > 0) notes.push(`${pluralize(rotated, 'rotated frame')} inside ${rotated === 1 ? 'is' : 'are'} skipped.`);
  if (last ? last.truncated : plan.truncated) notes.push('There is more spacing than can be drawn at once, so some marks are left out. Try fewer levels.');

  return (
    <>
      <Body>
        <LayerCard type={known ? root.type : ''} name={status.name} sub={`${sizeText(status.width, status.height)} · ${status.hasSpecs ? 'already has specs' : status.autoLayout ? 'auto-layout' : 'no auto-layout'}`} />
        <SpecStage root={root} plan={plan} size={options.size} colour={colour || SPEC_COLOURS[0].hex} callouts={options.callouts ? callouts : null} />
        <div>
          <Toggle label="Width and height" checked={options.size} onChange={(size) => patch({ size })} />
          <Toggle label="Padding and gaps" checked={options.spacing} onChange={(spacing) => patch({ spacing })} />
          <Toggle label="Text styles and colours, listed beside it" checked={options.callouts} onChange={(on) => patch({ callouts: on })} />
          <PropertyRow label="Depth">
            <Segmented value={String(options.depth)} options={DEPTHS} onChange={(depth) => patch({ depth: Number(depth) })} />
          </PropertyRow>
          <PropertyRow label="Colour">
            <InkPicker value={options.colour} onChange={(value) => patch({ colour: value })} />
          </PropertyRow>
        </div>
        {!colour && <Notice kind="warn">Type a hex colour, such as {SPEC_COLOURS[0].hex}.</Notice>}
        {notes.length > 0 && <Notice>{notes.join(' ')}</Notice>}
      </Body>
      <Footer meta={meta}>
        <Button disabled={!status.hasSpecs || busy} onClick={remove}>
          Remove
        </Button>
        <Button variant="primary" disabled={!colour || nothingOn || busy} title={status.hasSpecs ? 'Replaces the specs this frame has' : undefined} onClick={draw}>
          {status.hasSpecs ? 'Redraw specs' : 'Draw specs'}
        </Button>
      </Footer>
    </>
  );
}
