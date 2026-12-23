// Proofread, UI side: list the text that will be checked, send it to the model in chunks, then list the issues
// with the words they replace marked, and apply the ones you accept. The run itself is lib/proofread.ts runProofread;
// applying replaces exactly the span an issue names, and says so when the layer no longer contains it.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chip, Chips, Empty, Field, Footer, Icon, Notice, Progress, Row, SectionHeader, useSelection, useStored, useToast, type BadgeKind, type ChipOption } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { ModelStrip, hasKey, useLlmSettings } from '../components/KeySettings';
import { Marked, oneLine } from '../components/Marked';
import { StyleGuideRow, useStyleGuide } from '../components/StyleGuide';
import { useShow } from '../components/show';
import { leftOut } from '../components/variables';
import { askJson } from '../lib/llm';
import { ISSUE_KINDS, buildProofUnits, countKinds, fixesFor, groupIssues, proofChunks, runProofread, statusesFrom, type Issue, type IssueKind, type IssueStatus, type ProofGather, type ProofOutcome, type ProofReply } from '../lib/proofread';

interface Settings {
  language: string;
  style: boolean;
}

const DEFAULTS: Settings = { language: 'English', style: false };
/** Strings listed before the check. The rest are counted under the list. */
const LIST_ROWS = 100;
/** Characters shown before and after the marked words. Few before, so the mark is always in view. */
const LEAD = 12;
const TAIL = 48;

const KIND_LABEL: Record<IssueKind, string> = { spelling: 'Spelling', grammar: 'Grammar', punctuation: 'Punctuation', style: 'Style' };
const KIND_BADGE: Record<IssueKind, BadgeKind> = { spelling: 'fail', grammar: 'warn', punctuation: 'info', style: 'component' };
const STATUS: Record<Exclude<IssueStatus, 'open'>, { badge: BadgeKind; label: string; why: string }> = {
  applied: { badge: 'pass', label: 'Accepted', why: '' },
  dismissed: { badge: 'neutral', label: 'Dismissed', why: '' },
  stale: { badge: 'warn', label: 'Out of date', why: 'The layer no longer contains this text.' },
  font: { badge: 'warn', label: 'Font missing', why: 'A font this layer uses is not installed, so its text cannot be changed.' },
  gone: { badge: 'neutral', label: 'Layer deleted', why: 'The layer is no longer in the file.' },
};

function around(issue: Issue): { before: string; after: string } {
  const end = issue.start + issue.original.length;
  // Start at a word, not in the middle of one.
  let from = Math.max(0, issue.start - LEAD);
  while (from > 0 && from < issue.start && !/\s/.test(issue.text[from - 1])) from++;
  const to = Math.min(issue.text.length, end + TAIL);
  return { before: (from > 0 ? '…' : '') + issue.text.slice(from, issue.start), after: issue.text.slice(end, to) + (to < issue.text.length ? '…' : '') };
}

