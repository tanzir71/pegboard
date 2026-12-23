// Colours, UI side: every colour in use with near-duplicates under the one they resemble.
// Ticking colours opens the bar that replaces, merges or swaps them, with the numbers before anything changes.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Checkbox, Chips, ColorField, Empty, Footer, Icon, IconButton, Notice, Progress, Row, SearchField, Segmented, Select, Slider, Swatch, useSelection, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { client } from '../client';
import { LongList } from '../components/LongList';
import { COLOR_PLACES, groupNear, swapChanges, type ColorChange, type ColorPlace, type ColorTarget, type ColorUse } from '../lib/colors';
import { countOf, dots, formatCount } from '../lib/labels';
import type { ColorLink, ColorPlan, ColorReplaceQuery, ColorScan } from './colors.main';
import type { Scope } from '../sandbox';

const SCOPES: ReadonlyArray<Option<Scope>> = [
  { value: 'selection', label: 'Selection' },
  { value: 'page', label: 'This page' },
  { value: 'file', label: 'Whole file' },
];
const PLACE_LABELS: Record<ColorPlace, string> = { fill: 'Fill', text: 'Text', stroke: 'Stroke', effect: 'Effect', gradient: 'Gradient' };
type Show = 'all' | 'near' | 'plain' | ColorPlace;
type TargetKind = ColorTarget['kind'];
const TARGETS: ReadonlyArray<Option<TargetKind>> = [
  { value: 'color', label: 'Colour' },
  { value: 'style', label: 'Style' },
  { value: 'variable', label: 'Variable' },
];
type Linked = ColorReplaceQuery['linked'];

/** One line of the list: a colour on its own, or one that is close to the colour above it. */
interface Line {
  color: ColorUse;
  near: boolean;
  /** Set on the first colour of a group: the colours close to it. */
  group: ColorUse[];
}

