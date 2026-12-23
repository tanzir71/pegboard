// Translate, UI side: pick languages, see the strings that will be sent, and follow each frame until it is done.
// The run itself is lib/translate.ts runTranslation; this file supplies the model call and the sandbox call.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chip, Empty, Field, Footer, Icon, IconButton, Notice, Progress, Row, SearchField, SectionHeader, Segmented, Thumb, Toggle, useOpenTool, useSelection, useStored, useToast } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { ModelStrip, hasKey, useLlmSettings } from '../components/KeySettings';
import { Glossary } from '../components/Glossary';
import { LanguageList } from '../components/LanguageList';
import { oneLine } from '../components/Marked';
import { StyleGuideRow, useStyleGuide } from '../components/StyleGuide';
import { useShow } from '../components/show';
import { leftOut } from '../components/variables';
import { LANGUAGES, addRecent, cleanCodes, filterLanguages, languageByCode, languageByName, type Language } from '../lib/languages';
import { askJson } from '../lib/llm';
import { IN_PLACE_ONE_LANGUAGE, buildJob, countRequests, parseKeepWords, runTranslation, sentText, type Formality, type FrameResult, type FrameStrings, type GatherResult, type GlossaryEntry, type TranslateOutcome, type TranslateReply } from '../lib/translate';

interface Settings {
  languages: string[];
  keep: string;
  inPlace: boolean;
  hidden: boolean;
  favourites: string[];
  recent: string[];
  formality: Formality;
  glossary: GlossaryEntry[];
}

const DEFAULTS: Settings = { languages: [], keep: '', inPlace: false, hidden: false, favourites: [], recent: [], formality: 'auto', glossary: [] };
/** Offered while nothing is picked yet, so the first choice is one click. */
const COMMON = ['es', 'fr', 'de', 'pt-BR', 'ja', 'ar'];
const OFFERED = 6;
/** Strings listed before "Show all", so the options stay in reach. */
const FIRST_ROWS = 5;

interface ListedString {
  id: string;
  text: string;
  frame: string;
  layers: number;
}

/** Every distinct string that will be sent, with the frame it was first seen in and how many layers use it. */
function listStrings(frames: ReadonlyArray<FrameStrings>, keys: ReadonlyMap<string, string>): ListedString[] {
  const byText = new Map<string, ListedString>();
  for (const frame of frames) {
    for (const s of frame.strings) {
      if (!keys.has(sentText(s))) continue;
      const known = byText.get(sentText(s));
      if (known) known.layers++;
      else byText.set(sentText(s), { id: s.id, text: s.text, frame: frame.name, layers: 1 });
    }
  }
  return Array.from(byText.values());
}

