// Fonts, UI side: every family in use, shown by words from the file set in it. Picking a family, or one of its weights,
// opens the replacement: what maps to what, and every layer it would change.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Checkbox, Chip, Chips, Empty, Footer, Icon, IconButton, Notice, Progress, PropertyRow, Row, SearchField, SectionHeader, Segmented, Select, useSelection, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { client } from '../client';
import { FontSample, browserHas, fontCss } from '../components/FontSample';
import { LongList } from '../components/LongList';
import { MiniField } from '../components/MiniField';
import { buildPairs, byAttention, mapStyles, searchFamilies, sizesOf, type AvailableFamily, type FamilyUse } from '../lib/fonts';
import { countOf, dots, formatCount } from '../lib/labels';
import type { FontPlan, FontReplaceQuery, FontScan, FontScope } from './fonts.main';

const SCOPES: ReadonlyArray<Option<FontScope>> = [
  { value: 'selection', label: 'Selection' },
  { value: 'page', label: 'This page' },
  { value: 'file', label: 'Whole file' },
];
const RESULTS = 7;
const SAMPLES = 24;

/** What is being replaced: one style of a family, or the whole family when style is null. */
interface Source {
  family: string;
  style: string | null;
}

export function Fonts() {
  const sel = useSelection();
  const toast = useToast();
  const [scope, setScope] = useStored<FontScope>('fonts.scope', 'page');
  const [withStyles, setWithStyles] = useStored<boolean>('fonts.textStyles', true);
  const [withVariables, setWithVariables] = useStored<boolean>('fonts.variables', true);
  const [scan, setScan] = useState<FontScan | null>(null);
  const [scanning, setScanning] = useState(true);
  const [available, setAvailable] = useState<AvailableFamily[]>([]);
  const [outlines, setOutlines] = useState<Record<string, string>>({});
  const [source, setSource] = useState<Source | null>(null);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<string | null>(null);
  const [fromSize, setFromSize] = useState<number | null>(null);
  const [toSize, setToSize] = useState<number | null>(null);
  const [inInstances, setInInstances] = useState(false);
  // Style choices made by hand, by old style name. Everything else follows the automatic mapping.
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState<FontPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ value: number; page: string }>({ value: 0, page: '' });
  const turn = useRef(0);
  const scans = useRef(0);

  const rescan = (next: FontScope) => {
    const mine = ++scans.current;
    setScanning(true);
    setProgress({ value: 0, page: '' });
    return client.call('fonts.scan', { scope: next }).then(
      (result) => {
        if (mine !== scans.current) return;
        setScan(result);
        setScanning(false);
      },
      (err: Error) => {
        if (mine !== scans.current) return;
        setScanning(false);
        toast(err.message, true);
      },
    );
  };

  useEffect(() => {
    client.call('fonts.available').then(setAvailable, (err: Error) => toast(err.message, true));
    return client.on<{ done: number; total: number; page?: string }>('fonts.progress', (p) => setProgress({ value: p.total > 0 ? p.done / p.total : 0, page: p.page ?? '' }));
  }, []);

  // The page is scanned once per scope; a selection scope follows the selection.
  useEffect(() => {
    rescan(scope);
  }, [scope, scope === 'selection' ? sel : null]);

  const families = useMemo(() => (scan ? byAttention(scan.families) : []), [scan]);

  // Fonts the browser lacks are shown by outlines of a real layer.
  useEffect(() => {
    const ids = families
      .filter((f) => f.sample && !browserHas(f.family) && !outlines[f.sample.id])
      .slice(0, SAMPLES)
      .map((f) => (f.sample as { id: string }).id);
    if (ids.length === 0) return;
    let alive = true;
    client.call('fonts.samples', { ids }).then(
      (list) => {
        if (!alive) return;
        const next = { ...outlines };
        for (const entry of list) next[entry.id] = entry.svg;
        setOutlines(next);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [families]);

  const sourceFamily: FamilyUse | null = source ? families.find((f) => f.family === source.family) ?? null : null;
  const usedStyles = sourceFamily ? sourceFamily.styles.filter((s) => source && (source.style === null || s.style === source.style)) : [];
  const targetFamily = target ? available.find((f) => f.family === target) ?? null : null;
  const sizes = sourceFamily && source ? sizesOf(sourceFamily, source.style) : [];

  const mapping = useMemo(() => {
    if (!targetFamily) return [];
    return mapStyles(
      usedStyles.map((s) => s.style),
      targetFamily.styles,
    ).map((m) => {
      const chosen = overrides[m.from];
      return chosen && targetFamily.styles.indexOf(chosen) !== -1 ? { from: m.from, to: chosen, exact: m.exact && chosen === m.to, auto: m.to } : { ...m, auto: m.to };
    });
  }, [targetFamily, usedStyles.map((s) => s.style).join('\n'), JSON.stringify(overrides)]);

  const resizing = fromSize !== null && toSize !== null && toSize !== fromSize;
  const pairs = source && targetFamily ? buildPairs(source.family, targetFamily.family, mapping, resizing) : [];
  const whole = !!source && source.style === null && fromSize === null;
  const request: FontReplaceQuery | null =
    pairs.length > 0 ? { scope, pairs, textStyles: withStyles, variables: withVariables && whole, instances: inInstances, fromSize, toSize: resizing ? toSize : null } : null;
  const requestKey = JSON.stringify(request);

  // What would change, counted a moment after the last choice.
  useEffect(() => {
    const mine = ++turn.current;
    setPlan(null);
    if (!request) return;
    const timer = setTimeout(() => {
      client.call('fonts.plan', request).then(
        (next) => mine === turn.current && setPlan(next),
        (err: Error) => mine === turn.current && toast(err.message, true),
      );
    }, 200);
    return () => clearTimeout(timer);
  }, [requestKey, scan]);

  const open = (family: string, style: string | null) => {
    setSource({ family, style });
    setTarget(null);
    setQuery('');
    setOverrides({});
    setFromSize(null);
    setToSize(null);
    setInInstances(false);
  };
  const close = () => {
    setSource(null);
    setTarget(null);
    setPlan(null);
  };

  const selectLayers = async (family: string, style: string | null, size: number | null = null) => {
    try {
      const result = await client.call('fonts.select', { scope, family, style, size });
      toast(dots([`Selected ${countOf(result.selected, 'text layer')} set in ${family}`, !!result.elsewhere && `${formatCount(result.elsewhere)} on other pages`]));
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const replace = async () => {
    if (!request) return;
    setBusy(true);
    setProgress({ value: 0, page: '' });
    try {
      const done = await client.call('fonts.replace', request);
      toast(
        dots([
          `Replaced in ${countOf(done.layers, 'layer')}`,
          done.textStyles > 0 && `${countOf(done.textStyles, 'text style')} updated`,
          !!done.variables && `${countOf(done.variables, 'variable')} updated`,
          done.inInstances > 0 && `${done.inInstances} inside instances left alone`,
          done.failed > 0 && `${done.failed} could not be changed`,
        ]),
        done.failed > 0,
      );
      close();
      await rescan(scope);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const working = (busy || scanning) && <Progress value={progress.value > 0 ? progress.value : undefined} />;

  // ------------------------------------------------------------------------------ one replacement
  if (source && sourceFamily) {
    const family = sourceFamily;
    const styleChips: Array<ChipOption<string>> = [{ value: '', label: 'All styles', count: family.layers }];
    for (const s of family.styles) styleChips.push({ value: s.style, label: s.style, count: s.layers });
    // Families the file already uses are the likeliest answer, so they come first until something is typed.
    const inUse = families.filter((f) => f.family !== family.family && !f.missing).map((f) => f.family);
    const pool = query.trim() === '' ? available.filter((f) => inUse.indexOf(f.family) !== -1).concat(available.filter((f) => inUse.indexOf(f.family) === -1 && f.family !== family.family)) : available;
    const results = searchFamilies(pool, query, RESULTS);
    const isThere = available.some((f) => f.family === family.family);
    const styleCount = usedStyles.reduce((n, s) => n + s.textStyles, 0);
    const left = plan
      ? dots([
          plan.inInstances > 0 && `${formatCount(plan.inInstances)} inside instances`,
          !!plan.bound && `${formatCount(plan.bound)} set by a variable`,
        ])
      : '';

    return (
      <>
        <Body flush>
          <div class="k-pad">
            <div class="tidy-swap">
              <IconButton icon="arrow-left" label="Back to all fonts" onClick={close} />
              <span class="tidy-swap-side" style={fontCss(family.family, source.style ?? undefined)}>
                {family.family}
              </span>
              <Icon name="arrow-right" size={14} />
              {targetFamily ? (
                <span class="tidy-swap-side" style={fontCss(targetFamily.family, source.style && mapping[0] ? mapping[0].to : undefined)}>
                  {targetFamily.family}
                </span>
              ) : (
                <span class="tidy-swap-side k-muted">Pick a font</span>
              )}
              {targetFamily && (
                <Button size="s" onClick={() => setTarget(null)}>
                  Change
                </Button>
              )}
            </div>
            {family.styles.length > 1 && (
              <Chips
                value={source.style ?? ''}
                options={styleChips}
                onChange={(style) => {
                  setSource({ family: family.family, style: style === '' ? null : style });
                  setFromSize(null);
                }}
              />
            )}
            {!targetFamily && <SearchField value={query} onInput={setQuery} placeholder={available.length > 0 ? `Search ${formatCount(available.length)} families` : 'Loading fonts'} />}
            {working}
          </div>

          {!targetFamily && (
            <>
              {isThere && query.trim() === '' && <Row title={`Keep ${family.family}`} sub="Change only a weight or a size" lead={<span class="tidy-ag" style={fontCss(family.family)}>Ag</span>} onClick={() => setTarget(family.family)} />}
              {results.map((f) => (
                <Row
                  key={f.family}
                  lead={
                    <span class="tidy-ag" style={fontCss(f.family)}>
                      {/* A font only Figma has cannot be drawn here, and another font's letters would mislead. */}
                      {browserHas(f.family) ? 'Ag' : <Icon name="text" size={14} />}
                    </span>
                  }
                  title={<span style={fontCss(f.family)}>{f.family}</span>}
                  sub={dots([countOf(f.styles.length, 'style'), inUse.indexOf(f.family) !== -1 && 'used in this file'])}
                  onClick={() => setTarget(f.family)}
                />
              ))}
              {available.length > 0 && results.length === 0 && (
                <div class="k-pad">
                  <span class="k-muted">No font is called “{query.trim()}”.</span>
                </div>
              )}
            </>
          )}

          {targetFamily && (
            <>
              <div class="tidy-block">
                {mapping.map((m) => (
                  <PropertyRow key={m.from} label={m.from} value={!m.exact && m.to === m.auto ? <Badge kind="warn">Nearest</Badge> : undefined}>
                    <Select hint={`The ${targetFamily.family} style that replaces ${m.from}`} value={m.to} options={targetFamily.styles.map((s) => ({ value: s, label: s }))} onChange={(to) => setOverrides({ ...overrides, [m.from]: to })} />
                  </PropertyRow>
                ))}
                {sizes.length > 0 && (
                  <PropertyRow label="Size">
                    <Select
                      hint="Only text at this size"
                      value={fromSize === null ? 'all' : String(fromSize)}
                      options={[{ value: 'all', label: 'Every size' }, ...sizes.map((s) => ({ value: String(s.size), label: `${s.size} · ${countOf(s.layers, 'layer')}` }))]}
                      onChange={(v) => {
                        const next = v === 'all' ? null : parseFloat(v);
                        setFromSize(next);
                        setToSize(next);
                      }}
                    />
                    {fromSize !== null && <MiniField prefix="to" hint="The new size" width={72} min={1} max={1000} value={toSize ?? fromSize} onInput={setToSize} />}
                  </PropertyRow>
                )}
                {styleCount > 0 && (
                  <Checkbox checked={withStyles} onChange={setWithStyles}>
                    Update {countOf(styleCount, 'text style')}, on every page
                  </Checkbox>
                )}
                {!!family.variables && whole && (
                  <Checkbox checked={withVariables} onChange={setWithVariables}>
                    Update {countOf(family.variables, 'font variable')}
                  </Checkbox>
                )}
                {family.inInstances > 0 && (
                  <Checkbox checked={inInstances} onChange={setInInstances}>
                    Override text inside instances too
                  </Checkbox>
                )}
              </div>
              {styleCount > 0 && !withStyles && (
                <div class="k-pad">
                  <Notice>Layers that use those text styles lose the link to them when their font changes.</Notice>
                </div>
              )}
              {pairs.length === 0 ? (
                <div class="k-pad">
                  <Notice>{fromSize === null ? 'Pick another weight above, or one size to change.' : 'Type the new size, or pick another weight.'}</Notice>
                </div>
              ) : (
                <SectionHeader inset title="What changes" meta={plan ? dots([plan.ranges > plan.layers && countOf(plan.ranges, 'run'), !!plan.following && `${formatCount(plan.following)} follow`]) : 'Counting'} />
              )}
              {plan && plan.styleNames.map((name) => <Row key={`s${name}`} compact lead={<Icon name="text" size={14} />} title={name} trail={<Badge kind="component">Text style</Badge>} />)}
              {plan && plan.variableNames.map((name, i) => <Row key={`v${name}${i}`} compact lead={<Icon name="variable" size={14} />} title={name} trail={<Badge kind="component">Variable</Badge>} />)}
              {plan && (
                <LongList
                  items={plan.rows}
                  rowHeight={44}
                  render={(r) => (
                    <Row
                      key={r.id}
                      title={<span style={fontCss(r.to.family, r.to.style)}>{r.text.trim() || r.name}</span>}
                      sub={dots([r.from.style === r.to.style && r.from.size === r.to.size ? `${r.to.style} ${r.to.size}` : `${r.from.style} ${r.from.size} → ${r.to.style} ${r.to.size}`, scope === 'file' && r.page])}
                      onClick={() => client.call('tidy.focus', { ids: [r.id] }).catch(() => undefined)}
                    />
                  )}
                />
              )}
              {plan && plan.layers > plan.rows.length && (
                <div class="k-pad">
                  <span class="k-muted">And {countOf(plan.layers - plan.rows.length, 'more layer')}.</span>
                </div>
              )}
            </>
          )}
        </Body>
        <Footer meta={!targetFamily ? countOf(family.layers, 'layer') : left ? `Stay as they are: ${left}` : plan ? 'One undo brings it back' : ''}>
          <Button variant="primary" disabled={busy || !plan || plan.layers + plan.textStyles + (plan.variables ?? 0) === 0} onClick={replace}>
            {plan ? `Replace in ${countOf(plan.layers, 'layer')}` : 'Replace'}
          </Button>
        </Footer>
      </>
    );
  }

  // ------------------------------------------------------------------------------ the list
  return (
    <>
      <Body flush>
        <div class="k-pad">
          <Segmented value={scope} options={SCOPES} onChange={setScope} />
          {working}
        </div>

        {scan && families.length === 0 && (
          <Empty
            icon="text"
            title={scope === 'selection' ? 'No text in the selection' : scope === 'file' ? 'No text in this file' : 'No text on this page'}
            hint={scope === 'selection' ? 'Select text layers or frames that hold text, or switch to This page.' : 'Add some text, or look in the whole file.'}
          />
        )}

        {families.map((f) => (
          <div key={f.family} class="tidy-family">
            <div class="k-line">
              <button type="button" class="tidy-family-main" title={`Replace ${f.family}`} onClick={() => open(f.family, null)}>
                <FontSample family={f.family} text={f.sample ? f.sample.text : f.family} svg={f.sample ? outlines[f.sample.id] : undefined} />
                <span class="k-line">
                  <span class="k-labeltext k-clip">{f.family}</span>
                  <span class="k-muted k-clip">{dots([countOf(f.layers, 'layer'), f.textStyles > 0 && countOf(f.textStyles, 'text style'), !!f.variables && countOf(f.variables, 'variable')])}</span>
                </span>
              </button>
              {f.missing && <Badge kind="fail">Missing</Badge>}
              <IconButton icon="pointer" size="s" label="Select the text layers set in it" disabled={f.layers === 0} onClick={() => selectLayers(f.family, null)} />
              <IconButton icon="replace" size="s" label={`Replace ${f.family}`} onClick={() => open(f.family, null)} />
            </div>
            <div class="k-chips">
              {f.styles.map((s) => (
                <Chip key={s.style} title={`${s.sizes && s.sizes.length > 0 ? `Sizes ${s.sizes.map((z) => z.size).join(', ')}. ` : ''}Click to replace only ${s.style}.`} onClick={() => open(f.family, s.style)}>
                  <span style={fontCss(f.family, s.style)}>{s.style}</span>
                  <span class="tidy-chipval">{formatCount(s.layers)}</span>
                </Chip>
              ))}
            </div>
          </div>
        ))}
      </Body>
      <Footer meta={scanning && progress.page ? `Reading ${progress.page}` : scan ? dots([countOf(families.length, 'family', 'families'), countOf(scan.textLayers, 'text layer'), scope === 'file' && !!scan.pages && countOf(scan.pages, 'page')]) : 'Reading fonts'}>
        <Button variant="primary" disabled={busy || families.length === 0} onClick={() => families[0] && open(families[0].family, null)}>
          {families[0] && families[0].family.length <= 22 ? `Replace ${families[0].family}` : 'Replace'}
        </Button>
      </Footer>
    </>
  );
}
