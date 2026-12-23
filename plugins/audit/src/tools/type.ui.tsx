// Type audit, UI side: every family, weight, size and line height in use, each row set in its own type, with what stands out badged.
import { useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Footer, IconButton, Meter, Notice, Progress, Readout, Row, saveFile, useSelection, useToast, type BadgeKind, type ChipOption } from '@ofp/kit';
import { num, pluralize, toCsv } from '@ofp/shared';
import { client } from '../client';
import { ISSUE_TEXT, issuesOf, layersBehind, offScaleKeys, type TypeIssue } from '../components/model';
import { Failed, Loading, Specimen, Top } from '../components/parts';
import { useScan } from '../components/scan';
import { scanLabel, scopeMeta, thousands } from '../lib/scope';
import { MAX_SIZES, sizeLabel, styleLabel, typeTable, type TypeRow } from '../lib/typeaudit';

type Filter = 'all' | TypeIssue;

const ISSUE_KIND: Record<TypeIssue, BadgeKind> = { missing: 'fail', small: 'fail', offscale: 'warn', tight: 'warn', unstyled: 'neutral' };
/** Chip labels, in the order they are shown. The first two are always there, the rest only when something was found. */
const FILTERS: ReadonlyArray<{ value: TypeIssue; label: string; always: boolean }> = [
  { value: 'offscale', label: 'Off scale', always: true },
  { value: 'unstyled', label: 'No style', always: true },
  { value: 'small', label: 'Small', always: false },
  { value: 'tight', label: 'Tight', always: false },
  { value: 'missing', label: 'Missing', always: false },
];

interface Item {
  row: TypeRow;
  issues: TypeIssue[];
}

/** What each issue means for this row, in a sentence. */
function explain(issue: TypeIssue, row: TypeRow): string {
  if (issue === 'missing') return `${row.family} ${row.style} is not available here, so this text cannot be edited.`;
  if (issue === 'small') return 'Under 12 px, which is hard to read.';
  if (issue === 'offscale') return `No text style in use has the size ${num(row.size, 2)} px.`;
  if (issue === 'tight') return 'The line height is under 1.2 times the size.';
  if (row.styled === 'none') return row.layers === 1 ? 'This layer has no text style.' : 'None of these layers has a text style.';
  return `${thousands(row.unstyledLayers)} of ${pluralize(row.layers, 'layer')} ${row.unstyledLayers === 1 ? 'has' : 'have'} no text style.`;
}

/** The badge a row carries: the issue being filtered by, else the one that matters most. */
function IssueBadge(props: { item: Item; filter: Filter }) {
  const { row, issues } = props.item;
  const issue = props.filter !== 'all' ? props.filter : issues[0];
  if (!issue) return null;
  return <Badge kind={ISSUE_KIND[issue]}>{issue === 'unstyled' && row.styled === 'some' ? `${thousands(row.unstyledLayers)} no style` : ISSUE_TEXT[issue]}</Badge>;
}