export function Colors() {
  const sel = useSelection();
  const toast = useToast();
  const [scope, setScope] = useStored<Scope>('colors.scope', 'page');
  const [tolerance, setTolerance] = useStored<number>('colors.tolerance', 2);
  const [keepOpacity, setKeepOpacity] = useStored<boolean>('colors.keepOpacity', true);
  const [linkedColor, setLinkedColor] = useStored<Linked>('colors.linked', 'source');
  const [scan, setScan] = useState<ColorScan | null>(null);
  const [scanning, setScanning] = useState(true);
  const [show, setShow] = useState<Show>('all');
  const [query, setQuery] = useState('');
  const [ticked, setTicked] = useState<string[]>([]);
  const [kind, setKind] = useState<TargetKind>('color');
  const [hex, setHex] = useState('#000000');
  const [linkId, setLinkId] = useState('');
  const [instances, setInstances] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [plan, setPlan] = useState<ColorPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | undefined>(undefined);
  const turn = useRef(0);
  const planTurn = useRef(0);
  // Clicking a row selects layers. That must not restart a scan of the selection.
  const ownSelection = useRef(false);

  const rescan = () => {
    const mine = ++turn.current;
    setScanning(true);
    setProgress(undefined);
    return client.call('colors.scan', { scope }).then(
      (next) => {
        if (mine !== turn.current) return;
        setScan(next);
        setScanning(false);
      },
      (err: Error) => {
        if (mine !== turn.current) return;
        setScanning(false);
        toast(err.message, true);
      },
    );
  };
  const clear = () => {
    setTicked([]);
    setSwapping(false);
    setPlan(null);
  };
  useEffect(() => client.on<{ done?: number; total?: number }>('colors.progress', (p) => setProgress(p.total ? (p.done || 0) / p.total : undefined)), []);
  useEffect(() => {
    if (ownSelection.current) {
      ownSelection.current = false;
      return;
    }
    clear();
    rescan();
  }, [scope, scope === 'selection' ? sel : null]);

  const colors = scan ? scan.colors : [];
  const groups = useMemo(() => groupNear(colors, tolerance), [scan, tolerance]);
  const nearCount = groups.reduce((n, g) => n + g.near.length, 0);
  const lines = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    const fits = (c: ColorUse) =>
      (show === 'all' || show === 'near' || (show === 'plain' ? c.linked < c.uses : !!c.places[show])) && (wanted === '' || c.hex.toLowerCase().indexOf(wanted) !== -1 || c.names.some((name) => name.toLowerCase().indexOf(wanted) !== -1));
    const out: Line[] = [];
    // Groups come first: they are what usually needs a decision.
    const ordered = groups.filter((g) => g.near.length > 0).concat(groups.filter((g) => g.near.length === 0));
    for (const g of ordered) {
      if (show === 'near' && g.near.length === 0) continue;
      if (!fits(g.lead) && !g.near.some(fits)) continue;
      out.push({ color: g.lead, near: false, group: g.near });
      for (const c of g.near) out.push({ color: c, near: true, group: [] });
    }
    return out;
  }, [groups, show, query]);

  const linksOf = (which: 'style' | 'variable'): ColorLink[] => (scan ? scan.links.filter((l) => l.kind === which) : []);
  const link = scan && kind !== 'color' ? scan.links.filter((l) => l.kind === kind && l.id === linkId)[0] || null : null;
  const validHex = /^#[0-9a-f]{6}$/i.test(hex);
  const target: ColorTarget | null = kind === 'color' ? (validHex ? { kind: 'color', hex: hex.toUpperCase() } : null) : link ? { kind, id: link.id, hex: link.hex, opacity: link.opacity } : null;
  const picked = ticked.map((h) => colors.filter((c) => c.hex === h)[0]).filter((c): c is ColorUse => !!c);
  const hasLinked = picked.some((c) => c.linked > 0);
  const hasFollowed = picked.some((c) => c.followed > 0);
  const linkedMode: Linked = kind === 'color' || swapping ? linkedColor : linkedColor === 'leave' ? 'leave' : 'replace';
  const changes: ColorChange[] =
    swapping && ticked.length === 2 ? swapChanges(ticked[0], ticked[1]) : target ? ticked.filter((h) => target.kind !== 'color' || h !== target.hex).map((from) => ({ from, to: target })) : [];
  const request: ColorReplaceQuery | null = scan && changes.length > 0 ? { scope: scan.scope, roots: scan.roots, changes, keepOpacity, linked: linkedMode, instances } : null;

  useEffect(() => {
    const mine = ++planTurn.current;
    setPlan(null);
    if (!request) return;
    const timer = setTimeout(() => {
      client.call('colors.plan', request).then(
        (next) => mine === planTurn.current && setPlan(next),
        (err: Error) => mine === planTurn.current && toast(err.message, true),
      );
    }, 200);
    return () => clearTimeout(timer);
  }, [JSON.stringify(request)]);

  const tick = (color: string, on: boolean) => {
    setSwapping(false);
    if (on && ticked.length === 0) {
      // Start from the colour itself, so changing it a little is a nudge and not a search.
      setKind('color');
      setHex(color);
    }
    setTicked(on ? ticked.concat(color) : ticked.filter((h) => h !== color));
  };
  const merge = (line: Line) => {
    setSwapping(false);
    setTicked(line.group.map((c) => c.hex));
    setKind('color');
    setHex(line.color.hex);
  };
  const select = async (color: ColorUse) => {
    if (!scan) return;
    try {
      ownSelection.current = scope === 'selection';
      const done = await client.call('colors.select', { scope: scan.scope, roots: scan.roots, hexes: [color.hex] });
      toast(dots([`Selected ${countOf(done.selected, 'layer')} with ${color.hex}`, done.elsewhere > 0 && `${formatCount(done.elsewhere)} on other pages`]));
    } catch (err) {
      toast((err as Error).message, true);
    }
  };
  const apply = async () => {
    if (!request) return;
    setBusy(true);
    setProgress(undefined);
    try {
      const done = await client.call('colors.replace', request);
      toast(
        dots([
          done.uses > 0 && `Replaced ${countOf(done.uses, 'use')} on ${countOf(done.layers, 'layer')}`,
          done.styles.length > 0 && `${countOf(done.styles.length, 'style')} changed`,
          done.variables.length > 0 && `${countOf(done.variables.length, 'variable')} changed`,
          done.failed > 0 && `${done.failed} could not be changed`,
        ]) || 'Nothing changed',
        done.failed > 0,
      );
      clear();
      await rescan();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const chips: Array<ChipOption<Show>> = [{ value: 'all', label: 'All', count: colors.length }];
  if (nearCount > 0) chips.push({ value: 'near', label: 'Look alike', count: nearCount });
  const plain = colors.filter((c) => c.linked < c.uses).length;
  if (plain > 0 && plain < colors.length) chips.push({ value: 'plain', label: 'No style', count: plain });
  for (const place of COLOR_PLACES) {
    const n = colors.filter((c) => c.places[place]).length;
    if (n > 0) chips.push({ value: place, label: PLACE_LABELS[place], count: n });
  }

  const places = (c: ColorUse) => dots([c.names[0] && (c.names.length > 1 ? `${c.names[0]} +${c.names.length - 1}` : c.names[0]), ...COLOR_PLACES.filter((p) => c.places[p]).map((p) => `${PLACE_LABELS[p]} ${formatCount(c.places[p] || 0)}`)]);
  const notes = plan
    ? [
        plan.styles.length + plan.variables.length > 0 && `Changes ${plan.styles.concat(plan.variables).slice(0, 3).join(', ')}${plan.styles.length + plan.variables.length > 3 ? ` and ${plan.styles.length + plan.variables.length - 3} more` : ''} for the whole file.`,
        plan.loose > 0 && `${countOf(plan.loose, 'use')} can only take the plain colour, not the ${kind === 'variable' ? 'variable' : 'style'}.`,
        plan.linkedLeft > 0 && `${countOf(plan.linkedLeft, 'use')} from a ${linkedMode === 'leave' ? 'style or variable' : 'library'} stay.`,
        plan.inInstances > 0 && `${countOf(plan.inInstances, 'use')} inside instances follow their main component.`,
      ].filter((n): n is string => !!n)
    : [];
  const total = plan ? plan.uses + plan.styles.length + plan.variables.length : 0;
  const linkOptions = (which: 'style' | 'variable') => linksOf(which).map((l) => ({ value: l.id, label: which === 'variable' && l.collection ? `${l.name} · ${l.collection}` : l.name }));

  return (
    <>
      <Body flush>
        <div class="k-pad">
          <Segmented value={scope} options={SCOPES} onChange={setScope} />
          {(scanning || busy) && <Progress value={progress} />}
          {colors.length > 0 && (
            <>
              {colors.length > 1 && <Slider label="Look alike" value={tolerance} min={0} max={10} step={0.5} onInput={setTolerance} />}
              <Chips value={show} options={chips} onChange={setShow} />
              {colors.length > 20 && <SearchField value={query} onInput={setQuery} placeholder="Search a hex or a style" />}
            </>
          )}
        </div>
        {scan && !scanning && colors.length === 0 && (
          <Empty icon="palette" title={scope === 'selection' ? 'No colours in the selection' : 'No colours here'} hint={scope === 'selection' ? 'Select layers with a fill, stroke, text or effect, or look at the whole page.' : 'Fills, strokes, text, effects and gradients are listed.'} />
        )}
        <LongList
          items={lines}
          rowHeight={44}
          render={(line) => {
            const c = line.color;
            return (
              <div key={c.hex} class={line.near ? 'tidy-near' : undefined}>
                <Row
                  lead={<Swatch color={c.hex} size={28} />}
                  title={c.hex}
                  sub={places(c)}
                  hint={`Select the ${countOf(c.layers, 'layer')} with ${c.hex}${c.names.length > 0 ? `. From ${c.names.join(', ')}` : ''}`}
                  checked={ticked.indexOf(c.hex) !== -1}
                  onCheck={(on) => tick(c.hex, on)}
                  onClick={() => select(c)}
                  trail={
                    <>
                      <Badge>{formatCount(c.uses)}</Badge>
                      {line.group.length > 0 && (
                        <Button size="s" title={`Replace ${countOf(line.group.length, 'colour')} below with ${c.hex}`} onClick={() => merge(line)}>
                          Merge {line.group.length}
                        </Button>
                      )}
                    </>
                  }
                />
              </div>
            );
          }}
        />
        {scan && scan.mixedVectors > 0 && (
          <div class="k-pad">
            <Notice>{countOf(scan.mixedVectors, 'vector')} with a separate fill per shape {scan.mixedVectors === 1 ? 'is' : 'are'} not listed.</Notice>
          </div>
        )}
        {ticked.length > 0 && (
          <div class="tidy-dock is-stacked">
            <div class="tidy-dock-head">
              <span class="tidy-fan">
                {ticked.slice(0, 6).map((h) => (
                  <Swatch key={h} color={h} size={20} />
                ))}
              </span>
              <Icon name={swapping ? 'arrow-left-right' : 'arrow-right'} size={14} />
              {swapping ? <span class="k-grow">trade places</span> : target && <Swatch color={target.hex} size={20} />}
              {!swapping && (
                <span class="k-grow">
                  <Segmented value={kind} options={TARGETS} onChange={setKind} />
                </span>
              )}
              <IconButton icon="x" size="s" label="Untick all" onClick={clear} />
            </div>
            {!swapping && kind === 'color' && <ColorField value={hex} onInput={setHex} />}
            {!swapping && kind !== 'color' && linksOf(kind).length > 0 && <Select hint={`The ${kind} to use`} placeholder={`Pick a colour ${kind}`} value={linkId && link ? linkId : ''} options={linkOptions(kind)} onChange={setLinkId} />}
            {!swapping && kind !== 'color' && linksOf(kind).length === 0 && <span class="k-muted">This file has no colour {kind}s yet.</span>}
            {hasLinked && (
              <Select<Linked>
                hint="What happens to colours that come from a style or variable"
                value={linkedMode}
                options={
                  kind === 'color' || swapping
                    ? [
                        { value: 'source', label: 'Change their style or variable too' },
                        { value: 'replace', label: 'Unlink them from their style' },
                        { value: 'leave', label: 'Leave linked colours' },
                      ]
                    : [
                        { value: 'replace', label: 'Relink colours that have a style' },
                        { value: 'leave', label: 'Leave linked colours' },
                      ]
                }
                onChange={(next) => setLinkedColor(next === 'replace' && kind !== 'color' ? 'source' : next)}
              />
            )}
            <div class="k-line">
              {!swapping && (
                <Checkbox checked={keepOpacity} onChange={setKeepOpacity}>
                  Keep opacity
                </Checkbox>
              )}
              {hasFollowed && (
                <Checkbox checked={instances} onChange={setInstances}>
                  Override in instances
                </Checkbox>
              )}
            </div>
            {notes.length > 0 && <span class="k-muted">{notes.join(' ')}</span>}
          </div>
        )}
      </Body>
      <Footer meta={ticked.length > 0 ? (plan ? dots([`${countOf(plan.uses, 'use')} on ${countOf(plan.layers, 'layer')}`, plan.following > 0 && `${formatCount(plan.following)} follow`]) : request ? 'Counting' : 'Pick what to use instead') : scan ? dots([countOf(colors.length, 'colour'), countOf(scan.layers, 'layer'), scope === 'file' && countOf(scan.pages, 'page')]) : 'Reading colours'}>
        {/* Two colours and no other target picked yet: they may be meant to trade places. */}
        {ticked.length === 2 && (swapping || (kind === 'color' && ticked.indexOf(hex) !== -1)) && (
          <Button onClick={() => setSwapping(!swapping)}>{swapping ? 'Replace instead' : 'Swap'}</Button>
        )}
        <Button variant="primary" disabled={busy || !plan || total === 0} onClick={apply}>
          {swapping ? 'Swap' : 'Replace'} {plan && plan.uses > 0 ? formatCount(plan.uses) : ''}
        </Button>
      </Footer>
    </>
  );
}
