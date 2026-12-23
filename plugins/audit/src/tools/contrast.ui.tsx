// Contrast, UI side: how many text layers fail, then one row per layer with its real colours, and the fix under the open row.
// Text over a picture is measured off the rendered pixels. Icons and borders have a view of their own.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Card, Chips, ColorField, Empty, Footer, IconButton, IconTile, Meter, Notice, Progress, Readout, Row, SectionHeader, Segmented, Swatch, useSelection, useStored, useToast, type BadgeKind, type ChipOption, type Option } from '@ofp/kit';
import { num, pluralize, rgbToHex } from '@ofp/shared';
import { client } from '../client';
import { fixAt, GRADE_TEXT, gradeRows, pairVerdict, parentPath, shortRatio, tallyGrades, weightName, type Grade, type Graded } from '../components/model';
import { Failed, Loading, LongList, Sample, Top } from '../components/parts';
import { MeasuredDetail, useSamples } from '../components/sampling';
import { useHandover, useScan, type Scan } from '../components/scan';
import { checkPair, formatLc, measuredRow, requiredAt, type ContrastResult, type ContrastRow, type Level } from '../lib/contrast';
import { nextScope, scanLabel, thousands } from '../lib/scope';
import { ShapeContrast } from './shapes.ui';

type Filter = 'all' | Grade;

const LEVELS: ReadonlyArray<Option<Level>> = [
  { value: 'aa', label: 'AA' },
  { value: 'aaa', label: 'AAA' },
];
const LEVEL_TEXT: Record<Level, string> = { aa: 'AA', aaa: 'AAA' };
const GRADE_KIND: Record<Grade, BadgeKind> = { fail: 'fail', large: 'warn', pass: 'pass' };
const NONE_IN: Record<Grade, string> = {
  fail: 'Every text layer that could be measured passes at this level.',
  large: 'No text passes only because it is large.',
  pass: 'No text layer passes at this level yet.',
};

/** What opens under the selected row: the fix for a failing layer, and where and how the layer was measured. */
function Detail(props: { item: Graded; level: Level; busy: boolean; onApply: () => void }) {
  const { row, grade } = props.item;
  const fix = fixAt(row, props.level);
  const need = requiredAt(props.level, row.large);
  const where = parentPath(row.path, row.name);
  return (
    <div class="audit-detail">
      {grade === 'fail' &&
        (fix ? (
          <Card outline>
            <Row
              compact
              lead={<Swatch color={fix.hex} size={20} />}
              title="Nearest passing colour"
              sub={`${fix.hex} · ${shortRatio(fix.ratio)}${fix.opacityRaised ? ' · at 100% opacity' : ''}`}
              trail={
                <Button size="s" disabled={props.busy} onClick={props.onApply}>
                  Apply
                </Button>
              }
            />
          </Card>
        ) : (
          <span class="k-muted">No shade of this colour reaches {need} here. Change the background instead.</span>
        ))}
      {grade === 'large' && <span class="k-muted">Passes as large text, which needs {need}. The same colours fail on body text.</span>}
      <span class="k-muted k-clip" title={row.path}>
        {where ? `${where} · ` : ''}
        {formatLc(row.lc)} · {weightName(row.fontWeight)}
        {row.runs > 1 ? ` · worst of ${row.runs} styles` : ''}
      </span>
    </div>
  );
}

interface Pair {
  text: string;
  back: string;
}

/** Black on white, for a scope with no text to start from. */
const PLAIN: Pair = { text: rgbToHex({ r: 0, g: 0, b: 0 }), back: rgbToHex({ r: 1, g: 1, b: 1 }) };

/** Two colours of the person's choice, below the list. It follows the open row until something is typed. */
function PairChecker(props: { layer: Pair | null }) {
  const [typed, setTyped] = useState<Pair | null>(null);
  const { text, back } = typed || props.layer || PLAIN;
  const pair = useMemo(() => checkPair(text, back), [text, back]);
  return (
    <>
      <SectionHeader inset title="Check two colours">
        {typed && props.layer && <IconButton size="s" icon="undo" label="Use the open layer's colours again" onClick={() => setTyped(null)} />}
      </SectionHeader>
      <div class="audit-end">
        <ColorField label="Text" value={text} onInput={(value) => setTyped({ text: value, back })} />
        <ColorField label="Background" value={back} onInput={(value) => setTyped({ text, back: value })} />
        {pair ? (
          <Card>
            <Row compact lead={<Sample fg={rgbToHex(pair.fg)} bg={rgbToHex(pair.bg)} />} title={`${shortRatio(pair.ratio)} : 1`} sub={pairVerdict(pair.ratio)} trail={<span class="k-data">{formatLc(pair.lc)}</span>} />
          </Card>
        ) : (
          <span class="k-muted">Type a text colour and a background colour as hex.</span>
        )}
      </div>
    </>
  );
}

