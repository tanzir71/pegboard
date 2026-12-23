// Rebind, UI side. Raw values lists the colours and numbers that equal a variable, lets you look at the layers, then
// binds them. Swap (rebind.swap.tsx) changes what is already bound.
import { useEffect, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Footer, IconButton, Notice, Progress, Readout, Row, Segmented, Select, Slider, Swatch, Tabs, useSelection, useStored, useToolStart, useToast, type ChipOption, type Option } from '@ofp/kit';
import { num, pluralize, rgbToHex } from '@ofp/shared';
import { client } from '../client';
import { Dock, DockLine, ValueTile } from '../components/parts';
import type { NumberUse } from '../lib/match';
import type { RebindResult, RebindScan } from './rebind.main';
import { SwapVariables } from './rebind.swap';

type Scope = 'selection' | 'page';
type Kind = 'all' | 'colors' | 'numbers';
type Side = 'raw' | 'swap';

const SIDES: ReadonlyArray<Option<Side>> = [
  { value: 'raw', label: 'Raw values' },
  { value: 'swap', label: 'Swap' },
];

const SCOPES: ReadonlyArray<Option<Scope>> = [
  { value: 'page', label: 'Page' },
  { value: 'selection', label: 'Selection' },
];
const USE: Record<NumberUse, string> = { radius: 'Corner radius', gap: 'Item spacing', padding: 'Padding' };
const ALL = '__all';

export function Rebind() {
  const start = useToolStart();
  const [stored, setStored, ready] = useStored<Side>('rebind.side', 'raw');
  // Another tool can open this one on a side. A click on a tab after that wins.
  const [sent, setSent] = useState(start === 'swap');
  const side = sent ? 'swap' : stored;
  return (
    <>
      <Tabs
        value={side}
        tabs={SIDES}
        onChange={(next) => {
          setSent(false);
          setStored(next);
        }}
      />
      {(ready || sent) && (side === 'swap' ? <SwapVariables /> : <RawValues />)}
    </>
  );
}

