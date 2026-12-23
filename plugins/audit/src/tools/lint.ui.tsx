// Lint, UI side: how many issues, then one row per layer that breaks a rule, filtered by rule. Rules are picked on their own list.
import { useState } from 'preact/hooks';
import { Body, Button, Chips, Empty, Footer, IconButton, IconTile, Meter, Notice, Progress, Readout, Row, SectionHeader, Thumb, useSelection, useStored, useToast, type ChipOption, type IconName, type Tone } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { firstHex, layersWithIssues, parentPath, RULE_SHORT, severityCounts } from '../components/model';
import { Failed, Loading, Top } from '../components/parts';
import { useScan } from '../components/scan';
import { DEFAULT_SWITCHES, ROW_CAP, RULES, boundShare, groupFindings, mergeSwitches, totalIssues, type Finding, type RuleDef, type RuleId, type RuleKind, type RuleSwitches } from '../lib/lint';
import { nextScope, scanLabel, scopeMeta, thousands } from '../lib/scope';

type Filter = 'all' | RuleId;

const RULE_ICON: Record<RuleId, IconName> = {
  unboundPaint: 'droplet',
  noTextStyle: 'text',
  defaultName: 'tag',
  hidden: 'eye-off',
  missingFont: 'circle-alert',
  emptyContainer: 'frame',
  fractional: 'ruler',
  lowOpacity: 'blend',
};
const KIND_TONE: Record<RuleKind, Tone> = { error: 'danger', warn: 'warning', info: 'neutral' };

/** The picture of a finding: the colour itself when the finding names one, else the rule's icon. */
function Lead(props: { rule: RuleDef; finding: Finding }) {
  const hex = props.rule.id === 'unboundPaint' ? firstHex(props.finding.detail) : null;
  return hex ? <Thumb color={hex} /> : <IconTile icon={RULE_ICON[props.rule.id]} tone={KIND_TONE[props.rule.kind]} />;
}