export function Proofread() {
  const toast = useToast();
  const show = useShow();
  const selection = useSelection();
  const [llm, setLlm, llmReady] = useLlmSettings();
  const [guide, setGuide] = useStyleGuide();
  const [stored, setStored] = useStored<Settings>('proofread.settings', DEFAULTS);
  const settings: Settings = { ...DEFAULTS, ...stored };
  const patch = (next: Partial<Settings>) => setStored({ ...settings, ...next });
  const [gathered, setGathered] = useState<ProofGather | null>(null);
  const [current, setCurrent] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [outcome, setOutcome] = useState<ProofOutcome | null>(null);
  const stop = useRef(false);

  // While issues are listed, clicking one selects its layer. That must not change what was checked.
  useEffect(() => {
    if (running || outcome) return;
    let alive = true;
    client.call('proofread.gather').then(
      (next) => alive && setGathered(next),
      (err: Error) => {
        if (!alive) return;
        setGathered(null);
        toast(err.message, true);
      },
    );
    return () => {
      alive = false;
    };
  }, [selection, running, outcome]);

  const units = useMemo(() => (gathered ? buildProofUnits(gathered.layers) : []), [gathered]);
  const requests = useMemo(() => proofChunks(units).length, [units]);

  const run = async () => {
    if (!gathered || units.length === 0) return;
    stop.current = false;
    setProgress({ done: 0, total: requests });
    setRunning(true);
    try {
      const result = await runProofread({
        layers: gathered.layers,
        language: settings.language,
        style: settings.style,
        guide,
        ask: (request) => askJson<ProofReply>(llm, request),
        onProgress: setProgress,
        cancelled: () => stop.current,
      });
      setOutcome(result);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'The check did not finish.', true);
    }
    setRunning(false);
  };

  if (outcome) return <Issues outcome={outcome} onBack={() => setOutcome(null)} />;

  const variables = gathered && gathered.bound > 0 ? `${leftOut(gathered.bound)} Changing the variable changes ${gathered.bound === 1 ? 'it' : 'them'}.` : '';
  const inSelection = gathered !== null && gathered.scope === 'selection';
  const where = inSelection ? pluralize(selection.count, 'selected layer') : selection.pageName || 'This page';
  return (
    <>
      <div class="copy-top">
        <div class="k-line">
          <Field icon="languages" value={settings.language} onInput={(language) => patch({ language })} placeholder="Language of the text" />
          <Chip selected={settings.style} title="Also flag wordy or unclear phrasing" onClick={() => patch({ style: !settings.style })}>
            Check style too
          </Chip>
        </div>
        {running && (
          <>
            <Progress value={progress.total > 1 ? progress.done / progress.total : undefined} />
            <span class="k-muted">
              Checking, request {Math.min(progress.done + 1, progress.total)} of {progress.total}
            </span>
          </>
        )}
        {gathered && gathered.truncated && <Notice kind="warn">There is a lot of text, so only the first part was read. Check it in smaller selections.</Notice>}
      </div>
      <Body flush>
        {gathered && gathered.layers.length === 0 && <Empty icon="text" title="No text to check" hint={variables || 'Select frames or text layers, or clear the selection to check the whole page.'} />}
        {gathered && gathered.layers.length > 0 && units.length === 0 && <Empty icon="text" title="Nothing to proofread" hint={`There are only numbers, symbols or placeholders here. ${variables}`.trim()} />}
        {units.length > 0 && (
          <>
            <SectionHeader inset title={`${pluralize(units.length, 'string')} to check`} meta={where} />
            {units.slice(0, LIST_ROWS).map((u) => (
              <Row
                key={u.key}
                lead={<Icon name="text" size={14} class="k-muted" />}
                title={oneLine(u.text)}
                sub={u.layers.length > 1 ? `${u.layers[0].path} and ${pluralize(u.layers.length - 1, 'more layer')}` : u.layers[0].path}
                hint={u.text}
                selected={current === u.key}
                onClick={() => {
                  setCurrent(u.key);
                  show(
                    u.layers.map((l) => l.id),
                    true,
                  );
                }}
              />
            ))}
            {units.length > LIST_ROWS && <div class="copy-note">And {units.length - LIST_ROWS} more.</div>}
            {gathered && gathered.hidden > 0 && <div class="copy-note">{pluralize(gathered.hidden, 'hidden layer')} left out.</div>}
            {variables !== '' && <div class="copy-note">{variables}</div>}
          </>
        )}
      </Body>
      <div class="copy-model copy-guide">
        <StyleGuideRow guide={guide} onChange={setGuide} disabled={running} />
      </div>
      <ModelStrip settings={llm} onChange={setLlm} ready={llmReady} disabled={running} note={units.length > 0 ? `Sent to api.anthropic.com in ${pluralize(requests, 'request')}` : 'Text goes to api.anthropic.com and nowhere else'} />
      <Footer meta={gathered ? (inSelection ? 'Checks the selection' : 'Checks the whole page') : ''}>
        {running ? (
          <Button
            onClick={() => {
              stop.current = true;
              toast('Stopping. Issues found so far will be listed.');
            }}
          >
            Stop
          </Button>
        ) : (
          <Button variant="primary" disabled={!hasKey(llm) || units.length === 0} onClick={run}>
            {units.length > 0 ? `Check ${pluralize(units.length, 'string')}` : 'Check'}
          </Button>
        )}
      </Footer>
    </>
  );
}

type Filter = 'all' | IssueKind;

