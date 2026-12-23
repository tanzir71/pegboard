// Lint, UI side: how many issues, then one row per layer that breaks a rule, with the variable or style that fixes it.
// Rules and the design system the layers are held against are picked on their own view.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Field, Footer, IconButton, IconTile, Meter, Notice, Progress, PropertyRow, Readout, Row, SectionHeader, Segmented, Thumb, Toggle, useSelection, useStored, useToast, type ChipOption, type IconName, type Tone } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { firstHex, layersWithIssues, parentPath, severityCounts } from '../components/model';
import { Failed, Loading, LongList, Top, ValueTile } from '../components/parts';
import { useScan } from '../components/scan';
import { DEFAULT_SWITCHES, GROUP_TEXT, ROW_CAP, RULES, boundShare, findingKey, groupFindings, mergeSwitches, totalIssues, type Finding, type RuleDef, type RuleGroup, type RuleId, type RuleKind, type RuleSwitches } from '../lib/lint';
import { nextScope, scanLabel, scopeMeta, thousands } from '../lib/scope';
import { DEFAULT_CHOICE, DEFAULT_SCALES, mergeChoice, scaleText, type ScaleId, type SystemChoice } from '../lib/system';
import type { SystemSources } from './system.main';

/** A group of rules has a chip of its own. One rule gets a chip once "Show all" has opened it. */
type Filter = 'all' | 'ignored' | `group:${RuleGroup}` | RuleId;
type Settings = 'rules' | 'system';

const RULE_ICON: Record<RuleId, IconName> = {
  unboundPaint: 'droplet',
  effects: 'layers2',
  opacity: 'blend',
  noTextStyle: 'text',
  textValues: 'type-size',
  missingFont: 'circle-alert',
  padding: 'frame',
  gap: 'rows',
  radius: 'square',
  strokeWidth: 'pen',
  size: 'scaling',
  fractional: 'ruler',
  detached: 'unlink',
  emptyContainer: 'bounding-box',
  hidden: 'eye-off',
  defaultName: 'tag',
  lowOpacity: 'eye',
};
const KIND_TONE: Record<RuleKind, Tone> = { error: 'danger', warn: 'warning', info: 'neutral' };
const GROUPS = Object.keys(GROUP_TEXT) as RuleGroup[];
const SCALE_TEXT: ReadonlyArray<[ScaleId, string]> = [
  ['space', 'Padding, gap'],
  ['radius', 'Radius'],
  ['stroke', 'Stroke width'],
  ['size', 'Size'],
  ['opacity', 'Opacity, %'],
  ['fontSize', 'Font size'],
];
/** With every rule on show, each one gets this many rows. Its chip opens the rest. */
const PREVIEW_ROWS = 4;

const ruleOf = (id: RuleId) => RULES.find((r) => r.id === id) as RuleDef;

/** The picture of a finding: the colour or the number itself, else the rule's icon. */
function Lead(props: { finding: Finding }) {
  const f = props.finding;
  const rule = ruleOf(f.rule);
  const hex = f.rule === 'unboundPaint' ? firstHex(f.detail) : null;
  if (hex) return <Thumb color={hex} />;
  if (f.value !== undefined) return <ValueTile>{f.value}</ValueTile>;
  return <IconTile icon={RULE_ICON[f.rule]} tone={KIND_TONE[rule.kind]} />;
}

/** "same as space/4", "nearest space/4, 16" */
function fixText(f: Finding): string {
  if (!f.fix) return '';
  if (f.fix.kind === 'round') return `rounds to ${f.fix.to}`;
  return f.fix.exact ? `same as ${f.fix.to}` : `nearest ${f.fix.to}${f.fix.value ? `, ${f.fix.value}` : ''}`;
}

export function Lint() {
  const [stored, setStored, ready] = useStored<SystemChoice>('lint.system', DEFAULT_CHOICE);
  // The first scan has to know the chosen system, so it waits the moment it takes to read the setting.
  if (!ready) return <Body flush><Loading text="Checking layers" /></Body>;
  return <LintPanel choice={mergeChoice(stored)} setChoice={setStored} />;
}