export function Lint() {
  const toast = useToast();
  const sel = useSelection();
  const [stored, setStored] = useStored<RuleSwitches>('lint.rules', DEFAULT_SWITCHES);
  const switches = mergeSwitches(stored);
  const scan = useScan((scope) => client.call('lint.scan', { scope }));
  const [filter, setFilter] = useState<Filter>('all');
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const data = scan.data;
  const busy = scan.busy || fixing;

  if (!data) {
    return (
      <>
        <Body flush>{scan.error && !scan.busy ? <Failed title="Could not check the layers" error={scan.error} onRetry={scan.rescan} /> : <Loading text="Checking layers" part={scan.progress ? scan.progress.part : undefined} />}</Body>
        <Footer meta={scan.progress ? `${thousands(scan.progress.done)} layers checked` : ''} />
      </>
    );
  }

  const issues = totalIssues(data.counts, switches);
  const layers = layersWithIssues(data.findings, switches);
  // Past the row cap some layers were never sent, so the panel cannot say how many are affected.
  const capped = RULES.some((r) => switches[r.id] && data.counts[r.id] > ROW_CAP);
  const severity = severityCounts(data.counts, switches);
  const share = boundShare(data.paints);
  const toRound = switches.fractional ? data.counts.fractional : 0;
  const groups = groupFindings(data, switches, 'all');
  // A rule that was switched off or came back clean has no chip, so fall back to everything.
  const active: Filter = filter !== 'all' && groups.some((g) => g.rule.id === filter) ? filter : 'all';
  const shown = active === 'all' ? groups : groups.filter((g) => g.rule.id === active);
  const chips: Array<ChipOption<Filter>> = [{ value: 'all' as Filter, label: 'All', count: issues }].concat(groups.map((g) => ({ value: g.rule.id as Filter, label: RULE_SHORT[g.rule.id], count: g.count })));
  const rulesOn = RULES.filter((r) => switches[r.id]).length;

  // Round every fractional layer in scope, or just one row's layer.
  const round = (only?: string) => {
    if (busy) return;
    const scope = nextScope(data.scope, false);
    setFixing(true);
    client.call('lint.round', only ? { scope: [only], shallow: true } : { scope }).then(
      (res) => {
        setFixing(false);
        if (res.rounded === 0) toast('Nothing was rounded. The layer may be gone, or a font may be missing.', true);
        else toast(`Rounded ${pluralize(res.rounded, 'layer')}${res.skipped > 0 ? `. ${res.skipped} skipped: a font is missing or Figma refused.` : ''}`);
        scan.run(scope);
      },
      (err: Error) => {
        setFixing(false);
        toast(err.message, true);
      },
    );
  };

  return (
    <>
      <Body flush>
        <Top>
          <Readout
            value={thousands(issues)}
            caption={issues > 0 && !capped ? `${issues === 1 ? 'issue' : 'issues'} in ${thousands(layers)} of ${pluralize(data.layers, 'layer')}` : `issues in ${pluralize(data.layers, 'layer')}`}
            tone={issues === 0 && data.layers > 0 ? 'success' : undefined}
          >
            <div class="audit-side">
              <IconButton icon="sliders" label={`Choose rules, ${rulesOn} of ${RULES.length} on`} active={picking} onClick={() => setPicking(!picking)} />
            </div>
          </Readout>
          {busy ? (
            <Progress value={fixing || !scan.progress ? undefined : scan.progress.part} />
          ) : (
            <Meter
              parts={[
                { value: severity.error, kind: 'fail', label: 'breaking the system' },
                { value: severity.warn, kind: 'warn', label: 'worth a look' },
                { value: severity.info, kind: 'rest', label: 'tidying' },
              ]}
            />
          )}
          {!picking && issues > 0 && <Chips value={active} options={chips} onChange={setFilter} />}
        </Top>
        {picking ? (
          <>
            <SectionHeader inset title="Rules" meta={`${rulesOn} of ${RULES.length} on`} />
            {RULES.map((rule) => (
              <Row
                key={rule.id}
                lead={<IconTile icon={RULE_ICON[rule.id]} tone={switches[rule.id] ? KIND_TONE[rule.kind] : 'neutral'} />}
                title={rule.title}
                sub={<span class="audit-wrap">{rule.hint}</span>}
                trail={<span class="k-data">{thousands(data.counts[rule.id])}</span>}
                checked={switches[rule.id]}
                onCheck={(on) => setStored({ ...switches, [rule.id]: on })}
              />
            ))}
          </>
        ) : (
          <>
            {issues === 0 && (
              <Empty
                icon={data.layers === 0 ? 'layers' : 'circle-check'}
                title={data.layers === 0 ? 'Nothing to check' : 'Nothing breaks the rules'}
                hint={data.layers === 0 ? 'This scope has no layers. Select a frame or open a page with content, then scan again.' : `Every rule that is switched on passes in ${pluralize(data.layers, 'layer')}.`}
              />
            )}
            {shown.map((group) => (
              <div key={group.rule.id}>
                {active === 'all' ? (
                  <SectionHeader inset title={group.rule.title} meta={thousands(group.count)} />
                ) : (
                  <div class="audit-hint">
                    {group.rule.hint}
                    {group.rule.id === 'unboundPaint' && share !== null ? ` ${share}% of fills and strokes here do use one.` : ''}
                  </div>
                )}
                {group.rows.map((f) => {
                  const key = `${f.rule}:${f.id}`;
                  const where = parentPath(f.path, f.name);
                  return (
                    <Row
                      key={key}
                      lead={<Lead rule={group.rule} finding={f} />}
                      title={f.name}
                      sub={f.detail && where ? `${f.detail} · ${where}` : f.detail || where || 'Top level'}
                      hint={f.path}
                      selected={open === key}
                      trail={
                        f.rule === 'fractional' ? (
                          <Button size="s" disabled={busy} onClick={() => round(f.id)}>
                            Round
                          </Button>
                        ) : undefined
                      }
                      onClick={() => {
                        setOpen(key);
                        scan.focus([f.id]);
                      }}
                    />
                  );
                })}
                {group.count > group.rows.length && (
                  <div class="audit-hint">
                    And {thousands(group.count - group.rows.length)} more. The first {ROW_CAP} are listed.
                  </div>
                )}
              </div>
            ))}
          </>
        )}
        {data.skipped.layers > 0 && (
          <div class="audit-end">
            <Notice>
              {thousands(data.skipped.layers)} {data.skipped.layers === 1 ? 'layer' : 'layers'} skipped: they sit inside {data.skipped.instances > 1 ? `${thousands(data.skipped.instances)} instances` : 'an instance'}. Fix those in their main components.
            </Notice>
          </div>
        )}
      </Body>
      <Footer meta={scan.busy && scan.progress ? `${thousands(scan.progress.done)} layers checked` : scopeMeta(data.scope, data.layers, 'layer')}>
        <Button disabled={busy} onClick={scan.rescan}>
          {scanLabel(scan.moved, sel.count)}
        </Button>
        <Button variant="primary" title={toRound > 0 ? `Round ${pluralize(toRound, 'fractional layer')} to whole pixels. The other rules need your judgement.` : 'Only fractional positions and sizes can be fixed from here'} disabled={busy || toRound === 0} onClick={() => round()}>
          {toRound > 0 ? `Fix ${thousands(toRound)}` : 'Fix'}
        </Button>
      </Footer>
    </>
  );
}