type View = 'text' | 'shapes';

/** Two checks with one switch. Each keeps its scan while the other is on show. */
export function Contrast() {
  const [stored, setStored, ready] = useStored<View>('contrast.view', 'text');
  // Opened from the report, the check that was clicked wins over the view that was used last.
  const given = useHandover().view;
  const [picked, setPicked] = useState<View | null>(given === 'text' || given === 'shapes' ? given : null);
  const view = picked || stored;
  const setView = (next: View) => {
    setPicked(next);
    setStored(next);
  };
  const text = useScan((scope) => client.call('contrast.scan', { scope }), ready && view === 'text');
  const shapes = useScan((scope) => client.call('contrast.shapes', { scope }), ready && view === 'shapes');
  const tabs = (
    <Segmented
      value={view}
      options={[
        { value: 'text', label: 'Text' },
        { value: 'shapes', label: 'Icons and borders' },
      ]}
      onChange={setView}
    />
  );
  return view === 'shapes' ? <ShapeContrast scan={shapes} tabs={tabs} /> : <TextContrast scan={text} tabs={tabs} />;
}

function TextContrast(props: { scan: Scan<ContrastResult>; tabs: ComponentChildren }) {
  const { scan } = props;
  const toast = useToast();
  const sel = useSelection();
  const [level, setLevel] = useStored<Level>('contrast.level', 'aa');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const data = scan.data;
  const busy = scan.busy || applying;

  const overPictures = useMemo(() => (data ? data.unmeasured.filter((row) => row.reason !== 'No visible fill') : []), [data]);
  const samples = useSamples(overPictures);
  const graded = useMemo(() => {
    const rows: ContrastRow[] = data ? data.rows.slice() : [];
    for (const row of overPictures) {
      const s = samples.found[row.id];
      if (s) rows.push(measuredRow(row, s.measured));
    }
    return gradeRows(rows, level);
  }, [data, level, samples.found]);
  const rest = data ? data.unmeasured.filter((row) => !samples.found[row.id]) : [];
  const tally = useMemo(() => tallyGrades(graded, level), [graded, level]);
  const shown = filter === 'all' ? graded : graded.filter((g) => g.grade === filter);
  const openItem = graded.find((g) => g.row.id === open) || graded[0];

  // Open on the worst failing layer with its fix showing. The canvas selection is left alone until a row is clicked.
  useLayoutEffect(() => {
    const worst = graded.find((g) => g.grade === 'fail');
    setOpen(worst ? worst.row.id : null);
  }, [data, level]);

  const apply = (ids: string[]) => {
    if (!data || busy || ids.length === 0) return;
    const scope = nextScope(data.scope, false);
    setApplying(true);
    client.call('contrast.apply', { ids, level }).then(
      (res) => {
        setApplying(false);
        if (res.applied === 0) toast(`Nothing changed. ${res.reason}`, true);
        else toast(`Recoloured ${pluralize(res.applied, 'text layer')}${res.skipped > 0 ? `. ${res.skipped} skipped: ${res.reason}` : ''}`);
        scan.run(scope);
      },
      (err: Error) => {
        setApplying(false);
        toast(err.message, true);
      },
    );
  };

  if (!data) {
    return (
      <>
        <Body flush>{scan.error && !scan.busy ? <Failed title="Could not read the text" error={scan.error} onRetry={scan.rescan} /> : <Loading text="Reading text layers" part={scan.progress ? scan.progress.part : undefined} />}</Body>
        <Footer meta={scan.progress ? `${thousands(scan.progress.done)} layers checked` : ''} />
      </>
    );
  }

  const chips: Array<ChipOption<Filter>> = [
    { value: 'all', label: 'All', count: tally.total },
    { value: 'fail', label: GRADE_TEXT.fail, count: tally.fail },
    { value: 'large', label: GRADE_TEXT.large, count: tally.large },
    { value: 'pass', label: GRADE_TEXT.pass, count: tally.pass },
  ];
  const noText = tally.total === 0 && data.unmeasured.length === 0;

  return (
    <>
      <Body flush>
        <Top>
          {props.tabs}
          <Readout
            value={tally.fail > 0 ? `${thousands(tally.fail)} of ${thousands(tally.total)}` : thousands(tally.total)}
            caption={tally.fail > 0 ? `text ${tally.total === 1 ? 'layer' : 'layers'} ${tally.fail === 1 ? 'fails' : 'fail'} ${LEVEL_TEXT[level]}` : `text ${tally.total === 1 ? 'layer' : 'layers'}${tally.total > 0 ? `, all pass ${LEVEL_TEXT[level]}` : ''}`}
            tone={tally.fail === 0 && tally.total > 0 ? 'success' : undefined}
          >
            <Segmented value={level} options={LEVELS} onChange={setLevel} />
          </Readout>
          {busy ? (
            <Progress value={applying || !scan.progress ? undefined : scan.progress.part} />
          ) : (
            <Meter
              parts={[
                { value: tally.fail, kind: 'fail', label: 'fail' },
                { value: tally.large, kind: 'warn', label: 'large only' },
                { value: tally.pass, kind: 'pass', label: 'pass' },
              ]}
            />
          )}
          {tally.total > 0 && <Chips value={filter} options={chips} onChange={setFilter} />}
        </Top>
        {noText && <Empty icon="text" title="No text here" hint="This scope has no visible text layers. Select a frame with text, then scan again." />}
        {tally.total > 0 && shown.length === 0 && <Empty icon="circle-check" title="Nothing in this group" hint={NONE_IN[filter as Grade]} />}
        <LongList
          key={`${filter}-${level}`}
          items={shown}
          row={(item) => {
            const { row, grade } = item;
            const isOpen = row.id === open;
            return (
              <div key={row.id} class={isOpen ? 'audit-open' : undefined}>
                <Row
                  lead={<Sample fg={row.fg} bg={row.bg} />}
                  title={row.name}
                  sub={row.measured ? `Measured at its weakest part · ${num(row.fontSize, 1)} px` : `${row.fg} on ${row.bg} · ${num(row.fontSize, 1)} px`}
                  hint={row.path}
                  selected={isOpen}
                  trail={
                    <>
                      <span class="k-strong">{shortRatio(row.ratio)}</span>
                      <Badge kind={GRADE_KIND[grade]}>{GRADE_TEXT[grade]}</Badge>
                    </>
                  }
                  onClick={() => {
                    setOpen(row.id);
                    scan.focus([row.id]);
                  }}
                />
                {isOpen && row.measured && <MeasuredDetail sample={samples.found[row.id]} need={requiredAt(level, row.large)} where={parentPath(row.path, row.name)} />}
                {isOpen && !row.measured && <Detail item={item} level={level} busy={busy} onApply={() => apply([row.id])} />}
              </div>
            );
          }}
        />
        {filter === 'all' && rest.length > 0 && (
          <>
            <SectionHeader inset title={samples.busy ? 'Measuring' : 'Not measured'} meta={thousands(rest.length)}>
              {!samples.busy && samples.left > 0 && (
                <Button size="s" onClick={samples.more}>
                  Measure {thousands(samples.left)}
                </Button>
              )}
            </SectionHeader>
            {rest.slice(0, 60).map((row) => (
              <Row
                key={row.id}
                lead={<IconTile icon="image" tone="neutral" />}
                title={row.name}
                sub={samples.failed[row.id] ? `${row.reason}. ${samples.failed[row.id]}` : row.reason}
                hint={row.path}
                selected={row.id === open}
                onClick={() => {
                  setOpen(row.id);
                  scan.focus([row.id]);
                }}
              />
            ))}
          </>
        )}
        <PairChecker layer={openItem ? { text: openItem.row.fg, back: openItem.row.bg } : null} />
        {!noText && (
          <div class="audit-end">
            <Notice>
              Plain colours are worked out from the frames and layers behind a text. Text over a picture or gradient is measured on the rendered pixels beside the letters, and its weakest 5% counts. Blend modes, masks and effects are only seen when measured. A fix sets a plain colour, so it detaches a colour style or variable.
              {data.hidden > 0 ? ` ${pluralize(data.hidden, 'hidden or empty text layer')} left out.` : ''}
            </Notice>
          </div>
        )}
      </Body>
      <Footer meta={scan.busy && scan.progress ? `${thousands(scan.progress.done)} layers checked` : `${data.scope.label} · ${pluralize(tally.total, 'text layer')}`}>
        <Button disabled={busy} onClick={scan.rescan}>
          {scanLabel(scan.moved, sel.count)}
        </Button>
        <Button variant="primary" disabled={busy || tally.fixable.length === 0} onClick={() => apply(tally.fixable)}>
          {tally.fixable.length > 0 ? `Fix ${thousands(tally.fixable.length)}` : 'Fix'}
        </Button>
      </Footer>
    </>
  );
}
