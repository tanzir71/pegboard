// Rewrite, UI side: the selected texts with the room they have, then versions of each one beside the text as it stands.
// The run itself is lib/rewrite.ts runRewrite. Nothing is written until a version is chosen and applied.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Footer, Icon, Notice, NumberField, Progress, Row, SectionHeader, Segmented, Select, TextArea, copyText, useSelection, useStored, useToast } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { ModelStrip, hasKey, useLlmSettings } from '../components/KeySettings';
import { oneLine } from '../components/Marked';
import { StyleGuideRow, useStyleGuide } from '../components/StyleGuide';
import { useShow } from '../components/show';
import { UNTIES, leftOut } from '../components/variables';
import { askJson } from '../lib/llm';
import { DEFAULT_REWRITE, LOOSE, TASKS, TONES, limitsFor, rewritable, rewriteChunks, runRewrite, type LimitKind, type Measured, type RewriteGather, type RewriteLayer, type RewriteOptions, type RewriteOutcome, type RewriteReply, type Version } from '../lib/rewrite';

const LIMITS: ReadonlyArray<{ value: LimitKind; label: string }> = [
  { value: 'fit', label: 'Fit the layer' },
  { value: 'characters', label: 'Characters' },
  { value: 'lines', label: 'Lines' },
  { value: 'none', label: 'No limit' },
];
const VERB: Record<RewriteOptions['task'], string> = { rewrite: 'Rewrite', shorten: 'Shorten', lengthen: 'Lengthen', simplify: 'Simplify', grammar: 'Correct', tone: 'Rewrite', brief: 'Write' };

const ORDER = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];

/** Copy written from a brief when no layer is selected. It can be copied, there is nothing to fill. */
const LOOSE_LAYER: RewriteLayer = { id: LOOSE, name: '', path: '', text: '', room: null };