export function Translate() {
  const toast = useToast();
  const show = useShow();
  const selection = useSelection();
  const [llm, setLlm, llmReady] = useLlmSettings();
  const [guide, setGuide] = useStyleGuide();
  const [stored, setStored, ready] = useStored<Settings>('translate.settings', DEFAULTS);
  const settings: Settings = { ...DEFAULTS, ...stored };
  const patch = (next: Partial<Settings>) => setStored({ ...settings, ...next });
  const [gathered, setGathered] = useState<GatherResult | null>(null);
  const [filter, setFilter] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const [all, setAll] = useState(false);
  const [current, setCurrent] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  /** Frames written so far in this run, by frame id and language. */
  const [written, setWritten] = useState<Record<string, number>>({});
  const [runFrames, setRunFrames] = useState<FrameStrings[]>([]);
  const [outcome, setOutcome] = useState<TranslateOutcome | null>(null);
  const stop = useRef(false);

  useEffect(() => {
    if (!ready || running || outcome) return;
    let alive = true;
    client.call('translate.gather', { hidden: settings.hidden, inPlace: settings.inPlace }).then(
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
  }, [ready, selection, settings.hidden, settings.inPlace, running, outcome]);

  const codes = cleanCodes(settings.languages || []);
  const chosen = LANGUAGES.filter((l) => codes.indexOf(l.code) !== -1);
  const frames = gathered ? gathered.frames : [];
  const job = useMemo(() => buildJob(frames), [gathered]);
  const strings = useMemo(() => listStrings(frames, job.keyByText), [gathered, job]);
  const requests = countRequests(job, chosen.length);
  const tooMany = settings.inPlace && chosen.length > 1;
  const picking = browsing || filter.trim() !== '';
  // Your own languages first. The common ones are only there until you have some.
  const own = settings.favourites.concat(settings.recent.filter((c) => settings.favourites.indexOf(c) === -1));
  const offers = (own.length > 0 ? own : COMMON)
    .filter((code) => codes.indexOf(code) === -1)
    .map(languageByCode)
    .filter((l): l is Language => l !== null)
    .slice(0, OFFERED);

  const toggle = (language: Language) => {
    const on = codes.indexOf(language.code) !== -1;
    patch({ languages: on ? codes.filter((c) => c !== language.code) : cleanCodes(codes.concat(language.code)) });
  };

  const run = async () => {
    if (!gathered || chosen.length === 0 || job.units.length === 0 || tooMany) return;
    stop.current = false;
    setProgress({ done: 0, total: requests });
    setWritten({});
    setRunFrames(frames);
    setRunning(true);
    patch({ recent: addRecent(settings.recent, codes) });
    try {
      const result = await runTranslation({
        frames,
        languages: chosen,
        keep: parseKeepWords(settings.keep),
        inPlace: settings.inPlace,
        glossary: settings.glossary,
        formality: settings.formality,
        guide,
        ask: (request) => askJson<TranslateReply>(llm, request),
        apply: async (request) => {
          const applied = await client.call('translate.apply', request);
          setWritten((known) => ({ ...known, [`${request.frameId}:${request.language}`]: applied.changed }));
          return applied;
        },
        onProgress: setProgress,
        cancelled: () => stop.current,
      });
      setOutcome(result);
      const done = result.results.filter((r) => r.status === 'done');
      // One undo step for the whole run.
      if (done.length > 0) await client.call('copy.commit');
      const failed = result.results.filter((r) => r.status === 'failed').length;
      // Why a run stopped early is written at the top of the results.
      if (result.stopped === null) toast(`${pluralize(done.length, 'frame')} translated${failed > 0 ? `, ${failed} failed` : ''}`, done.length === 0);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'The translation did not finish.', true);
    }
    setRunning(false);
  };

  if (running) {
    // Languages run one after the other. A frame is written once every request for its language is back.
    const perLanguage = Math.max(1, progress.total / Math.max(1, chosen.length));
    const at = Math.min(chosen.length - 1, Math.floor(progress.done / perLanguage));
    const writing = progress.done > 0 && progress.done % perLanguage === 0 ? progress.done / perLanguage - 1 : -1;
    return (
      <>
        <div class="copy-top">
          <Progress value={progress.total > 0 ? progress.done / progress.total : 0} />
          <span class="k-muted">
            {chosen[at]?.name}, request {Math.min(progress.done + 1, progress.total)} of {progress.total}
          </span>
        </div>
        <Body flush>
          {chosen.map((l, i) => (
            <div key={l.code}>
              <SectionHeader inset title={l.name} />
              {runFrames.map((f) => {
                const changed = written[`${f.id}:${l.name}`];
                return (
                  <Row
                    key={f.id}
                    lead={<Thumb icon="frame" />}
                    title={f.name}
                    sub={changed !== undefined ? `${pluralize(changed, 'layer')} translated` : pluralize(f.strings.length, 'text layer')}
                    trail={changed !== undefined ? <Badge kind="pass">Done</Badge> : i === at || i === writing ? <Badge kind="info">Translating</Badge> : i > at ? <Badge>Waiting</Badge> : <Badge kind="warn">Not done</Badge>}
                  />
                );
              })}
            </div>
          ))}
        </Body>
        <Footer meta={`${Object.keys(written).length} of ${chosen.length * runFrames.length} frames done`}>
          <Button
            onClick={() => {
              stop.current = true;
              toast('Stopping. Frames that are complete are kept.');
            }}
          >
            Stop
          </Button>
        </Footer>
      </>
    );
  }

  if (outcome) return <Results outcome={outcome} onBack={() => setOutcome(null)} />;

  const top = (
    <div class="copy-top">
      <div class="k-line">
        <SearchField
          value={filter}
          placeholder={`Search ${LANGUAGES.length} languages`}
          onInput={setFilter}
          onEnter={() => {
            const first = filterLanguages(filter).filter((l) => codes.indexOf(l.code) === -1)[0];
            if (filter.trim() !== '' && first) toggle(first);
            setFilter('');
          }}
        />
        <IconButton icon="list" label="All languages" active={browsing} onClick={() => setBrowsing(!browsing)} />
      </div>
      {(chosen.length > 0 || (!picking && offers.length > 0)) && (
        <div class="k-chips">
          {chosen.map((l) => (
            <Chip key={l.code} selected title={`Remove ${l.name}`} onClick={() => toggle(l)}>
              {l.name}
              <Icon name="x" size={12} />
            </Chip>
          ))}
          {!picking &&
            offers.map((l) => (
              <Chip key={l.code} title={`Add ${l.name}`} onClick={() => toggle(l)}>
                <Icon name="plus" size={12} />
                {l.name}
              </Chip>
            ))}
        </div>
      )}
      {tooMany && <Notice kind="warn">{IN_PLACE_ONE_LANGUAGE}</Notice>}
      {gathered && gathered.truncated && <Notice kind="warn">The selection is very large, so only the first part was read. Translate it in smaller batches.</Notice>}
    </div>
  );

  if (picking) {
    return (
      <>
        {top}
        <Body flush>
          <LanguageList filter={filter} chosen={codes} favourites={settings.favourites} recent={settings.recent} onToggle={toggle} onFavourites={(favourites) => patch({ favourites })} />
        </Body>
        <Footer meta={chosen.length > 0 ? `${pluralize(chosen.length, 'language')} picked` : 'None picked'}>
          <Button
            variant="primary"
            onClick={() => {
              setFilter('');
              setBrowsing(false);
            }}
          >
            Done
          </Button>
        </Footer>
      </>
    );
  }

  return (
    <>
      <Body flush>
        {top}
        {gathered && frames.length === 0 && <Empty icon="frame" title="Select the frames to translate" hint="Each one gets a translated copy beside it, named after the language." />}
        {gathered && frames.length > 0 && strings.length === 0 && <Empty icon="text" title="No text to translate" hint="The selection holds only numbers, symbols or placeholders." />}

        {strings.length > 0 && (
          <>
            <SectionHeader inset title={pluralize(strings.length, 'string')} meta={frames.length === 1 ? frames[0].name : `in ${frames.length} frames`} />
            {(all ? strings : strings.slice(0, FIRST_ROWS)).map((s) => (
              <Row
                key={s.id}
                lead={<Icon name="text" size={14} class="k-muted" />}
                title={oneLine(s.text)}
                sub={s.layers > 1 ? `${s.frame} · used in ${s.layers} layers, sent once` : s.frame}
                hint={s.text}
                selected={current === s.id}
                onClick={() => {
                  setCurrent(s.id);
                  show([s.id], true);
                }}
              />
            ))}
            {strings.length > FIRST_ROWS && (
              <div class="copy-under">
                <Button variant="quiet" size="s" onClick={() => setAll(!all)}>
                  {all ? 'Show fewer' : `Show all ${strings.length}`}
                </Button>
              </div>
            )}
          </>
        )}

        {gathered && frames.length > 0 && (
          <>
            <SectionHeader inset title="Options" />
            <div class="copy-options">
              <Segmented
                label="Address"
                value={settings.formality}
                options={[
                  { value: 'auto', label: 'As fits' },
                  { value: 'formal', label: 'Formal' },
                  { value: 'informal', label: 'Informal' },
                ]}
                onChange={(formality) => patch({ formality })}
              />
              <Field label="Do not translate" value={settings.keep} onInput={(keep) => patch({ keep })} placeholder="Brand and product names" />
              <Toggle label="Translate in place, without a copy" checked={settings.inPlace} onChange={(inPlace) => patch({ inPlace })} />
              {gathered.bound > 0 && <div class="k-muted">{leftOut(gathered.bound)} A copy can change {gathered.bound === 1 ? 'it' : 'them'} too.</div>}
              <Toggle label="Include hidden layers" checked={settings.hidden} onChange={(hidden) => patch({ hidden })} />
            </div>
            <Glossary entries={settings.glossary} languages={chosen} onChange={(glossary) => patch({ glossary })} />
            <StyleGuideRow guide={guide} onChange={setGuide} />
          </>
        )}
      </Body>
      <ModelStrip
        settings={llm}
        onChange={setLlm}
        ready={llmReady}
        note={job.units.length > 0 && chosen.length > 0 ? `Sent to api.anthropic.com in ${pluralize(requests, 'request')}` : 'Text goes to api.anthropic.com and nowhere else'}
      />
      <Footer meta={frames.length > 0 ? pluralize(frames.length, 'frame') : 'Nothing selected'}>
        <Button variant="primary" disabled={!hasKey(llm) || chosen.length === 0 || job.units.length === 0 || tooMany} onClick={run}>
          {job.units.length > 0 && chosen.length > 0 ? `Translate ${pluralize(job.units.length, 'string')} to ${pluralize(chosen.length, 'language')}` : 'Translate'}
        </Button>
      </Footer>
    </>
  );
}

