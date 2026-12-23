// Report, UI side: runs every check over one scope, shows a line per check with what it found, and hands the lot over as a page.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Footer, IconButton, IconTile, Meter, Notice, Progress, Readout, Row, copyText, safeName, saveFile, useOpenTool, useSelection, useStored, useToast, type BadgeKind, type IconName, type Tone } from '@ofp/kit';
import { client } from '../client';
import { Failed, Loading, Top } from '../components/parts';
import { FIRST_SAMPLES, sampleLayers, type Sampled } from '../components/sampling';
import { useScan } from '../components/scan';
import { measuredRow, type Level } from '../lib/contrast';
import { DEFAULT_SWITCHES, mergeSwitches, type RuleSwitches } from '../lib/lint';
import { VERDICT_TEXT, headingSection, lintSection, reportToMarkdown, shapeSection, tallyReport, textSection, touchSection, typeSection, type CheckId, type Report as Doc, type ReportSection, type Verdict } from '../lib/report';
import { nextScope, scanLabel, thousands, type ScopeArg, type ScopeInfo } from '../lib/scope';
import { DEFAULT_CHOICE, mergeChoice, type SystemChoice } from '../lib/system';
import type { MinSize } from '../lib/targets';

/** The tool behind each check, for its icon and for opening it. */
const CHECK: Record<CheckId, { tool: string; name: string; icon: IconName; view?: string }> = {
  text: { tool: 'contrast', name: 'Contrast', icon: 'contrast', view: 'text' },
  shapes: { tool: 'contrast', name: 'Contrast', icon: 'square', view: 'shapes' },
  touch: { tool: 'touch', name: 'Touch targets', icon: 'touch' },
  headings: { tool: 'annotate', name: 'Annotations', icon: 'heading', view: 'heading' },
  type: { tool: 'type', name: 'Type audit', icon: 'type-size' },
  lint: { tool: 'lint', name: 'Lint', icon: 'shield' },
};
const STEPS = ['Text contrast', 'Text over pictures', 'Icons and borders', 'Touch targets', 'Headings', 'Type', 'Lint'];
const BADGE: Record<Verdict, BadgeKind> = { pass: 'pass', warn: 'warn', fail: 'fail', none: 'neutral' };
const TONE: Record<Verdict, Tone> = { pass: 'success', warn: 'warning', fail: 'danger', none: 'neutral' };
/** Findings shown under an open check. The tool itself lists all of them. */
const SHOWN = 6;

interface Settings {
  level: Level;
  min: MinSize;
  rules: RuleSwitches;
  system: SystemChoice;
}

export function Report() {
  // The report judges by the same settings as the tools, so its numbers match theirs.
  const [level, , a] = useStored<Level>('contrast.level', 'aa');
  const [min, , b] = useStored<string>('touch.min', '44');
  const [rules, , c] = useStored<RuleSwitches>('lint.rules', DEFAULT_SWITCHES);
  const [system, , d] = useStored<SystemChoice>('lint.system', DEFAULT_CHOICE);
  if (!a || !b || !c || !d) {
    return (
      <Body flush>
        <Loading text="Reading the settings" />
      </Body>
    );
  }
  return <ReportPanel settings={{ level, min: (min === '24' ? 24 : min === '48' ? 48 : 44) as MinSize, rules: mergeSwitches(rules), system: mergeChoice(system) }} />;
}