export function Rewrite() {
  const toast = useToast();
  const show = useShow();
  const selection = useSelection();
  const [llm, setLlm, llmReady] = useLlmSettings();
  const [guide, setGuide] = useStyleGuide();
  const [stored, setStored] = useStored<RewriteOptions>('rewrite.settings', DEFAULT_REWRITE);
  const options: RewriteOptions = { ...DEFAULT_REWRITE, ...stored };
  const patch = (next: Partial<RewriteOptions>) => setStored({ ...options, ...next });
  const [gathered, setGathered] = useState<RewriteGather | null>(null);
  const [current, setCurrent] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [made, setMade] = useState<{ layers: RewriteLayer[]; outcome: RewriteOutcome } | null>(null);
  const stop = useRef(false);

  // While versions are listed, a click selects a layer. That must not change what they were made for.
  useEffect(() => {
    if (running || made) return;
    let alive = true;
    client.call('rewrite.gather').then(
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
  }, [selection, running, made]);

  const brief = options.task === 'brief';
  const found = useMemo(() => (gathered ? rewritable(gathered.layers, options.task) : []), [gathered, options.task]);
  const layers = brief && found.length === 0 ? [LOOSE_LAYER] : found;
  const requests = rewriteChunks(layers, options.task).length;
  const ready = layers.length > 0 && (!brief || options.brief.trim() !== '');

  const ask = async (list: RewriteLayer[], seen?: Record<string, string[]>): Promise<RewriteOutcome> =>
    runRewrite({ layers: list, options, guide, seen, ask: (request) => askJson<RewriteReply>(llm, request), onProgress: setProgress, cancelled: () => stop.current });

  const run = async () => {
    stop.current = false;
    setProgress({ done: 0, total: requests });
    setRunning(true);
    try {
      setMade({ layers, outcome: await ask(layers) });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'The versions could not be written.', true);
    }
    setRunning(false);
  };

  if (made) return <Versions made={made} options={options} more={(layer, seen) => ask([layer], { [layer.id]: seen })} onBack={() => setMade(null)} />;

  return (
    <>
      <Body flush>
        <div class="copy-top">
          <Chips value={options.task} options={TASKS} onChange={(task) => patch({ task })} />
          {options.task === 'tone' && <Select label="Tone" value={options.tone} options={TONES} onChange={(tone) => patch({ tone })} />}
          {brief && <TextArea rows={2} value={options.brief} placeholder="Three pricing plan names for a design tool" onInput={(text) => patch({ brief: text })} />}
          {running && <Progress value={progress.total > 1 ? progress.done / progress.total : undefined} />}
          {gathered && gathered.truncated && <Notice kind="warn">Only the first {gathered.layers.length} text layers are read. Select fewer for the rest.</Notice>}
        </div>
        {gathered && found.length === 0 && !brief && gathered.bound === 0 && <Empty icon="text" title="Select the text to work on" hint="Pick text layers, or a frame to take all the text in it." />}
        {gathered && found.length === 0 && !brief && gathered.bound > 0 && <Empty icon="variable" title="This text comes from variables" hint={`${leftOut(gathered.bound)} Select a text layer itself to rewrite it anyway.`} />}
        {gathered && found.length === 0 && brief && <div class="copy-note">{gathered.bound > 0 ? leftOut(gathered.bound) : 'Nothing is selected.'} The versions can be copied. Select text layers to fill them instead.</div>}
        {found.length > 0 && (
          <>
            <SectionHeader inset title={pluralize(found.length, 'text layer')} meta={gathered && gathered.hidden > 0 ? `${gathered.hidden} hidden left out` : 'Characters'} />
            {found.map((layer) => {
              const limits = limitsFor(layer, options);
              const now = layer.text.trim().length;
              return (
                <Row
                  key={layer.id}
                  title={oneLine(layer.text) || 'Empty'}
                  sub={
                    <>
                      {layer.path}
                      {layer.bound && <span class="copy-why">{UNTIES}</span>}
                    </>
                  }
                  hint={layer.text}
                  selected={current === layer.id}
                  onClick={() => {
                    setCurrent(layer.id);
                    show([layer.id], true);
                  }}
                  trail={
                    <span class="copy-count" title={limits.characters === undefined ? 'Characters now' : 'Characters now, and the most that a new version may have'}>
                      {limits.characters === undefined ? now : `${now}, up to ${limits.characters}`}
                    </span>
                  }
                />
              );
            })}
            {gathered && gathered.bound > 0 && <div class="copy-note">{leftOut(gathered.bound)} Select a text layer itself to rewrite it anyway.</div>}
          </>
        )}
        <div class="copy-pad">
          <Select label="Length" value={options.limit} options={LIMITS} onChange={(limit) => patch({ limit, max: limit === 'lines' ? 1 : limit === 'characters' ? 40 : options.max })} />
          {(options.limit === 'characters' || options.limit === 'lines') && <NumberField label="At most" suffix={options.limit} value={options.max} min={1} max={options.limit === 'lines' ? 20 : 2000} onInput={(max) => patch({ max })} />}
          <Segmented
            label="Versions"
            value={String(options.count)}
            options={[
              { value: '3', label: '3' },
              { value: '4', label: '4' },
              { value: '5', label: '5' },
            ]}
            onChange={(count) => patch({ count: Number(count) })}
          />
        </div>
        <StyleGuideRow guide={guide} onChange={setGuide} disabled={running} />
      </Body>
      <ModelStrip settings={llm} onChange={setLlm} ready={llmReady} disabled={running} note={ready ? `Sent to api.anthropic.com in ${pluralize(requests, 'request')}` : 'Text goes to api.anthropic.com and nowhere else'} />
      <Footer meta={running ? 'Writing' : found.length > 0 ? `${options.count} versions each` : 'No text selected'}>
        {running ? (
          <Button
            onClick={() => {
              stop.current = true;
              toast('Stopping. Versions made so far will be listed.');
            }}
          >
            Stop
          </Button>
        ) : (
          <Button variant="primary" disabled={!hasKey(llm) || !ready} onClick={run}>
            {found.length > 0 ? `${VERB[options.task]} ${pluralize(found.length, 'text')}` : VERB[options.task]}
          </Button>
        )}
      </Footer>
    </>
  );
}