/** The issues of one check, in layer order, to accept one by one, by kind, or all at once. */
function Issues(props: { outcome: ProofOutcome; onBack: () => void }) {
  const { outcome } = props;
  const toast = useToast();
  const show = useShow();
  const [status, setStatus] = useState<Record<string, IssueStatus>>({});
  const [filter, setFilter] = useState<Filter>('all');
  const [current, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);

  const issues = useMemo(() => {
    const out: Issue[] = [];
    for (const group of groupIssues(outcome.issues)) for (const issue of group.issues) out.push(issue);
    return out;
  }, [outcome]);
  const kinds = useMemo(() => countKinds(issues), [issues]);
  const statusOf = (issue: Issue): IssueStatus => status[issue.key] || 'open';
  const listed = issues.filter((i) => filter === 'all' || i.kind === filter);
  const open = listed.filter((i) => statusOf(i) === 'open');
  const accepted = issues.filter((i) => statusOf(i) === 'applied').length;
  const mark = (issue: Issue, next: IssueStatus) => setStatus({ ...status, [issue.key]: next });

  const accept = async (list: Issue[]) => {
    if (list.length === 0) return;
    setBusy(true);
    try {
      const report = await client.call('proofread.apply', { fixes: fixesFor(list) });
      setStatus((known) => ({ ...known, ...statusesFrom(report) }));
      const missed = report.stale.length + report.missingFont.length + report.gone.length;
      toast(`${pluralize(report.applied.length, 'fix', 'fixes')} applied${missed > 0 ? `, ${missed} could not be applied` : ''}`, report.applied.length === 0);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not apply the fixes.', true);
    }
    setBusy(false);
  };

  const options: Array<ChipOption<Filter>> = [{ value: 'all', label: 'All', count: issues.length }];
  for (const kind of ISSUE_KINDS) if (kinds[kind] > 0) options.push({ value: kind, label: KIND_LABEL[kind], count: kinds[kind] });

  return (
    <>
      <div class="copy-top">
        {issues.length > 0 && <Chips value={filter} options={options} onChange={setFilter} />}
        {outcome.stopped !== null && <Notice kind="warn">{outcome.stopped} Nothing else was sent.</Notice>}
        {outcome.cancelled && <Notice>Stopped. Issues found so far are listed.</Notice>}
        {outcome.stopped === null &&
          outcome.failures.map((f, i) => (
            <Notice kind="warn" key={i}>
              {pluralize(f.strings, 'string')} not checked. {f.message}
            </Notice>
          ))}
      </div>
      <Body flush>
        {outcome.stopped === null && issues.length === 0 && outcome.checked > 0 && <Empty icon="circle-check" title="No issues found" hint={`${pluralize(outcome.checked, 'string')} checked.`} />}
        {listed.map((issue) => {
          const state = statusOf(issue);
          const context = around(issue);
          const isCurrent = current === issue.key;
          return (
            <div key={issue.key}>
              <Row
                title={<Marked before={context.before} match={issue.original} after={context.after} />}
                sub={issue.suggestion === '' ? 'Remove this' : `Change to: ${oneLine(issue.suggestion)}`}
                hint={issue.path}
                selected={isCurrent}
                onClick={() => {
                  setCurrent(isCurrent ? '' : issue.key);
                  if (!isCurrent) show([issue.layerId]);
                }}
                trail={
                  state === 'open' ? (
                    <>
                      <Badge kind={KIND_BADGE[issue.kind]}>{KIND_LABEL[issue.kind]}</Badge>
                      <Button size="s" disabled={busy} onClick={() => accept([issue])}>
                        Accept
                      </Button>
                    </>
                  ) : (
                    <>
                      <Badge kind={STATUS[state].badge}>{STATUS[state].label}</Badge>
                      {state === 'dismissed' && (
                        <Button size="s" variant="quiet" onClick={() => mark(issue, 'open')}>
                          Undo
                        </Button>
                      )}
                    </>
                  )
                }
              />
              {isCurrent && (
                <div class="copy-under">
                  <span class="k-selectable">{state === 'open' || STATUS[state].why === '' ? issue.reason : STATUS[state].why}</span>
                  <div class="k-line">
                    <span class="k-muted k-grow k-clip" title={issue.path}>
                      {issue.path}
                    </span>
                    {state === 'open' && (
                      <Button size="s" variant="quiet" disabled={busy} onClick={() => mark(issue, 'dismissed')}>
                        Dismiss
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {outcome.unusable > 0 && <div class="copy-note">{pluralize(outcome.unusable, 'suggestion')} left out, because the words did not match the layer exactly.</div>}
      </Body>
      <Footer meta={issues.length > 0 ? `${open.length} open, ${accepted} accepted` : `${pluralize(outcome.checked, 'string')} checked`}>
        <Button disabled={busy} onClick={props.onBack}>
          New check
        </Button>
        {issues.length > 0 && (
          <Button variant="primary" disabled={busy || open.length === 0} onClick={() => accept(open)}>
            {open.length > 0 ? `Accept ${open.length}` : 'Accept'}
          </Button>
        )}
      </Footer>
    </>
  );
}