const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function ReportPanel(props: { settings: Settings }) {
  const { settings } = props;
  const toast = useToast();
  const sel = useSelection();
  const openTool = useOpenTool();
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState<CheckId | null>(null);
  const [placing, setPlacing] = useState(false);
  const alive = useRef(true);
  useLayoutEffect(() => () => void (alive.current = false), []);

  const runAll = async (scope: ScopeArg): Promise<{ scope: ScopeInfo; report: Doc }> => {
    setStep(0);
    const text = await client.call('contrast.scan', { scope });
    // Every later check covers what the first one did, even when the selection moves meanwhile.
    const same = nextScope(text.scope, false);
    setStep(1);
    const over = text.unmeasured.filter((row) => row.reason !== 'No visible fill');
    const found: Record<string, Sampled> = {};
    await sampleLayers(over.slice(0, FIRST_SAMPLES).map((r) => r.id), (more) => Object.assign(found, more), () => alive.current);
    const rows = text.rows.slice();
    for (const row of over) if (found[row.id]) rows.push(measuredRow(row, found[row.id].measured));
    setStep(2);
    const shapes = await client.call('contrast.shapes', { scope: same });
    setStep(3);
    const touch = await client.call('touch.scan', { scope: same });
    setStep(4);
    const headings = await client.call('annotate.headings', { scope: same });
    setStep(5);
    const type = await client.call('type.scan', { scope: same });
    setStep(6);
    const lint = await client.call('lint.scan', { scope: same, system: settings.system });
    const sections: ReportSection[] = [
      textSection(rows, settings.level, over.filter((r) => !found[r.id]).length),
      shapeSection(shapes.rows, shapes.unmeasured.length),
      touchSection(touch.targets, settings.min),
      headingSection(headings.screens),
      typeSection(type.rows),
      lintSection(lint, settings.rules),
    ];
    return { scope: text.scope, report: { scope: text.scope.kind === 'page' ? sel.pageName || text.scope.label : text.scope.label, date: today(), sections } };
  };
  const scan = useScan(runAll);
  const data = scan.data;
  const busy = scan.busy || placing;

  // Open on the first check that failed, with its findings showing.
  useLayoutEffect(() => {
    if (!data) return;
    const first = data.report.sections.find((s) => s.verdict === 'fail') || data.report.sections.find((s) => s.verdict === 'warn');
    setOpen(first ? first.id : null);
  }, [data]);

  const part = (step + (scan.progress ? scan.progress.part : 0)) / STEPS.length;
  if (!data) {
    return (
      <>
        <Body flush>{scan.error && !scan.busy ? <Failed title="Could not finish the report" error={scan.error} onRetry={scan.rescan} /> : <Loading text={STEPS[step]} part={part} />}</Body>
        <Footer meta={`Check ${step + 1} of ${STEPS.length}`} />
      </>
    );
  }

  const { report } = data;
  const tally = tallyReport(report.sections);
  const checked = report.sections.length - tally.none;
  const found = tally.fail + tally.warn;
  const where = data.scope.kind === 'page' ? 'this page' : report.scope;
  const file = `audit-${safeName(report.scope).toLowerCase()}.md`;

  const place = () => {
    if (busy) return;
    setPlacing(true);
    client.call('report.place', { report, ids: data.scope.ids }).then(
      (res) => {
        setPlacing(false);
        toast(res.updated ? 'Updated the report on the canvas' : 'Placed the report on the canvas');
      },
      (err: Error) => {
        setPlacing(false);
        toast(err.message, true);
      },
    );
  };

  return (
    <>
      <Body flush>
        <Top>
          <Readout
            value={found > 0 ? `${tally.fail > 0 ? tally.fail : found} of ${checked}` : String(checked)}
            caption={tally.fail > 0 ? `checks ${tally.fail === 1 ? 'fails' : 'fail'} on ${where}` : found > 0 ? `checks need a look on ${where}` : checked > 0 ? `checks, all pass on ${where}` : 'checks had something to look at'}
            tone={found === 0 && checked > 0 ? 'success' : undefined}
          >
            <IconButton icon="copy" label="Copy as Markdown" onClick={() => (copyText(reportToMarkdown(report)) ? toast('Copied the report as Markdown') : toast('Could not copy', true))} />
            <IconButton
              icon="download"
              label="Save as Markdown"
              onClick={() => {
                saveFile(file, reportToMarkdown(report), 'text/markdown');
                toast(`Saved ${file}`);
              }}
            />
          </Readout>
          {busy ? (
            <Progress value={placing ? undefined : part} />
          ) : (
            <Meter
              parts={[
                { value: tally.fail, kind: 'fail', label: 'fail' },
                { value: tally.warn, kind: 'warn', label: 'to look at' },
                { value: tally.pass, kind: 'pass', label: 'pass' },
              ]}
            />
          )}
        </Top>
        {report.sections.map((s) => {
          const isOpen = s.id === open;
          const check = CHECK[s.id];
          return (
            <div key={s.id} class={isOpen ? 'audit-open' : undefined}>
              <Row
                lead={<IconTile icon={check.icon} tone={TONE[s.verdict]} />}
                title={s.title}
                sub={s.summary}
                selected={isOpen}
                trail={<Badge kind={BADGE[s.verdict]}>{s.verdict === 'none' ? 'None' : VERDICT_TEXT[s.verdict]}</Badge>}
                onClick={() => setOpen(isOpen ? null : s.id)}
              />
              {isOpen && (
                <div class="audit-detail">
                  {s.items.slice(0, SHOWN).map((item, i) => (
                    <button key={i} type="button" class="audit-finding" title={item.where} onClick={() => scan.focus(item.ids)}>
                      <span class="k-clip">{item.title}</span>
                      <span class="k-muted k-clip">{item.detail}</span>
                    </button>
                  ))}
                  {s.note && <span class="k-muted">{s.note}</span>}
                  <span class="audit-actions">
                    <Button size="s" onClick={() => openTool(check.tool, { view: check.view, scope: s.opens ? [s.opens] : nextScope(data.scope, false) })}>
                      {s.items.length > SHOWN ? `${thousands(Math.max(s.items.length, s.id === 'lint' ? 0 : s.found) - SHOWN)} more in ${check.name}` : `Open ${check.name}`}
                    </Button>
                  </span>
                </div>
              )}
            </div>
          );
        })}
        <div class="audit-end">
          <Notice>These checks find what a rule can find. Reading order, wording and how it feels with a screen reader still need a person.</Notice>
        </div>
      </Body>
      <Footer meta={scan.busy ? STEPS[step] : report.date}>
        <Button disabled={busy} onClick={scan.rescan}>
          {scanLabel(scan.moved, sel.count)}
        </Button>
        <Button variant="primary" disabled={busy} onClick={place}>
          Place report
        </Button>
      </Footer>
    </>
  );
}
