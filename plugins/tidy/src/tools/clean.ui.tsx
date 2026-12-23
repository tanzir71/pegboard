// Clean, UI side: one row per kind of clutter with how many were found, the total as the headline, one click to clean.
// Opening a row lists the layers behind the count. The second tab puts the layer list itself in order.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Checkbox, Footer, IconButton, IconTile, ListRow, Notice, Progress, Readout, Row, SectionHeader, Segmented, Tabs, useSelection, useStored, useToast, type IconName, type Option } from '@ofp/kit';
import { client } from '../client';
import { LayerOrder } from '../components/LayerOrder';
import { LayerTile } from '../components/LayerTile';
import { LongList } from '../components/LongList';
import { CLEAN_KINDS, CLEAN_LABELS, skipKey, type CleanKept, type CleanKind } from '../lib/clean';
import { countOf, dots, formatCount } from '../lib/labels';
import type { CleanDone, CleanFinding, CleanScan, CleanScope } from './clean.main';

const SCOPES: ReadonlyArray<Option<CleanScope>> = [
  { value: 'page', label: 'Page' },
  { value: 'selection', label: 'Selection' },
];
type View = 'clean' | 'order';
const VIEWS: ReadonlyArray<Option<View>> = [
  { value: 'clean', label: 'Clean up' },
  { value: 'order', label: 'Layer order' },
];
// Deleting what cannot be seen and tidying structure are on by default. The rest is opt-in: locks and guides are
// usually deliberate, transparent layers are often prototype hotspots, and a broken image marks a spot to fill.
export const DEFAULT_CLEAN_KINDS: CleanKind[] = ['hidden', 'empty', 'single', 'stray', 'paints', 'twins', 'fraction'];
const ICONS: Record<CleanKind, IconName> = {
  hidden: 'eye-off',
  empty: 'frame',
  single: 'ungroup',
  stray: 'target',
  paints: 'droplet',
  twins: 'layers2',
  fraction: 'ruler',
  images: 'image',
  locked: 'lock',
  zero: 'contrast',
  guides: 'axis-3d',
};
const DELETES: Partial<Record<CleanKind, boolean>> = { hidden: true, empty: true, stray: true, zero: true };

/** What a rule does, and what it leaves alone in this file. */
function about(kind: CleanKind, kept: CleanKept): string {
  const action = CLEAN_LABELS[kind].action;
  switch (kind) {
    case 'hidden':
      return dots([action, kept.hiddenDefinitions > 0 && `keeps ${formatCount(kept.hiddenDefinitions)} in components`, !!kept.switched && `${formatCount(kept.switched)} on a variable`]);
    case 'empty':
      return dots([action, kept.spacers > 0 && `keeps ${countOf(kept.spacers, 'spacer')}`, kept.emptyDefinitions > 0 && `${formatCount(kept.emptyDefinitions)} in components`]);
    case 'single':
      return dots([action, kept.groups > 0 && `keeps ${formatCount(kept.groups)} with an effect or mask`]);
    case 'paints':
      return dots([action, kept.styledPaints > 0 && `keeps ${formatCount(kept.styledPaints)} from styles`]);
    case 'fraction':
      return dots([action, 'not vectors or auto layout']);
    case 'stray':
      return dots([action, !!kept.placed && `keeps ${formatCount(kept.placed)} in auto layout`]);
    case 'twins':
      return dots([action, kept.stackedPaints ? `keeps ${formatCount(kept.stackedPaints)} see-through` : 'the look stays']);
    case 'images':
    case 'guides':
    case 'locked':
      return action;
    case 'zero':
      return dots([action, kept.zeroDefinitions > 0 && `keeps ${formatCount(kept.zeroDefinitions)} in components`]);
  }
}

const FINDING_SHORT: Partial<Record<CleanKind, string>> = { images: 'Fills whose picture is missing from the file.' };

export function Clean() {
  const [view, setView] = useStored<View>('clean.view', 'clean');
  return (
    <>
      <Tabs value={view} tabs={VIEWS} onChange={setView} />
      {view === 'clean' ? <Checklist /> : <LayerOrder />}
    </>
  );
}