function LintPanel(props: { choice: SystemChoice; setChoice: (next: SystemChoice) => void }) {
  const toast = useToast();
  const sel = useSelection();
  const [stored, setStored] = useStored<RuleSwitches>('lint.rules', DEFAULT_SWITCHES);
  const switches = mergeSwitches(stored);
  const choice = useRef(props.choice);
  choice.current = props.choice;
  const scan = useScan((scope) => client.call('lint.scan', { scope, system: choice.current }));
  const [filter, setFilter] = useState<Filter>('all');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [stale, setStale] = useState(false);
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
  const groups = groupFindings(data, switches, 'all');
  const ignored = data.ignored || [];
  const ignoredCount = data.ignoredCount || 0;
  const inFilter = (rule: RuleDef, f: Filter) => f === 'all' || f === rule.id || f === `group:${rule.group}`;
  // A rule that was switched off or came back clean has no chip, so fall back to everything.
  const active: Filter = (filter === 'ignored' && ignoredCount > 0) || groups.some((g) => inFilter(g.rule, filter)) ? filter : 'all';
  const shown = groups.filter((g) => inFilter(g.rule, active));
  const single = shown.length === 1 && active !== 'all';
  const chips: Array<ChipOption<Filter>> = [{ value: 'all', label: 'All', count: issues }];
  for (const group of GROUPS) {
    const count = groups.reduce((sum, g) => sum + (g.rule.group === group ? g.count : 0), 0);
    if (count > 0) chips.push({ value: `group:${group}`, label: GROUP_TEXT[group], count });
  }
  const opened = groups.find((g) => g.rule.id === active);
  if (opened) chips.push({ value: opened.rule.id, label: opened.rule.short, count: opened.count });
  if (ignoredCount > 0) chips.push({ value: 'ignored', label: 'Ignored', count: ignoredCount });
  const rulesOn = RULES.filter((r) => switches[r.id]).length;

  // The footer fixes what is on show, and only what looks the same afterwards. Everything else is decided row by row.
  const safe = data.safe;
  const safeRules = safe ? shown.map((g) => g.rule.id).filter((id) => safe[id] > 0) : [];
  const safeCount = safe ? safeRules.reduce((sum, id) => sum + safe[id], 0) : 0;

  const act = (work: Promise<string | null>) => {
    if (busy) return;
    const scope = nextScope(data.scope, false);
    setFixing(true);
    work.then(
      (text) => {
        setFixing(false);
        if (text) toast(text);
        else toast('Nothing changed. The layer may be gone, or a font may be missing.', true);
        scan.run(scope);
      },
      (err: Error) => {
        setFixing(false);
        toast(err.message, true);
      },
    );
  };
  const fix = (what: { rules?: RuleId[]; like?: string; ids?: string[] }) => {
    if (busy) return;
    act(client.call('lint.fix', { scope: nextScope(data.scope, false), system: choice.current, ...what }).then((res) => (res.fixed === 0 ? null : `Fixed ${pluralize(res.fixed, 'value')} on ${pluralize(res.layers, 'layer')}${res.skipped > 0 ? `. ${res.skipped} skipped: a font is missing or Figma refused.` : ''}`)));
  };
  const ignore = (f: Finding, on: boolean) => {
    if (busy) return;
    act(client.call('lint.ignore', { ids: [f.id], rule: f.rule, on }).then((n) => (n === 0 ? null : on ? `${ruleOf(f.rule).title} is ignored on ${f.name}` : `${f.name} is checked again`)));
  };
  const closeSettings = () => {
    setSettings(null);
    if (stale) scan.run(nextScope(data.scope, scan.moved));
    setStale(false);
  };

  const row = (f: Finding) => {
    const key = findingKey(f);
    const where = parentPath(f.path, f.name);
    const selected = open === key;
    const alike = f.like && data.likes ? data.likes[f.like] || 1 : 1;
    const quiet = active === 'ignored';
    const lines = [f.detail || (quiet ? ruleOf(f.rule).title : ''), fixText(f) || where].filter((t) => t !== '');
    return (
      <div key={key} class={selected ? 'audit-open' : undefined}>
        <Row
          lead={<Lead finding={f} />}
          title={f.name}
          sub={lines.join(', ') || 'Top level'}
          hint={f.path}
          selected={selected}
          trail={
            quiet ? (
              <Button size="s" disabled={busy} onClick={() => ignore(f, false)}>
                Check again
              </Button>
            ) : f.fix ? (
              <Button size="s" disabled={busy} title={fixText(f)} onClick={() => fix({ ids: [f.id], like: f.like })}>
                {f.fix.kind === 'round' ? 'Round' : 'Apply'}
              </Button>
            ) : undefined
          }
          onClick={() => {
            setOpen(selected ? null : key);
            scan.focus([f.id]);
          }}
        />
        {selected && !quiet && (
          <div class="audit-detail">
            {f.fix && f.fix.kind !== 'round' && (
              <span class="audit-swap">
                {f.fix.hex && <Thumb color={f.fix.hex} size={16} />}
                <span class="k-grow k-clip">{f.fix.to}</span>
                <Badge kind={f.fix.exact ? 'pass' : 'warn'}>{f.fix.exact ? 'Looks the same' : f.fix.value ? `Becomes ${f.fix.value}` : `Becomes ${f.fix.to}`}</Badge>
              </span>
            )}
            {where && f.fix && <span class="k-muted">{where}</span>}
            <span class="audit-actions">
              {alike > 1 && (
                <Button size="s" disabled={busy} title={`Every place in ${data.scope.label.toLowerCase()} with this value and this fix`} onClick={() => fix({ like: f.like })}>
                  Fix all {thousands(alike)} like this
                </Button>
              )}
              <Button size="s" variant="quiet" disabled={busy} title={`Remembered on the layer. Listed under Ignored, where it can be undone.`} onClick={() => ignore(f, true)}>
                Ignore here
              </Button>
            </span>
          </div>
        )}
      </div>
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
              <IconButton icon="sliders" label={`Rules and system, ${rulesOn} of ${RULES.length} rules on`} active={settings !== null} onClick={() => (settings === null ? setSettings('rules') : closeSettings())} />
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
          {settings === null && chips.length > 1 && <Chips value={active} options={chips} onChange={setFilter} />}
          {settings !== null && (
            <Segmented
              value={settings}
              options={[
                { value: 'rules', label: 'Rules' },
                { value: 'system', label: 'System' },
              ]}
              onChange={setSettings}
            />
          )}
        </Top>
        {settings === 'rules' &&
          GROUPS.map((group) => (
            <div key={group}>
              <SectionHeader inset title={GROUP_TEXT[group]} />
              {RULES.filter((r) => r.group === group).map((rule) => (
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
            </div>
          ))}
        {settings === 'system' && (
          <SystemView
            choice={props.choice}
            onChange={(next) => {
              props.setChoice(next);
              setStale(true);
            }}
          />
        )}
        {settings === null && (
          <>
            {issues === 0 && active === 'all' && (
              <Empty
                icon={data.layers === 0 ? 'layers' : 'circle-check'}
                title={data.layers === 0 ? 'Nothing to check' : 'Nothing breaks the rules'}
                hint={data.layers === 0 ? 'This scope has no layers. Select a frame or open a page with content, then scan again.' : `Every rule that is switched on passes in ${pluralize(data.layers, 'layer')}.`}
              />
            )}
            {active === 'ignored' && (
              <>
                <div class="audit-hint">Remembered on each layer, for everyone who runs this check.</div>
                <LongList items={ignored} row={row} />
              </>
            )}
            {shown.map((group) => (
              <div key={group.rule.id}>
                <SectionHeader inset title={group.rule.title} meta={thousands(group.count)} />
                {single && (
                  <div class="audit-hint">
                    {group.rule.hint}
                    {group.rule.id === 'unboundPaint' && share !== null ? ` ${share}% of fills and strokes here do use one.` : ''}
                  </div>
                )}
                {single ? <LongList items={group.rows} row={row} /> : group.rows.slice(0, PREVIEW_ROWS).map(row)}
                {!single && group.count > PREVIEW_ROWS && (
                  <div class="audit-more">
                    <Button size="s" onClick={() => setFilter(group.rule.id)}>
                      Show all {thousands(group.count)}
                    </Button>
                  </div>
                )}
                {single && group.count > group.rows.length && (
                  <div class="audit-hint">
                    And {thousands(group.count - group.rows.length)} more. The first {ROW_CAP} are listed.
                  </div>
                )}
              </div>
            ))}
            {(data.skipped.layers > 0 || (data.system && data.system.notes.length > 0)) && (
              <div class="audit-end">
                {data.system && data.system.notes.map((note) => <Notice key={note}>{note}</Notice>)}
                {data.skipped.layers > 0 && (
                  <Notice>
                    {thousands(data.skipped.layers)} {data.skipped.layers === 1 ? 'layer' : 'layers'} skipped: they sit inside {data.skipped.instances > 1 ? `${thousands(data.skipped.instances)} instances` : 'an instance'}. Fix those in their main components.
                  </Notice>
                )}
              </div>
            )}
          </>
        )}
      </Body>
      {settings !== null ? (
        <Footer meta={settings === 'rules' ? `${rulesOn} of ${RULES.length} rules on` : systemMeta(data.system)}>
          <Button variant="primary" onClick={closeSettings}>
            {stale ? 'Check again' : 'Done'}
          </Button>
        </Footer>
      ) : (
        <Footer meta={scan.busy && scan.progress ? `${thousands(scan.progress.done)} layers checked` : scopeMeta(data.scope, data.layers, 'layer')}>
          <Button disabled={busy} onClick={scan.rescan}>
            {scanLabel(scan.moved, sel.count)}
          </Button>
          <Button
            variant="primary"
            title={safeCount > 0 ? 'Binds values that already equal a variable or style, and rounds fractions. Nothing looks different afterwards.' : 'Nothing here can be fixed without a visible change. Open a row to decide.'}
            disabled={busy || safeCount === 0}
            onClick={() => fix({ rules: safeRules })}
          >
            {safeCount > 0 ? `Fix ${thousands(safeCount)}` : 'Fix'}
          </Button>
        </Footer>
      )}
    </>
  );
}

function systemMeta(system: { colours: number; numbers: number; styles: number } | undefined): string {
  return system ? `${pluralize(system.colours + system.numbers, 'variable')}, ${pluralize(system.styles, 'style')}` : '';
}

/** Which collections and libraries count, and the scales used where they say nothing. */
function SystemView(props: { choice: SystemChoice; onChange: (next: SystemChoice) => void }) {
  const [sources, setSources] = useState<SystemSources | null>(null);
  const [error, setError] = useState('');
  const { choice, onChange } = props;
  useEffect(() => {
    client.call('lint.system').then(setSources, (err: Error) => setError(err.message));
  }, []);
  if (error) return <Empty icon="alert" title="Could not read the variables" hint={error} />;
  if (!sources) return <Loading text="Reading collections" />;

  const ids = sources.collections.map((c) => c.id);
  const isOn = (id: string) => choice.collections === null || choice.collections.indexOf(id) !== -1;
  const pickLocal = (id: string, on: boolean) => {
    const next = ids.filter((other) => (other === id ? on : isOn(other)));
    // Everything ticked is stored as "all", so a collection made later counts too.
    onChange({ ...choice, collections: next.length === ids.length ? null : next });
  };
  return (
    <>
      <SectionHeader inset title="Collections in this file" />
      {sources.collections.length === 0 && <div class="audit-hint">This file has no variables. Its styles and the scales below are used.</div>}
      {sources.collections.map((c) => (
        <Row
          key={c.id}
          lead={<IconTile icon="variable" tone={isOn(c.id) ? 'brand' : 'neutral'} />}
          title={c.name}
          sub={[c.colours > 0 && pluralize(c.colours, 'colour'), c.numbers > 0 && pluralize(c.numbers, 'number'), c.modes.length > 1 && c.modes.join(' and ')].filter(Boolean).join(' · ') || 'No colours or numbers'}
          checked={isOn(c.id)}
          onCheck={(on) => pickLocal(c.id, on)}
        />
      ))}
      <SectionHeader inset title="Libraries" />
      {sources.libraryNote && <div class="audit-hint">{sources.libraryNote}</div>}
      {sources.libraries.map((l) => {
        const on = choice.libraries.indexOf(l.key) !== -1;
        return <Row key={l.key} lead={<IconTile icon="bookmark" tone={on ? 'brand' : 'neutral'} />} title={l.name} sub={l.library} checked={on} onCheck={(next) => onChange({ ...choice, libraries: next ? choice.libraries.concat(l.key) : choice.libraries.filter((k) => k !== l.key) })} />;
      })}
      <div class="audit-end">
        <Toggle label="Report raw values that equal a variable" checked={choice.strict} onChange={(strict) => onChange({ ...choice, strict })} />
      </div>
      <SectionHeader inset title="Scales without variables" />
      <div class="audit-hint">Used for a kind of value the ticked collections have no variable for. 4n means every multiple of 4.</div>
      <div class="audit-end">
        {SCALE_TEXT.map(([id, label]) => (
          <PropertyRow key={id} label={label}>
            <Field value={scaleText(choice, id)} placeholder={DEFAULT_SCALES[id]} onInput={(v) => onChange({ ...choice, scales: { ...choice.scales, [id]: v } })} />
          </PropertyRow>
        ))}
      </div>
    </>
  );
}
