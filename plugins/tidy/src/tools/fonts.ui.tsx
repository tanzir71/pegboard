// Fonts, UI side: one row per family in use, set in that font. Picking a row opens the replace control under it.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Card, Checkbox, Chips, Empty, Footer, IconButton, IconTile, Notice, Progress, PropertyRow, Row, SearchField, Segmented, Select, Thumb, useSelection, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { client } from '../client';
import { buildPairs, mapStyles, searchFamilies, type AvailableFamily, type FamilyUse } from '../lib/fonts';
import { countOf, dots, formatCount } from '../lib/labels';
import type { FontScan, FontScope } from './fonts.main';

const SCOPES: ReadonlyArray<Option<FontScope>> = [
  { value: 'page', label: 'This page' },
  { value: 'selection', label: 'Selection' },
];
const RESULTS = 6;

/** What is being replaced: one style of a family, or the whole family when style is null. */
interface Source {
  family: string;
  style: string | null;
}

/** Sets text in a family when the browser has it, and in the interface font when it does not. */
const inFont = (family: string) => ({ fontFamily: `"${family.replace(/["\\]/g, '')}", var(--font-sans)` });

export function Fonts() {
  const sel = useSelection();
  const toast = useToast();
  const [scope, setScope] = useStored<FontScope>('fonts.scope', 'page');
  const [withStyles, setWithStyles] = useStored<boolean>('fonts.textStyles', true);
  const [scan, setScan] = useState<FontScan | null>(null);
  const [scanning, setScanning] = useState(true);
  const [available, setAvailable] = useState<AvailableFamily[]>([]);
  const [source, setSource] = useState<Source | null>(null);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<string | null>(null);
  // Style choices made by hand, by old style name. Everything else follows the automatic mapping.
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const rescan = (next: FontScope) => {
    setScanning(true);
    return client.call('fonts.scan', { scope: next }).then(
      (result) => {
        setScan(result);
        setScanning(false);
      },
      (err: Error) => {
        setScanning(false);
        toast(err.message, true);
      },
    );
  };

  useEffect(() => {
    client.call('fonts.available').then(setAvailable, (err: Error) => toast(err.message, true));
    return client.on<{ done: number; total: number }>('fonts.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 0));
  }, []);

  // The page is scanned once per scope; a selection scope follows the selection.
  useEffect(() => {
    rescan(scope);
  }, [scope, scope === 'selection' ? sel : null]);

  const families = scan ? scan.families : [];
  const sourceFamily: FamilyUse | null = source ? families.find((f) => f.family === source.family) ?? null : null;
  const usedStyles = sourceFamily ? sourceFamily.styles.filter((s) => source && (source.style === null || s.style === source.style)) : [];
  const targetFamily = target ? available.find((f) => f.family === target) ?? null : null;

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

  const pairs = source && targetFamily ? buildPairs(source.family, targetFamily.family, mapping) : [];
  const whole = source !== null && source.style === null;
  const layers = sourceFamily ? (whole ? sourceFamily.layers : usedStyles.reduce((n, s) => n + s.layers, 0)) : 0;
  const inInstances = sourceFamily ? (whole ? sourceFamily.inInstances : usedStyles.reduce((n, s) => n + s.inInstances, 0)) : 0;
  const changing = Math.max(0, layers - inInstances);
  const textStyles = usedStyles.reduce((n, s) => n + s.textStyles, 0);

  const open = (family: string) => {
    setSource(source && source.family === family ? null : { family, style: null });
    setTarget(null);
    setQuery('');
    setOverrides({});
  };

  const selectLayers = async (family: string) => {
    try {
      const result = await client.call('fonts.select', { scope, family, style: null });
      toast(`Selected ${countOf(result.selected, 'text layer')} set in ${family}`);
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const replace = async () => {
    if (pairs.length === 0) return;
    setBusy(true);
    setProgress(0);
    try {
      const done = await client.call('fonts.replace', { scope, pairs, textStyles: withStyles });
      toast(
        dots([
          `Replaced in ${countOf(done.layers, 'layer')}`,
          done.textStyles > 0 && `${countOf(done.textStyles, 'text style')} updated`,
          done.inInstances > 0 && `${done.inInstances} inside instances left alone`,
          done.failed > 0 && `${done.failed} could not be changed`,
        ]),
        done.failed > 0,
      );
      setSource(null);
      setTarget(null);
      setOverrides({});
      await rescan(scope);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const results = searchFamilies(available, query, RESULTS);

  const replaceControl = (family: FamilyUse) => {
    const styleChips: Array<ChipOption<string>> = [{ value: '', label: 'All styles', count: family.layers }];
    for (const s of family.styles) styleChips.push({ value: s.style, label: s.style, count: s.layers });
    return (
      <div class="tidy-inset">
        <Card outline>
          {family.styles.length > 1 && (
            <Chips
              value={source && source.style !== null ? source.style : ''}
              options={styleChips}
              onChange={(style) => {
                setSource({ family: family.family, style: style === '' ? null : style });
                setOverrides({});
              }}
            />
          )}

          {!targetFamily && (
            <>
              <SearchField value={query} onInput={setQuery} placeholder={available.length > 0 ? `Replace with one of ${formatCount(available.length)} fonts` : 'Loading fonts'} />
              <div>
                {results.map((f) => (
                  <Row key={f.family} compact title={<span style={inFont(f.family)}>{f.family}</span>} trail={<span class="k-data">{countOf(f.styles.length, 'style')}</span>} onClick={() => setTarget(f.family)} />
                ))}
              </div>
              {available.length > 0 && results.length === 0 && <span class="k-muted">No font is called “{query.trim()}”.</span>}
            </>
          )}

          {targetFamily && (
            <>
              <Row
                compact
                title={
                  <>
                    Replace with <span style={inFont(targetFamily.family)}>{targetFamily.family}</span>
                  </>
                }
                trail={
                  <Button
                    size="s"
                    onClick={() => {
                      setTarget(null);
                      setOverrides({});
                    }}
                  >
                    Change
                  </Button>
                }
              />
              <div>
                {mapping.map((m) => (
                  <PropertyRow key={m.from} label={m.from} value={!m.exact && m.to === m.auto ? <Badge kind="warn">Nearest</Badge> : undefined}>
                    <div class="k-grow">
                      <Select hint={`The ${targetFamily.family} style that replaces ${m.from}`} value={m.to} options={targetFamily.styles.map((s) => ({ value: s, label: s }))} onChange={(to) => setOverrides({ ...overrides, [m.from]: to })} />
                    </div>
                  </PropertyRow>
                ))}
              </div>
              {textStyles > 0 && (
                <Checkbox checked={withStyles} onChange={setWithStyles}>
                  Also update {countOf(textStyles, 'text style')}, on every page
                </Checkbox>
              )}
              {textStyles > 0 && !withStyles && <Notice>Layers that use those text styles are detached from them when their font changes.</Notice>}
              {family.missing && <Notice>{family.family} is missing here. It can still be replaced, because only the new font has to load.</Notice>}
              {inInstances > 0 && <Notice>{countOf(inInstances, 'layer')} inside instances stay as they are. Change the main component and they follow.</Notice>}
              {pairs.length === 0 && <Notice kind="warn">Every style maps onto itself, so there is nothing to replace.</Notice>}
            </>
          )}
        </Card>
      </div>
    );
  };

  let meta = 'Scanning';
  if (source && targetFamily) meta = `${source.family}${source.style ? ` ${source.style}` : ''} to ${targetFamily.family}`;
  else if (source) meta = 'Pick the font to use instead';
  else if (scan) meta = dots([countOf(families.length, 'family', 'families'), countOf(scan.textLayers, 'text layer')]);

  return (
    <>
      <Body flush>
        <div class="k-pad">
          <Segmented value={scope} options={SCOPES} onChange={setScope} />
          {(busy || scanning) && <Progress value={busy && progress > 0 ? progress : undefined} />}
        </div>

        {scan && families.length === 0 && (
          <Empty
            icon="text"
            title={scope === 'selection' ? 'No text in the selection' : 'No text on this page'}
            hint={scope === 'selection' ? 'Select text layers or frames that hold text, or switch to This page.' : 'Add some text, or switch to a page that has it.'}
          />
        )}

        {families.map((f) => {
          const isOpen = source !== null && source.family === f.family;
          return (
            <div key={f.family}>
              <Row
                lead={
                  f.missing ? (
                    <IconTile icon="alert" tone="danger" />
                  ) : (
                    <Thumb>
                      <span class="tidy-sample" style={inFont(f.family)}>
                        Ag
                      </span>
                    </Thumb>
                  )
                }
                title={<span style={inFont(f.family)}>{f.family}</span>}
                sub={dots([countOf(f.layers, 'layer'), f.missing ? 'can still be replaced' : f.styles.map((s) => s.style).join(', ')])}
                hint={f.styles.map((s) => `${s.style}: ${countOf(s.layers, 'layer')}`).join('\n')}
                selected={isOpen}
                onClick={() => open(f.family)}
                trail={
                  <>
                    {f.missing && <Badge kind="fail">Missing</Badge>}
                    <IconButton icon="pointer" size="s" label="Select the text layers set in it" onClick={() => selectLayers(f.family)} />
                  </>
                }
              />
              {isOpen && replaceControl(f)}
            </div>
          );
        })}
      </Body>
      <Footer meta={meta}>
        <Button variant="primary" disabled={busy || pairs.length === 0} onClick={replace}>
          {source ? `Replace in ${countOf(changing, 'layer')}` : 'Replace'}
        </Button>
      </Footer>
    </>
  );
}