function Checklist() {
  const sel = useSelection();
  const toast = useToast();
  const [scope, setScope] = useStored<CleanScope>('clean.scope', 'page');
  const [kinds, setKinds] = useStored<CleanKind[]>('clean.kinds', DEFAULT_CLEAN_KINDS);
  const [scan, setScan] = useState<CleanScan | null>(null);
  const [done, setDone] = useState<CleanDone | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // Findings left out one by one, and the rule whose findings are open.
  const [skip, setSkip] = useState<Record<string, true>>({});
  const [open, setOpen] = useState<CleanKind | null>(null);
  const [findings, setFindings] = useState<CleanFinding[] | null>(null);
  const sequence = useRef(0);

  const rescan = (next: CleanScope) => {
    const mine = ++sequence.current;
    setScanning(true);
    return client.call('clean.scan', { scope: next }).then(
      (result) => {
        if (mine !== sequence.current) return;
        setScan(result);
        setScanning(false);
      },
      (err: Error) => {
        if (mine !== sequence.current) return;
        setScanning(false);
        toast(err.message, true);
      },
    );
  };

  useEffect(
    () =>
      client.on<{ done?: number; total?: number }>('clean.progress', (p) => {
        if (p.done !== undefined && p.total !== undefined) setProgress({ done: p.done, total: p.total });
      }),
    [],
  );

  // The page is scanned once per scope; a selection scope follows the selection.
  useEffect(() => {
    setSkip({});
    setOpen(null);
    rescan(scope);
  }, [scope, scope === 'selection' ? sel : null]);

  const look = (kind: CleanKind) => {
    setOpen(kind);
    setFindings(null);
    client.call('clean.list', { scope, kind }).then(setFindings, (err: Error) => {
      setOpen(null);
      toast(err.message, true);
    });
  };
  const leftOut = (kind: CleanKind) => Object.keys(skip).filter((key) => key.indexOf(`${kind} `) === 0).length;
  const countFor = (kind: CleanKind) => (scan ? Math.max(0, scan.counts[kind] - leftOut(kind)) : 0);

  const ticked = CLEAN_KINDS.filter((kind) => kinds.indexOf(kind) !== -1);
  const pending = scan ? ticked.reduce((n, kind) => n + countFor(kind), 0) : 0;
  const deletes = scan ? ticked.some((kind) => DELETES[kind] && countFor(kind) > 0) : false;
  const toggle = (kind: CleanKind, on: boolean) => setKinds(on ? kinds.filter((k) => k !== kind).concat(kind) : kinds.filter((k) => k !== kind));

  const select = async (kind: CleanKind) => {
    try {
      const result = await client.call('clean.select', { scope, kind, skip: Object.keys(skip) });
      toast(result.selected > 0 ? `Selected ${countOf(result.selected, 'layer')}` : 'Nothing to select');
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const apply = async () => {
    setBusy(true);
    setProgress(null);
    try {
      const result = await client.call('clean.apply', { scope, kinds: ticked, skip: Object.keys(skip) });
      setDone(result);
      setSkip({});
      setOpen(null);
      toast(result.lines.length > 0 ? 'Cleaned. One undo brings it all back.' : 'Nothing needed cleaning', result.failed > 0);
      await rescan(scope);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const where = scope === 'page' ? 'on this page' : 'in the selection';
  let caption = `${pending === 1 ? 'thing' : 'things'} to clean ${where}`;
  if (!scan) caption = `Looking ${where}`;
  else if (scope === 'selection' && scan.scanned === 0) caption = 'Select layers or frames to clean';
  else if (pending === 0) caption = ticked.length === 0 ? 'Tick what to clean' : `Nothing to clean ${where}`;

  if (open) {
    const kind = open;
    const total = findings ? findings.length : 0;
    const out = leftOut(kind);
    const setAll = (on: boolean) => {
      const next = { ...skip };
      for (const f of findings || []) {
        if (on) delete next[skipKey(kind, f.id)];
        else next[skipKey(kind, f.id)] = true;
      }
      setSkip(next);
    };
    return (
      <>
        <Body flush>
          <div class="k-pad">
            <div class="k-line">
              <IconButton icon="arrow-left" label="Back to the list" onClick={() => setOpen(null)} />
              <span class="k-heading k-grow k-clip">{CLEAN_LABELS[kind].title}</span>
              {total > 1 && (
                <Checkbox checked={out < total} onChange={setAll}>
                  All
                </Checkbox>
              )}
            </div>
            {!findings && <Progress />}
            {FINDING_SHORT[kind] && <Notice>{FINDING_SHORT[kind]}</Notice>}
          </div>
          {findings && (
            <LongList
              items={findings}
              rowHeight={44}
              render={(f) => {
                const key = skipKey(kind, f.id);
                return (
                  <Row
                    key={f.id}
                    lead={<LayerTile type={f.type} />}
                    title={f.name}
                    sub={dots([f.detail, f.path])}
                    hint={f.path}
                    checked={!skip[key]}
                    onCheck={(on) => {
                      const next = { ...skip };
                      if (on) delete next[key];
                      else next[key] = true;
                      setSkip(next);
                    }}
                    // Selecting would change the scope when the scope is the selection, so there it is only shown.
                    onClick={f.type === 'PAGE' ? undefined : () => (scope === 'page' ? client.call('tidy.focus', { ids: [f.id] }) : client.call('tidy.show', { id: f.id })).catch(() => undefined)}
                  />
                );
              }}
            />
          )}
        </Body>
        <Footer meta={findings ? `${formatCount(total - out)} of ${formatCount(total)} ticked` : 'Listing layers'}>
          <Button
            variant="primary"
            onClick={() => {
              if (total - out > 0) toggle(kind, true);
              setOpen(null);
            }}
          >
            Done
          </Button>
        </Footer>
      </>
    );
  }

  return (
    <>
      <Body flush>
        <div class="k-pad">
          <Readout value={formatCount(pending)} caption={caption}>
            <div class="k-line">
              <Segmented value={scope} options={SCOPES} onChange={setScope} />
              <IconButton icon="refresh" label="Scan again" disabled={busy || scanning} onClick={() => rescan(scope)} />
            </div>
          </Readout>
          {(busy || (scanning && !scan)) && <Progress value={busy && progress && progress.total > 0 ? progress.done / progress.total : undefined} />}
        </div>

        {CLEAN_KINDS.map((kind) => {
          const found = countFor(kind);
          const all = scan ? scan.counts[kind] : 0;
          const on = kinds.indexOf(kind) !== -1;
          const sub = scan ? about(kind, scan.kept) : CLEAN_LABELS[kind].action;
          return (
            <Row
              key={kind}
              lead={<IconTile icon={ICONS[kind]} tone={DELETES[kind] ? 'danger' : 'neutral'} />}
              title={CLEAN_LABELS[kind].title}
              sub={sub}
              hint={sub}
              checked={on}
              onCheck={(next) => toggle(kind, next)}
              onClick={all > 0 && !busy ? () => look(kind) : undefined}
              trail={
                <>
                  <Badge kind={found > 0 && on ? 'info' : 'neutral'}>{formatCount(found)}</Badge>
                  {/* Selecting would change the scope when the scope is the selection, so it is offered for the page only. */}
                  {scope === 'page' && kind !== 'guides' && <IconButton icon="pointer" size="s" label="Select these layers on the canvas" disabled={busy || found === 0} onClick={() => select(kind)} />}
                </>
              }
            />
          );
        })}

        <div class="k-pad">
          {scan && scan.instances > 0 && <Notice>{countOf(scan.instances, 'instance')} are left closed. Clean their main components where those live.</Notice>}
          {scan && !!scan.uncheckedImages && <Notice>{countOf(scan.uncheckedImages, 'image')} did not load in time and count as fine. Scan again to check them.</Notice>}
          {scan && scan.insideInstance > 0 && <Notice>{countOf(scan.insideInstance, 'selected layer')} skipped: they sit inside an instance.</Notice>}
          {done && (
            <div>
              <SectionHeader title="Last clean" meta={done.failed > 0 ? `${done.failed} failed` : ''} />
              {done.lines.length === 0 && <ListRow kind="info" label="Nothing needed cleaning" />}
              {done.lines.map((line) => (
                <ListRow key={line} kind="pass" label={line} />
              ))}
              {done.failed > 0 && <ListRow kind="warn" label={`${countOf(done.failed, 'change')} refused by Figma`} />}
            </div>
          )}
        </div>
      </Body>
      <Footer meta={deletes ? 'Deletes layers. One undo brings them back.' : 'One undo brings it all back'}>
        <Button variant={deletes ? 'danger' : 'primary'} disabled={busy || scanning || pending === 0} onClick={apply}>
          Clean {pending > 0 ? formatCount(pending) : ''}
        </Button>
      </Footer>
    </>
  );
}