function RawValues() {
  const toast = useToast();
  const selection = useSelection();
  const [scope, setScope] = useState<Scope>(selection.count > 0 ? 'selection' : 'page');
  const [collectionId, setCollectionId] = useState(ALL);
  const [tolerance, setTolerance] = useState(0);
  const [kind, setKind] = useState<Kind>('all');
  const [scan, setScan] = useState<RebindScan | null>(null);
  const [skipped, setSkipped] = useState<ReadonlyArray<string>>([]);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scanned, setScanned] = useState(0);
  const [progress, setProgress] = useState(-1);
  const [result, setResult] = useState<RebindResult | null>(null);

  const runScan = (nextScope: Scope = scope, nextCollection: string = collectionId) => {
    setBusy(true);
    setStale(false);
    setScanned(0);
    return client
      .call('rebind.scan', { scope: nextScope, tolerance, collectionId: nextCollection === ALL ? null : nextCollection })
      .then(setScan, (err: Error) => toast(err.message, true))
      .then(() => setBusy(false));
  };

  useEffect(() => {
    runScan();
    return client.on<{ scanned?: number; done?: number; total?: number }>('rebind.progress', (p) => {
      if (p.scanned !== undefined) setScanned(p.scanned);
      if (p.done !== undefined && p.total) setProgress(p.done / p.total);
    });
  }, []);

  // A new tolerance needs a new scan. Wait for the slider to rest, and for any scan that is still running.
  useEffect(() => {
    if (!stale || busy) return undefined;
    const timer = setTimeout(() => runScan(), 350);
    return () => clearTimeout(timer);
  }, [stale, busy, tolerance]);

  const colors = scan ? scan.colors : [];
  const numbers = scan ? scan.numbers : [];
  const picked = [...colors, ...numbers].filter((r) => !skipped.includes(r.key));
  const values = picked.reduce((sum, r) => sum + r.uses, 0);
  const found = [...colors, ...numbers].reduce((sum, r) => sum + r.uses, 0);
  const alike = [...colors, ...numbers].filter((r) => r.alike > 0).length;
  const collections: Array<Option<string>> = [{ value: ALL, label: 'All collections' }].concat(scan ? scan.collections.map((c) => ({ value: c.id, label: `${c.name} · ${c.count}` })) : []);
  const kinds: ReadonlyArray<ChipOption<Kind>> = [
    { value: 'all', label: 'All', count: colors.length + numbers.length },
    { value: 'colors', label: 'Colours', count: colors.length },
    { value: 'numbers', label: 'Numbers', count: numbers.length },
  ];
  const nothingToMatch = scan !== null && scan.candidates.colors + scan.candidates.numbers === 0;
  const check = (key: string) => (on: boolean) => setSkipped(on ? skipped.filter((k) => k !== key) : skipped.concat(key));

  const focus = (key: string) => {
    client.call('rebind.focus', { key }).then(
      (count) => toast(`Selected ${pluralize(count, 'layer')}`),
      (err: Error) => toast(err.message, true),
    );
  };

  const bind = () => {
    if (busy || picked.length === 0) return;
    setBusy(true);
    setProgress(0);
    client
      .call('rebind.bind', { keys: picked.map((r) => r.key) })
      .then(
        (done) => {
          setResult(done);
          toast(`Bound ${done.paints + done.numbers} values on ${pluralize(done.layers, 'layer')}`);
        },
        (err: Error) => toast(err.message, true),
      )
      .then(() => {
        setProgress(-1);
        return runScan();
      });
  };

  return (
    <>
      <Body>
        <Readout value={scan ? found.toLocaleString('en') : '–'} caption="raw values equal a variable">
          <div class="k-line">
            <Segmented
              value={scope}
              options={SCOPES}
              onChange={(next) => {
                setScope(next);
                setResult(null);
                runScan(next);
              }}
            />
            <IconButton icon="refresh" label="Scan again" disabled={busy} onClick={() => runScan()} />
          </div>
        </Readout>
        {(progress >= 0 || (busy && !scan)) && <Progress value={progress >= 0 ? progress : undefined} />}
        {result && (
          <Notice>
            Bound {pluralize(result.paints, 'fill or stroke', 'fills and strokes')} and {pluralize(result.numbers, 'number')} on {pluralize(result.layers, 'layer')}.
            {result.stale > 0 ? ` ${result.stale} changed since the scan and were left alone.` : ''}
            {result.missingFonts > 0 ? ` ${result.missingFonts} on text with a missing font were skipped.` : ''}
            {result.failed > 0 ? ` ${result.failed} could not be bound.` : ''}
          </Notice>
        )}
        {nothingToMatch && <Empty icon="link" title="No variables to match against" hint="Rebind compares layers with the file's own colour and number variables. Create some, or pick another collection." />}
        {scan && !nothingToMatch && found === 0 && <Empty icon="circle-check" title="Nothing left to rebind" hint="Every solid fill, stroke, radius and spacing value here is bound, comes from a style, or has no variable with the same value." />}
        {found > 0 && (
          <>
            <Chips value={kind} options={kinds} onChange={setKind} />
            <div>
              {kind !== 'numbers' &&
                colors.map((r) => (
                  <Row
                    key={r.key}
                    checked={!skipped.includes(r.key)}
                    onCheck={check(r.key)}
                    onClick={() => focus(r.key)}
                    hint={`Select the layers. ${r.collection} / ${r.name}`}
                    lead={<Swatch color={rgbToHex(r.color)} size={28} />}
                    title={r.name}
                    sub={`${rgbToHex(r.color)} · ${pluralize(r.layers, 'layer')}`}
                    trail={r.exact ? <span class="k-muted">{r.uses}</span> : <Badge kind="warn">Near match</Badge>}
                  />
                ))}
              {kind !== 'colors' &&
                numbers.map((r) => (
                  <Row
                    key={r.key}
                    checked={!skipped.includes(r.key)}
                    onCheck={check(r.key)}
                    onClick={() => focus(r.key)}
                    hint={`Select the layers. ${r.collection} / ${r.name}`}
                    lead={<ValueTile>{num(r.value, 1)}</ValueTile>}
                    title={r.name}
                    sub={`${USE[r.use]} · ${pluralize(r.layers, 'layer')}`}
                    trail={<span class="k-muted">{r.uses}</span>}
                  />
                ))}
            </div>
          </>
        )}
        {scan && (found > 0 || scan.faded > 0) && (
          <Notice>
            {scan.insideInstances > 0 ? `${pluralize(scan.insideInstances, 'layer')} in instances also ${scan.insideInstances === 1 ? 'matches' : 'match'}. Bind the main component and ${scan.insideInstances === 1 ? 'it follows' : 'they follow'}. ` : ''}
            {scan.mixedText > 0 ? `${pluralize(scan.mixedText, 'text layer')} with mixed colours ${scan.mixedText === 1 ? 'was' : 'were'} not read. ` : ''}
            {scan.faded > 0 ? `${pluralize(scan.faded, 'colour')} left alone: ${scan.faded === 1 ? 'it has' : 'they have'} an opacity that no matching variable has. ` : ''}
            {alike > 0 ? `${pluralize(alike, 'row')} ${alike === 1 ? 'fits' : 'fit'} more than one variable, and the one with the narrowest scope is used. ` : ''}
            Values are compared with each collection's default mode.
          </Notice>
        )}
      </Body>
      <Dock>
        <DockLine>
          <Select
            hint="Which variables to compare with"
            value={collectionId}
            options={collections}
            onChange={(next) => {
              setCollectionId(next);
              setResult(null);
              runScan(scope, next);
            }}
          />
        </DockLine>
        <DockLine>
          <Slider
            label="Tolerance"
            value={tolerance}
            min={0}
            max={16}
            onInput={(next) => {
              setTolerance(next);
              setStale(true);
            }}
          />
        </DockLine>
      </Dock>
      <Footer meta={busy && progress < 0 ? `Scanning · ${scanned} layers` : scan ? `${scan.scanned.toLocaleString('en')} layers scanned` : ''}>
        <Button variant="primary" disabled={busy || stale || picked.length === 0} onClick={bind}>
          {picked.length === 0 ? 'Bind' : `Bind ${values}`}
        </Button>
      </Footer>
    </>
  );
}