/** Versions of every text beside the text itself, to pick from. */
function Versions(props: { made: { layers: RewriteLayer[]; outcome: RewriteOutcome }; options: RewriteOptions; more: (layer: RewriteLayer, seen: string[]) => Promise<RewriteOutcome>; onBack: () => void }) {
  const toast = useToast();
  const show = useShow();
  const { layers, outcome } = props.made;
  const [versions, setVersions] = useState<Record<string, Version[]>>(outcome.versions);
  /** Layer id to the index of the chosen version. */
  const [picks, setPicks] = useState<Record<string, number>>({});
  /** What layers read now that a version was written into them. */
  const [written, setWritten] = useState<Record<string, string>>({});
  const [sizes, setSizes] = useState<Record<string, Array<Measured | null>>>({});
  const [busy, setBusy] = useState('');
  const loose = layers.length === 1 && layers[0].id === LOOSE;

  const measure = (list: Record<string, Version[]>) => {
    const items = Object.keys(list)
      .filter((id) => id !== LOOSE && list[id].length > 0)
      .map((id) => ({ id, texts: list[id].map((v) => v.text) }));
    if (items.length === 0) return;
    client.call('rewrite.measure', { items }).then(
      (all) => setSizes((known) => all.reduce((out, m) => ({ ...out, [m.id]: m.texts }), known)),
      () => undefined,
    );
  };
  useEffect(() => measure(outcome.versions), []);

  const answered = layers.filter((l) => (versions[l.id] || []).length > 0);
  const most = answered.reduce((max, l) => Math.max(max, versions[l.id].length), 0);
  const chosen = answered.filter((l) => picks[l.id] !== undefined);
  const every = answered.length > 0 && chosen.length === answered.length ? answered.map((l) => picks[l.id]).reduce((a, b) => (a === b ? a : -1)) : -1;

  const again = async (layer: RewriteLayer) => {
    setBusy(layer.id);
    try {
      const seen = (versions[layer.id] || []).map((v) => v.text);
      const next = await props.more(layer, seen);
      const got = next.versions[layer.id] || [];
      if (got.length === 0) toast(next.failures.length > 0 ? next.failures[0].message : 'No new versions came back.', true);
      else {
        // The chosen one stays on top, so nothing that was picked is lost.
        const kept = picks[layer.id] === undefined ? [] : [versions[layer.id][picks[layer.id]]];
        const list = { [layer.id]: kept.concat(got) };
        setVersions({ ...versions, ...list });
        if (kept.length > 0) setPicks({ ...picks, [layer.id]: 0 });
        measure(list);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No new versions could be written.', true);
    }
    setBusy('');
  };

  const apply = async () => {
    if (loose) {
      toast(copyText(versions[LOOSE][picks[LOOSE]].text) ? 'Copied' : 'Could not copy the text.', false);
      return;
    }
    setBusy('all');
    try {
      const report = await client.call('rewrite.apply', {
        changes: chosen.map((l) => ({ id: l.id, was: written[l.id] === undefined ? l.text : written[l.id], marked: versions[l.id][picks[l.id]].marked })),
      });
      const now = { ...written };
      const left = { ...picks };
      for (const id of report.applied) {
        now[id] = versions[id][picks[id]].text;
        delete left[id];
      }
      setWritten(now);
      setPicks(left);
      const notes = [
        report.stale.length > 0 ? `${report.stale.length} changed in the file since` : '',
        report.missingFont.length > 0 ? `${report.missingFont.length} with a missing font` : '',
        report.gone.length > 0 ? `${report.gone.length} deleted` : '',
      ].filter((s) => s !== '');
      toast(`${pluralize(report.applied.length, 'layer')} changed${notes.length > 0 ? `. Left alone: ${notes.join(', ')}` : ''}`, report.applied.length === 0);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not change the text.', true);
    }
    setBusy('');
  };

  return (
    <>
      <div class="copy-top">
        {answered.length > 1 && (
          <Chips
            value={String(every)}
            options={Array.from({ length: most }, (_, i) => ({ value: String(i), label: props.options.task === 'brief' ? `Set ${i + 1}` : `All ${ORDER[i]}` }))}
            onChange={(n) => {
              const next: Record<string, number> = {};
              for (const l of answered) next[l.id] = Math.min(Number(n), versions[l.id].length - 1);
              setPicks(next);
            }}
          />
        )}
        {outcome.stopped !== null && <Notice kind="warn">{outcome.stopped} Nothing else was sent.</Notice>}
        {outcome.cancelled && <Notice>Stopped. Versions made so far are listed.</Notice>}
        {outcome.stopped === null &&
          outcome.failures.map((f, i) => (
            <Notice kind="warn" key={i}>
              {pluralize(f.layers, 'text')} not answered. {f.message}
            </Notice>
          ))}
      </div>
      <Body flush>
        {layers.map((layer) => {
          const list = versions[layer.id];
          if (!list) return null;
          const now = written[layer.id] === undefined ? layer.text : written[layer.id];
          return (
            <div class={`copy-choice${loose ? ' is-loose' : ''}`} key={layer.id}>
              {!loose && (
                <button type="button" class="copy-choice-now" title={layer.path} onClick={() => show([layer.id])}>
                  <span>{now || 'Empty'}</span>
                  <span class="k-muted">{written[layer.id] === undefined ? `Now, ${pluralize(now.trim().length, 'character')}` : 'Applied'}</span>
                  {layer.bound && written[layer.id] === undefined && <span class="copy-why">{UNTIES}</span>}
                </button>
              )}
              <div class="copy-choice-list" role="radiogroup" aria-label={layer.path || 'Versions'}>
                {list.length === 0 && <span class="copy-version k-muted">{props.options.task === 'grammar' ? 'Nothing to correct.' : 'No version came back.'}</span>}
                {list.map((v, i) => {
                  const on = picks[layer.id] === i;
                  const size = sizes[layer.id] && sizes[layer.id][i];
                  return (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={on}
                      key={i}
                      class={`copy-version${on ? ' is-selected' : ''}`}
                      onClick={() => {
                        const next = { ...picks };
                        if (on) delete next[layer.id];
                        else next[layer.id] = i;
                        setPicks(next);
                      }}
                    >
                      <span>{v.text}</span>
                      <span class="copy-version-meta">
                        {size && size.lines > 1 ? `${v.text.trim().length} on ${size.lines} lines` : v.text.trim().length}
                        {size && size.cut ? <Badge kind="fail">Cut off</Badge> : v.over > 0 ? <Badge kind="warn">{v.over} over</Badge> : null}
                        {v.placeholder && <Badge kind="fail">Placeholder changed</Badge>}
                        {v.avoided.length > 0 && <Badge kind="warn">Uses {v.avoided[0]}</Badge>}
                        {v.oneStyle && <Badge kind="info">One style</Badge>}
                      </span>
                    </button>
                  );
                })}
                <div class="copy-quiet">
                  <Button size="s" variant="quiet" disabled={busy !== ''} onClick={() => again(layer)}>
                    <Icon name="refresh" size={12} />
                    {busy === layer.id ? 'Writing' : 'Other versions'}
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </Body>
      <Footer meta={loose ? '' : `${chosen.length} of ${answered.length} chosen`}>
        <Button disabled={busy !== ''} onClick={props.onBack}>
          Back
        </Button>
        <Button variant="primary" disabled={busy !== '' || chosen.length === 0} onClick={apply}>
          {loose ? 'Copy' : chosen.length > 0 ? `Apply ${chosen.length}` : 'Apply'}
        </Button>
      </Footer>
    </>
  );
}