export function TypeAudit() {
  const toast = useToast();
  const sel = useSelection();
  const scan = useScan((scope) => client.call('type.scan', { scope }));
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);
  const data = scan.data;

  const items = useMemo<Item[]>(() => {
    if (!data) return [];
    const off = new Set(offScaleKeys(data.rows));
    return data.rows.map((row) => ({ row, issues: issuesOf(row, off.has(row.key)) }));
  }, [data]);

  if (!data) {
    return (
      <>
        <Body flush>{scan.error && !scan.busy ? <Failed title="Could not read the text" error={scan.error} onRetry={scan.rescan} /> : <Loading text="Reading text layers" part={scan.progress ? scan.progress.part : undefined} />}</Body>
        <Footer meta={scan.progress ? `${thousands(scan.progress.done)} layers checked` : ''} />
      </>
    );
  }

  const total = items.length;
  const having = (issue: TypeIssue) => items.filter((item) => item.issues.indexOf(issue) !== -1);
  const off = having('offscale').length;
  const loose = having('unstyled').length;
  // Rows with no text style that are on the scale. Off-scale rows never have one, so the three bar parts add up.
  const onlyLoose = items.filter((item) => item.issues.indexOf('unstyled') !== -1 && item.issues.indexOf('offscale') === -1).length;
  const found = FILTERS.map((f) => ({ ...f, count: having(f.value).length })).filter((f) => f.always || f.count > 0);
  // After a new scan the chosen chip may be gone, so fall back to everything.
  const active: Filter = filter !== 'all' && found.some((f) => f.value === filter) ? filter : 'all';
  const chips: Array<ChipOption<Filter>> = [{ value: 'all' as Filter, label: 'All', count: total }].concat(found.map((f) => ({ value: f.value as Filter, label: f.label, count: f.count })));
  const shown = active === 'all' ? items : having(active);

  // The layers behind the badges on show. A layer with several runs can sit in more than one row.
  const behind = new Set<string>();
  for (const item of shown) for (const id of layersBehind(item.row, active === 'all' ? item.issues : [active])) behind.add(id);
  const flagged = Array.from(behind);
  const sizes = data.summary.sizes;

  const download = () => {
    saveFile('type-audit.csv', toCsv(typeTable(data.rows)), 'text/csv');
    toast(`Saved ${pluralize(total, 'row')} to type-audit.csv`);
  };

  return (
    <>
      <Body flush>
        <Top>
          <Readout
            value={off > 0 ? `${thousands(off)} of ${thousands(total)}` : loose > 0 ? `${thousands(loose)} of ${thousands(total)}` : thousands(total)}
            caption={off > 0 ? `type settings ${off === 1 ? 'is' : 'are'} off the scale` : loose > 0 ? `type settings ${loose === 1 ? 'has' : 'have'} no text style` : total > 0 ? `type ${total === 1 ? 'setting' : 'settings'}, all from text styles` : 'type settings in use'}
            tone={off === 0 && loose === 0 && total > 0 ? 'success' : undefined}
          >
            <IconButton icon="download" label="Download the table as CSV" disabled={total === 0} onClick={download} />
          </Readout>
          {scan.busy ? (
            <Progress value={scan.progress ? scan.progress.part : undefined} />
          ) : (
            <Meter
              parts={[
                { value: off, kind: 'warn', label: 'off scale' },
                { value: onlyLoose, kind: 'rest', label: 'on scale, no style' },
                { value: total - off - onlyLoose, kind: 'pass', label: 'from text styles' },
              ]}
            />
          )}
          {total > 0 && <Chips value={active} options={chips} onChange={setFilter} />}
        </Top>
        {total === 0 && <Empty icon="text" title="No text here" hint="This scope has no visible text layers. Select a frame with text, then scan again." />}
        {total > 0 && shown.length === 0 && (
          <Empty icon="circle-check" title="Nothing in this group" hint={active === 'offscale' ? 'Every size in use belongs to a text style, or no text style is in use to compare with.' : 'Every text layer takes its type from a text style.'} />
        )}
        {shown.map((item) => {
          const { row, issues } = item;
          const isOpen = open === row.key;
          return (
            <div key={row.key} class={isOpen ? 'audit-open' : undefined}>
              <Row
                title={
                  <Specimen family={row.family} style={row.style} size={row.size}>
                    {row.styleNames.length > 0 ? row.styleNames[0] : `${row.family} ${row.style}`}
                  </Specimen>
                }
                sub={row.styled === 'none' ? `${sizeLabel(row)} · No text style` : `${row.family} ${row.style} · ${sizeLabel(row)}`}
                hint={`${row.family} ${row.style}, ${sizeLabel(row)}\n${styleLabel(row)}`}
                selected={isOpen}
                trail={
                  <>
                    <IssueBadge item={item} filter={active} />
                    <span class="k-data">{pluralize(row.layers, 'layer')}</span>
                  </>
                }
                onClick={() => {
                  setOpen(row.key);
                  scan.focus(row.ids);
                }}
              />
              {isOpen && (
                <div class="audit-detail is-flat">
                  {issues.map((issue) => (
                    <span key={issue} class="k-muted">
                      {explain(issue, row)}
                    </span>
                  ))}
                  {row.styleNames.length > 0 && (
                    <span class="k-muted">
                      {row.styleNames.length === 1 ? 'Text style' : 'Text styles'}: {row.styleNames.join(', ')}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {total > 0 && (
          <div class="audit-end">
            {data.summary.tooManySizes && (
              <Notice kind="warn">
                {sizes.length} sizes in use: {sizes.map((s) => num(s, 2)).join(', ')}. More than {MAX_SIZES} usually means the scale has drifted.
              </Notice>
            )}
            <Notice>
              Rows are drawn at their real size up to 24 px, in Inter when the font is not installed on this computer. Off scale means a size set by hand that no text style in use has.
              {data.hidden > 0 ? ` ${pluralize(data.hidden, 'hidden text layer')} left out.` : ''}
            </Notice>
          </div>
        )}
      </Body>
      <Footer meta={scan.busy && scan.progress ? `${thousands(scan.progress.done)} layers checked` : scopeMeta(data.scope, data.summary.textLayers, 'text layer')}>
        <Button disabled={scan.busy} onClick={scan.rescan}>
          {scanLabel(scan.moved, sel.count)}
        </Button>
        <Button
          variant="primary"
          title="Select every layer behind the badges on show"
          disabled={scan.busy || flagged.length === 0}
          onClick={() => {
            setOpen(null);
            scan.focus(flagged);
          }}
        >
          {flagged.length > 0 ? `Select ${thousands(flagged.length)}` : 'Select'}
        </Button>
      </Footer>
    </>
  );
}
