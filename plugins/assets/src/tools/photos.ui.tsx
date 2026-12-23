// Photos, UI side: free photos from Openverse, or from Pexels with the person's own key, for the selected layers or as new ones.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, Chip, Chips, Empty, Field, Footer, IconButton, Notice, Progress, SearchField, Segmented, Select, useOpenTool, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { errorText } from '../components/hooks';
import { PhotoGrid } from '../components/PhotoGrid';
import { readyPicture } from '../components/photoBytes';
import {
  COLOURS, DAY_LIMIT, ORIENTATIONS, answerKey, cleanQuery, findAnswer, isSmall, keepAnswer, lastDay, maskKey, neededSize, placedSize, recentWords,
  type FreePhoto, type Kept, type Orientation, type PhotoAnswer, type PhotoQuery, type PhotoSource,
} from '../lib/freePhotos';
import { STARTER } from '../lib/photoStarter';
import { SearchRefused, loadPicture, searchPhotos } from '../net/freePhotos';
import { isAborted } from '../net/http';
import type { Target } from '../sandbox/targets';
import type { CreditMode, PhotoTargets } from './photos.main';

interface Prefs {
  source: PhotoSource;
  orientation: Orientation;
  colour: string;
  credit: CreditMode;
}

const DEFAULTS: Prefs = { source: 'openverse', orientation: 'any', colour: '', credit: 'none' };
const SOURCES: ReadonlyArray<Option<PhotoSource>> = [
  { value: 'openverse', label: 'Openverse' },
  { value: 'pexels', label: 'Pexels' },
];
const CREDITS: ReadonlyArray<Option<CreditMode>> = [
  { value: 'none', label: 'None' },
  { value: 'name', label: 'In name' },
  { value: 'text', label: 'As text' },
];
const SHAPES = ORIENTATIONS.map((o) => ({ value: o.id, label: o.label }));
const COLOUR_OPTIONS = [{ value: '', label: 'Any colour' }].concat(COLOURS.map((c) => ({ value: c, label: c === 'gray' ? 'Grey' : c.charAt(0).toUpperCase() + c.slice(1) })));
const NO_TARGETS: PhotoTargets = { layers: [], skipped: 0, holding: [] };
/** Pictures fetched at once. */
const LANES = 3;

interface Job {
  photo: FreePhoto;
  /** Null for a new layer. */
  layer: Target | null;
}

interface Report {
  /** Did not load and can be tried again. */
  failed: Job[];
  notes: string[];
  stopped: boolean;
}

function useTargets(round: number): PhotoTargets {
  const selection = useSelection();
  const [targets, setTargets] = useState<PhotoTargets>(NO_TARGETS);
  useEffect(() => {
    let alive = true;
    client.call('photos.targets').then(
      (next) => alive && setTargets(next),
      () => alive && setTargets(NO_TARGETS),
    );
    return () => {
      alive = false;
    };
  }, [selection, round]);
  return targets;
}

const fits = (p: FreePhoto, shape: Orientation) => shape === 'any' || (shape === 'square' ? Math.abs(p.width / p.height - 1) < 0.1 : shape === 'wide' ? p.width > p.height * 1.1 : p.height > p.width * 1.1);