const STATUS_NOTE: Record<FrameResult['status'], (r: FrameResult) => string> = {
  done: (r) => `${pluralize(r.changed, 'layer')} translated${r.oneStyle > 0 ? `, ${r.oneStyle} lost mixed styles` : ''}${r.missingFont > 0 ? `, ${r.missingFont} kept for a missing font` : ''}${r.unmatched > 0 ? `, ${r.unmatched} not found again` : ''}`,
  nothing: () => 'No text to translate',
  failed: (r) => r.error,
};

/** What happened to every frame, language by language. */
function Results(props: { outcome: TranslateOutcome; onBack: () => void }) {
  const show = useShow();
  const open = useOpenTool();
  const { outcome } = props;
  const { results } = outcome;
  const [current, setCurrent] = useState('');
  const done = results.filter((r) => r.status === 'done');
  const targets = done.map((r) => r.targetId).filter((id): id is string => id !== null);
  const languages = results.map((r) => r.language).filter((name, i, list) => list.indexOf(name) === i);
  const notes = outcome.stopped !== null || outcome.cancelled || outcome.placeholderChanges > 0 || outcome.glossaryMisses > 0;
  const isRtl = (name: string) => (languageByName(name) || { rtl: false }).rtl === true;
  const turnAround = async (language: string) => {
    const ids = done.filter((r) => r.language === language && r.targetId !== null).map((r) => r.targetId as string);
    await client.call('copy.focus', { ids });
    // The translated frames are copies already, so they are turned around themselves.
    open('mirror', { inPlace: true });
  };

  return (
    <>
      {notes && (
        <div class="copy-top">
          {outcome.stopped !== null && <Notice kind="warn">{outcome.stopped} Nothing else was sent.</Notice>}
          {outcome.cancelled && <Notice>Stopped. Frames that were already complete were kept.</Notice>}
          {outcome.placeholderChanges > 0 && (
            <Notice kind="warn">
              {pluralize(outcome.placeholderChanges, 'translation')} changed or dropped a placeholder such as {'{name}'}. Check {outcome.placeholderChanges === 1 ? 'it' : 'them'} before handing off.
            </Notice>
          )}
          {outcome.glossaryMisses > 0 && <Notice kind="warn">{pluralize(outcome.glossaryMisses, 'translation')} may not use your set wording. It can also be the same word in another form.</Notice>}
        </div>
      )}
      <Body flush>
        {languages.map((language) => (
          <div key={language}>
            <SectionHeader inset title={language} meta={`${done.filter((r) => r.language === language).length} of ${results.filter((r) => r.language === language).length} done`} />
            {results
              .filter((r) => r.language === language)
              .map((r) => {
                const key = `${r.frameId}:${language}`;
                const target = r.targetId;
                return (
                  <Row
                    key={key}
                    lead={<Thumb icon="frame" />}
                    title={r.frame}
                    sub={r.status === 'failed' && r.error === outcome.stopped ? 'Not translated' : STATUS_NOTE[r.status](r)}
                    hint={r.error || STATUS_NOTE[r.status](r)}
                    selected={current === key}
                    onClick={
                      target
                        ? () => {
                            setCurrent(key);
                            show([target]);
                          }
                        : undefined
                    }
                    trail={r.status === 'done' ? <Badge kind={r.missingFont + r.unmatched + r.oneStyle > 0 ? 'warn' : 'pass'}>{r.missingFont + r.unmatched > 0 ? 'Partly done' : 'Done'}</Badge> : r.status === 'failed' ? <Badge kind="fail">Failed</Badge> : <Badge>Skipped</Badge>}
                  />
                );
              })}
            {isRtl(language) && done.some((r) => r.language === language) && (
              <Row
                lead={<Icon name="mirror" size={14} class="k-muted" />}
                title={`${language} reads from right to left`}
                sub="The layout can be turned around too"
                trail={
                  <Button size="s" onClick={() => turnAround(language)}>
                    Turn around
                  </Button>
                }
              />
            )}
          </div>
        ))}
      </Body>
      <Footer meta={`${done.length} of ${results.length} done`}>
        <Button onClick={props.onBack}>Back to strings</Button>
        {targets.length > 0 && (
          <Button variant="primary" onClick={() => show(targets)}>
            Select {pluralize(targets.length, 'frame')}
          </Button>
        )}
      </Footer>
    </>
  );
}
