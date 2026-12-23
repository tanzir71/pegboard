// Export tokens, UI side: choose what to export and in which format, preview it, then copy or download.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, CodeBlock, Empty, Footer, IconTile, Notice, Row, SectionHeader, Segmented, Select, Toggle, copyText, saveFile, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { DEFAULT_OPTIONS, countTokens, formatColor, formatTokens, type ColorFormat, type FormatOptions, type NameCase, type OutputFormat } from '../lib/format';
import type { TokenSet, TokenSummary } from '../lib/model';

const FORMATS: ReadonlyArray<Option<OutputFormat>> = [
  { value: 'dtcg', label: 'JSON' },
  { value: 'css', label: 'CSS' },
  { value: 'scss', label: 'SCSS' },
  { value: 'tailwind', label: 'Tailwind' },
];
const COLORS: ReadonlyArray<Option<ColorFormat>> = [
  { value: 'hex', label: 'Hex' },
  { value: 'rgb', label: 'RGB' },
  { value: 'hsl', label: 'HSL' },
  { value: 'oklch', label: 'OKLCH' },
];
const NAMES: ReadonlyArray<Option<NameCase>> = [
  { value: 'kebab', label: 'kebab-case' },
  { value: 'camel', label: 'camelCase' },
  { value: 'snake', label: 'snake_case' },
];
const UNITS: ReadonlyArray<Option<'px' | 'rem'>> = [
  { value: 'px', label: 'px' },
  { value: 'rem', label: 'rem' },
];
const PREVIEW_LINES = 60;

/** The first four colours of a collection as a 2 by 2 tile, so a row shows what it holds. */
function Ramp(props: { colors: string[] }) {
  if (props.colors.length === 0) return <IconTile icon="hash" tone="neutral" />;
  const four = [0, 1, 2, 3].map((i) => props.colors[i % props.colors.length]);
  return (
    <span class="k-ramp">
      {four.map((c, i) => (
        <span key={i} style={{ background: c }} />
      ))}
    </span>
  );
}

function rampsOf(set: TokenSet): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const c of set.collections) {
    const colors: string[] = [];
    for (const token of c.tokens) {
      const value = token.values[c.defaultModeId];
      if (value && value.kind === 'color' && colors.length < 4) colors.push(formatColor(value.color, 'hex'));
    }
    out[c.id] = colors;
  }
  return out;
}

export function ExportTokens() {
  const toast = useToast();
  const [options, setOptions] = useStored<FormatOptions>('export.options', DEFAULT_OPTIONS);
  const [summary, setSummary] = useState<TokenSummary | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [withText, setWithText] = useState(false);
  const [set, setSet] = useState<TokenSet | null>(null);
  const [ramps, setRamps] = useState<Record<string, string[]>>({});

  useEffect(() => {
    client.call('export.summary').then(
      (s) => {
        setSummary(s);
        setPicked(s.collections.map((c) => c.id));
      },
      (err: Error) => toast(err.message, true),
    );
  }, []);

  // Re-read from the file whenever the checklist changes. Formatting itself happens here in the UI.
  useEffect(() => {
    if (!summary) return;
    let alive = true;
    client.call('export.read', { collectionIds: picked, textStyles: withText }).then(
      (next) => {
        if (!alive) return;
        setSet(next);
        setRamps((known) => ({ ...known, ...rampsOf(next) }));
      },
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [summary, picked.join(','), withText]);

  const file = useMemo(() => (set ? formatTokens(set, options) : null), [set, options]);
  const total = set ? countTokens(set) : 0;
  const modes = set ? set.collections.reduce((max, c) => Math.max(max, c.modes.length), 0) : 0;
  const patch = (next: Partial<FormatOptions>) => setOptions({ ...options, ...next });
  const toggle = (id: string, on: boolean) => setPicked(on ? picked.concat(id) : picked.filter((p) => p !== id));

  if (summary && summary.collections.length === 0 && summary.textStyles === 0) {
    return (
      <Body>
        <Empty icon="variable" title="No variables or text styles yet" hint="Create a variable collection or a text style in this file, then come back. Scales can make a set for you." />
      </Body>
    );
  }

  const lines = file ? file.text.split('\n') : [];
  const preview = lines.slice(0, PREVIEW_LINES).join('\n') + (lines.length > PREVIEW_LINES ? `\n… ${lines.length - PREVIEW_LINES} more lines` : '');

  return (
    <>
      <Body>
        <Segmented value={options.format} options={FORMATS} onChange={(format) => patch({ format })} />
        <div>
          <SectionHeader title="Collections" meta={summary ? `${picked.length} of ${summary.collections.length}` : ''} />
          {summary?.collections.map((c) => (
            <Row
              key={c.id}
              lead={<Ramp colors={ramps[c.id] ?? []} />}
              title={c.name}
              sub={`${pluralize(c.count, 'variable')} · ${c.modes.join(', ')}`}
              checked={picked.indexOf(c.id) !== -1}
              onCheck={(on) => toggle(c.id, on)}
            />
          ))}
          {summary && summary.textStyles > 0 && (
            <Row lead={<IconTile icon="text" tone="neutral" />} title="Text styles" sub={pluralize(summary.textStyles, 'style')} checked={withText} onCheck={setWithText} />
          )}
        </div>
        <div class="k-grid3">
          <Select hint="Colour format" value={options.colorFormat} options={COLORS} onChange={(colorFormat) => patch({ colorFormat })} />
          <Select hint="Name style" value={options.nameCase} options={NAMES} onChange={(nameCase) => patch({ nameCase })} />
          <Select hint="Units" value={options.units} options={UNITS} onChange={(units) => patch({ units })} />
        </div>
        <Toggle label="Keep references between variables" checked={options.keepAliases} onChange={(keepAliases) => patch({ keepAliases })} />
        {file && file.skipped.length > 0 && (
          <Notice kind="warn">
            {pluralize(file.skipped.length, 'variable')} left out. {file.skipped[0]}
            {file.skipped.length > 1 ? ', and others like it.' : '.'}
          </Notice>
        )}
        {file && total > 0 && <CodeBlock code={preview} />}
      </Body>
      <Footer meta={file && total > 0 ? `${file.name} · ${pluralize(modes, 'mode')}` : 'Nothing picked'}>
        <Button
          disabled={!file || total === 0}
          onClick={() => {
            if (!file) return;
            const ok = copyText(file.text);
            toast(ok ? 'Copied' : 'Could not copy. Use Download instead.', !ok);
          }}
        >
          Copy
        </Button>
        <Button
          variant="primary"
          disabled={!file || total === 0}
          onClick={() => {
            if (!file) return;
            saveFile(file.name, file.text, 'text/plain');
            toast(`Saved ${file.name}`);
          }}
        >
          Download {total > 0 ? total : ''}
        </Button>
      </Footer>
    </>
  );
}