export function Photos() {
  const toast = useToast();
  const openTool = useOpenTool();
  const [saved, setPrefs] = useStored<Prefs>('photos.prefs', DEFAULTS);
  const [kept, setKept, keptReady] = useStored<Kept[]>('photos.answers', []);
  const [times, setTimes] = useStored<number[]>('photos.searches', []);
  const [key, setKey] = useStored<string>('photos.pexelsKey', '');
  const prefs = { ...DEFAULTS, ...saved };
  const [words, setWords] = useState('');
  /** The search on screen, or null for the starter photos. */
  const [shown, setShown] = useState<{ query: PhotoQuery; pages: number; answer: PhotoAnswer } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; why: string } | null>(null);
  const [picked, setPicked] = useState<FreePhoto[]>([]);
  const [failed, setFailed] = useState<{ [id: string]: true }>({});
  const [attempt, setAttempt] = useState(0);
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [round, setRound] = useState(0);
  const targets = useTargets(round);
  const looking = useRef<AbortController | null>(null);
  const filling = useRef<AbortController | null>(null);

  // Leaving the panel stops whatever is on its way.
  useEffect(
    () => () => {
      looking.current?.abort();
      filling.current?.abort();
    },
    [],
  );

  const pexels = prefs.source === 'pexels';
  const recent = useMemo(() => recentWords(kept, prefs.source, Date.now()), [kept, prefs.source]);
  // Others on the same connection count too, so an answer of "no more" beats the count kept here.
  const left = problem && problem.why === 'limit' ? 0 : Math.max(0, DAY_LIMIT - lastDay(times, Date.now()).length);

  /** Shows a search: from this computer when it was made before, else from the source. */
  const look = async (query: PhotoQuery, page = 1) => {
    if (cleanQuery(query.text) === '') {
      setShown(null);
      setPicked([]);
      setProblem(null);
      return;
    }
    looking.current?.abort();
    const ctrl = new AbortController();
    looking.current = ctrl;
    const id = answerKey(query, page);
    const show = (answer: PhotoAnswer) => {
      if (page > 1 && shown) {
        const have = shown.answer.photos.map((p) => p.id);
        setShown({ query, pages: page, answer: { ...answer, photos: shown.answer.photos.concat(answer.photos.filter((p) => have.indexOf(p.id) === -1)) } });
      } else {
        setShown({ query, pages: page, answer });
        setPicked([]);
        setFailed({});
      }
    };
    setProblem(null);
    const known = findAnswer(kept, id, Date.now());
    if (known) {
      setBusy(false);
      show(known);
      return;
    }
    if (query.source === 'pexels' && !key) return;
    setBusy(true);
    try {
      const answer = await searchPhotos(query, page, key, ctrl.signal);
      if (query.source === 'openverse') setTimes(lastDay(times, Date.now()).concat(Date.now()));
      setKept(keepAnswer(kept, id, query.text, answer, Date.now()));
      show(answer);
    } catch (err) {
      if (isAborted(err)) return;
      setProblem({ text: errorText(err), why: err instanceof SearchRefused ? err.why : '' });
    }
    if (looking.current === ctrl) setBusy(false);
  };

  const queryNow = (over: Partial<Prefs> = {}): PhotoQuery => {
    const p = { ...prefs, ...over };
    return { source: p.source, text: words, orientation: p.orientation, colour: p.source === 'pexels' ? p.colour : '' };
  };
  const patch = (next: Partial<Prefs>) => {
    setPrefs({ ...prefs, ...next });
    // A filter applies to the search on screen. Text that was typed but not sent stays unsent.
    if (shown && !next.credit && !next.source) void look({ ...queryNow(next), text: shown.query.text });
  };

  const swap = (source: PhotoSource) => {
    looking.current?.abort();
    setBusy(false);
    setWords('');
    setShown(null);
    setPicked([]);
    setFailed({});
    setProblem(null);
    patch({ source });
  };

  const photos = shown ? shown.answer.photos : pexels ? [] : STARTER.filter((p) => fits(p, prefs.orientation));
  const ids = picked.map((p) => p.id);
  const toggle = (photo: FreePhoto) => setPicked(ids.indexOf(photo.id) !== -1 ? picked.filter((p) => p.id !== photo.id) : picked.concat(photo));
  const last = picked[picked.length - 1];
  const dark = photos.length > 0 && photos.every((p) => failed[p.id]);

  const start = async (jobs: Job[]) => {
    if (run || jobs.length === 0) return;
    const ctrl = new AbortController();
    filling.current = ctrl;
    setReport(null);
    setRun({ done: 0, total: jobs.length });
    const result: Report = { failed: [], notes: [], stopped: false };
    const count = { done: 0, ok: 0, refused: 0, small: 0, uncredited: 0 };
    let reason = '';
    const placed: string[] = [];
    // A photo used for several layers is fetched once.
    const fetched = new Map<string, Promise<Uint8Array>>();
    const fetchOnce = (photo: FreePhoto, width: number) => {
      const id = `${photo.id}/${width}`;
      let got = fetched.get(id);
      if (!got) {
        got = loadPicture(photo, width, ctrl.signal);
        fetched.set(id, got);
      }
      return got;
    };
    const one = async (job: Job) => {
      const { photo, layer } = job;
      const box = layer || placedSize(photo);
      const need = neededSize(photo, box);
      const picture = await readyPicture(await fetchOnce(photo, need.width), need);
      if (ctrl.signal.aborted) return;
      if (isSmall(picture, box)) count.small++;
      if (layer) {
        const res = await client.call('photos.fill', { id: layer.id, bytes: picture.bytes, photo, credit: prefs.credit });
        if (!res.ok) {
          count.refused++;
          reason = reason || res.reason;
          return;
        }
        if (!res.credited) count.uncredited++;
      } else {
        const size = placedSize(picture);
        const res = await client.call('photos.place', { bytes: picture.bytes, ...size, photo, credit: prefs.credit, after: placed[placed.length - 1] || '' });
        placed.push(res.id);
      }
      count.ok++;
    };
    let cursor = 0;
    const lane = async () => {
      while (cursor < jobs.length && !ctrl.signal.aborted) {
        const job = jobs[cursor++];
        try {
          await one(job);
        } catch (err) {
          if (isAborted(err)) return;
          result.failed.push(job);
          reason = reason || errorText(err);
        }
        count.done++;
        setRun({ done: count.done, total: jobs.length });
      }
    };
    // New layers go in one at a time, so they stand in the order they were picked.
    const lanes = jobs[0].layer ? Math.min(LANES, jobs.length) : 1;
    await Promise.all(Array.from({ length: lanes }, lane));
    try {
      if (count.ok > 0) await client.call('photos.commit', placed);
    } catch (err) {
      reason = reason || errorText(err);
    }
    result.stopped = ctrl.signal.aborted;
    if (result.failed.length > 0) result.notes.push(`${pluralize(result.failed.length, 'photo')} did not load. ${reason}`);
    if (count.refused > 0) result.notes.push(`${pluralize(count.refused, 'layer')} left as before. ${reason}`);
    if (count.small > 0) result.notes.push(`${pluralize(count.small, 'photo')} ${count.small === 1 ? 'is' : 'are'} smaller than the layer and may look soft. Openverse often has files about 1,000 px wide.`);
    if (count.uncredited > 0) result.notes.push(`No credit line for ${pluralize(count.uncredited, 'layer')}: nothing can be added inside an instance, or beside a photo with no room for text. Put it in the layer name instead.`);
    if (result.stopped) result.notes.unshift(`Stopped after ${pluralize(count.ok, 'photo')}.`);
    filling.current = null;
    setRun(null);
    setReport(result.notes.length > 0 ? result : null);
    if (count.ok > 0) toast(jobs[0].layer ? `Filled ${pluralize(count.ok, 'layer')}` : `Placed ${pluralize(count.ok, 'photo')}`);
    else if (!result.stopped) toast(reason || 'Nothing was placed.', true);
    setRound(round + 1);
  };

  const layers = targets.layers;
  const replacing = layers.length > 0 && targets.holding.length === layers.length;
  const fill = () => start(layers.map((layer, i) => ({ layer, photo: picked[i % picked.length] })));
  const place = () => start(picked.map((photo) => ({ layer: null, photo })));

  const needsKey = pexels && (!key || (problem !== null && problem.why === 'key'));
  const meta =
    layers.length === 0
      ? picked.length > 0
        ? 'New layers'
        : 'Pick photos'
      : replacing && layers.length === 1
        ? `${targets.holding[0].title}${targets.holding[0].creator ? ` by ${targets.holding[0].creator}` : ''}`
        : pluralize(layers.length, 'layer');

  return (
    <>
      <Body>
        <div class="k-stack">
          <SearchField value={words} placeholder={pexels ? 'Search Pexels' : 'Search free photos'} onInput={setWords} onEnter={() => void look(queryNow())} />
          <Segmented value={prefs.source} options={SOURCES} onChange={swap} />
          {!needsKey && <Chips value={prefs.orientation} options={SHAPES} onChange={(orientation) => patch({ orientation })} />}
          {!needsKey && pexels && <Select label="Colour" value={prefs.colour} options={COLOUR_OPTIONS} onChange={(colour) => patch({ colour })} />}
        </div>

        {(busy || run) && <Progress value={run ? run.done / run.total : undefined} />}
        {problem && <Notice kind="warn">{problem.text}</Notice>}
        {report && (
          <div class="k-stack">
            <Notice kind="warn">{report.notes.join(' ')}</Notice>
            {report.failed.length > 0 && (
              <Button block icon="refresh" disabled={!!run} onClick={() => start(report.failed)}>
                Try {pluralize(report.failed.length, 'photo')} again
              </Button>
            )}
          </div>
        )}

        {needsKey ? (
          <KeyForm onSave={(next) => { setKey(next); setProblem(null); }} />
        ) : dark ? (
          <Empty
            icon="offline"
            title={navigator.onLine ? 'The photos did not load' : 'Photos need a connection'}
            hint={navigator.onLine ? 'The site that has them did not answer. It may be busy.' : 'Your earlier searches are kept and open again as soon as there is one.'}
          >
            <div class="k-line assets-actions">
              <Button size="s" icon="refresh" onClick={() => { setFailed({}); setAttempt(attempt + 1); }}>
                Try again
              </Button>
              <Button size="s" icon="frame" onClick={() => openTool('placeholders', 'wireframe')}>
                Use wireframe boxes
              </Button>
            </div>
          </Empty>
        ) : shown && photos.length === 0 ? (
          <Empty icon="search" title={`Nothing for "${cleanQuery(shown.query.text)}"`} hint={prefs.orientation !== 'any' || shown.query.colour ? 'Try any shape and colour, or another word.' : 'Try a simpler word, in English.'} />
        ) : (
          <>
            {recent.length > 0 && !shown && (
              <div class="k-chips">
                {recent.map((w) => (
                  <Chip key={w} title={`Open the search for ${w} again`} onClick={() => { setWords(w); void look({ ...queryNow(), text: w }); }}>
                    {w}
                  </Chip>
                ))}
              </div>
            )}
            {photos.length > 0 && <PhotoGrid photos={photos} picked={ids} attempt={attempt} onPick={toggle} onFail={(id) => setFailed((f) => ({ ...f, [id]: true }))} />}
            {pexels && photos.length === 0 && !busy && keptReady && <Empty icon="search" title="Search Pexels" hint="Type a word and press Enter." />}
            {shown && shown.answer.more && (
              <Button block disabled={busy} onClick={() => void look(shown.query, shown.pages + 1)}>
                More photos
              </Button>
            )}
          </>
        )}

        {!needsKey && (
          <span class="k-muted">
            {pexels ? (
              <a class="assets-link" href="https://www.pexels.com" target="_blank" rel="noreferrer">
                Photos provided by Pexels
              </a>
            ) : (
              `Public domain and CC0 only, found through Openverse. ${left === 0 ? 'No searches' : pluralize(left, 'search', 'searches')} left today; the ones you made open again for free.`
            )}
          </span>
        )}
        {pexels && key && !needsKey && (
          <div class="k-line k-between">
            <span class="k-muted">{maskKey(key)}, kept on this computer</span>
            <Button size="s" icon="trash" onClick={() => { setKey(''); setShown(null); setPicked([]); toast('Removed the key from this computer'); }}>
              Remove key
            </Button>
          </div>
        )}
      </Body>
      {last && (
        <div class="assets-tray">
          <div class="k-line k-between">
            <span class="k-clip" title={last.title}>
              {last.creator || last.title}
              <span class="k-muted">{` · ${last.site} · ${last.license}`}</span>
            </span>
            {last.page && (
              <a class="assets-link" href={last.page} target="_blank" rel="noreferrer">
                Photo page
              </a>
            )}
            <IconButton size="s" icon="x" label="Clear the picked photos" onClick={() => setPicked([])} />
          </div>
          <Segmented label="Credit" value={prefs.credit} options={CREDITS} onChange={(credit) => patch({ credit })} />
        </div>
      )}
      <Footer meta={meta}>
        {run ? (
          <Button onClick={() => filling.current?.abort()}>Stop</Button>
        ) : (
          layers.length > 0 && (
            <Button disabled={picked.length === 0} onClick={place}>
              Place new
            </Button>
          )
        )}
        {layers.length > 0 ? (
          <Button variant="primary" disabled={!!run || picked.length === 0} onClick={fill}>
            {replacing ? `Replace ${layers.length === 1 ? 'photo' : pluralize(layers.length, 'photo')}` : `Fill ${pluralize(layers.length, 'layer')}`}
          </Button>
        ) : (
          <Button variant="primary" disabled={!!run || picked.length === 0} onClick={place}>
            {picked.length > 0 ? `Place ${pluralize(picked.length, 'photo')}` : 'Place photos'}
          </Button>
        )}
      </Footer>
    </>
  );
}

/** Takes the person's own key. It is written once and from then on only its last four characters are shown. */
function KeyForm(props: { onSave: (key: string) => void }) {
  const [value, setValue] = useState('');
  const key = value.trim();
  const good = /^[A-Za-z0-9]{20,}$/.test(key);
  return (
    <div class="k-stack">
      <Field type="password" label="Your key" value={value} placeholder="Pexels API key" onInput={setValue} onEnter={() => good && props.onSave(key)} />
      <Button block disabled={!good} onClick={() => props.onSave(key)}>
        Save key
      </Button>
      <span class="k-muted">
        Pexels gives everyone a{' '}
        <a class="assets-link" href="https://www.pexels.com/api/" target="_blank" rel="noreferrer">
          free key
        </a>
        . It is kept on this computer, sent to Pexels only, and can be removed here.
      </span>
    </div>
  );
}
