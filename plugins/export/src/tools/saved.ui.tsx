// Saved exports, UI side: every export kept in this file with its frames as they are now, run one by one or together.
import { Body, Button, Empty, Field, Footer, Icon, IconButton, Notice, Progress, cx, useBoot, useOpenTool, useToast, type FileEntry } from '@ofp/kit';
import { formatBytes, pluralize } from '@ofp/shared';
import { useEffect, useRef, useState } from 'preact/hooks';
import { client } from '../client';
import { Outcome } from '../components/Outcome';
import { fileBase } from '../lib/paths';
import { lostFrames, nameList, sinceLastRun, sinceText, whenText, type Ran, type SavedExport } from '../lib/saved';
import { scopeLabel } from '../lib/scope';
import type { LayerInfo } from '../lib/types';
import type { EditStart } from '../ui/frameset';
import { useTask } from '../ui/hooks';
import { pathGiver, sizeOf, type JobResult } from '../ui/jobs/job';
import { describeJob, findFrames, needsPassword, runSaved, type Found } from '../ui/jobs/run';
import { useThumbs } from '../ui/thumbs';
import { saveAll } from '../ui/zip';

/** Pictures on one card: this many px high, and as many as fit beside each other. */
const STRIP = { width: 300, height: 40, gap: 6, most: 8 };

const widthOf = (layer: LayerInfo) => Math.max(18, Math.min(120, (layer.width / layer.height) * STRIP.height));

/** The first frames that fit on the strip, with room for "+12" when there are more. */
function stripOf(layers: ReadonlyArray<LayerInfo>): LayerInfo[] {
  const out: LayerInfo[] = [];
  let used = 0;
  for (const layer of layers.slice(0, STRIP.most)) {
    const width = widthOf(layer) + STRIP.gap;
    if (used + width > STRIP.width - (out.length + 1 < layers.length ? 34 : 0)) break;
    used += width;
    out.push(layer);
  }
  return out;
}

interface CardProps {
  entry: SavedExport;
  found: Found | null;
  problem: string;
  thumbs: Record<string, string>;
  picked: boolean;
  onPick: () => void;
  password: string;
  onPassword: (text: string) => void;
  running: boolean;
  locked: boolean;
  progress: number;
  result: JobResult | null;
  /** The person was told which frames are gone, and the next press exports without them. */
  warned: boolean;
  onRun: () => void;
  onEdit: () => void;
  onRemove: () => void;
}

/** "14 frames · 2 new since yesterday" */
function status(entry: SavedExport, layers: ReadonlyArray<LayerInfo>): string {
  const { lastRun } = entry;
  const when = lastRun ? whenText(lastRun.at, Date.now()) : '';
  const changes = sinceText(sinceLastRun(layers, entry.seen));
  const last = changes !== '' ? `${changes} since ${lastRun ? when : 'it was saved'}` : lastRun ? `last run ${when}` : 'not run yet';
  return `${pluralize(layers.length, 'frame')} \u00b7 ${last}`;
}

function SavedCard(props: CardProps) {
  const { entry, found } = props;
  const [sure, setSure] = useState(false);
  const layers = found ? found.layers : [];
  const shown = stripOf(layers);
  const locked = needsPassword(entry);
  const lost = found ? lostFrames(entry, layers) : [];
  const { gone } = sinceLastRun(layers, found ? entry.seen : []);
  return (
    <div class={cx('export-saved', props.picked && 'is-picked')}>
      <div class="export-saved-head">
        <label class="k-check" title="Tick several to run them together">
          <input type="checkbox" aria-label={`Select ${entry.name}`} checked={props.picked} disabled={props.locked} onChange={props.onPick} />
          <span class="k-box">
            <Icon name="check" size={12} />
          </span>
        </label>
        <span class="export-saved-title">
          <span class="k-heading k-clip">{entry.name}</span>
          <span class="k-muted k-clip">
            {describeJob(entry)} {'\u00b7'} {entry.scope.kind === 'picked' ? 'Picked frames' : scopeLabel(entry.scope)}
          </span>
        </span>
        {sure ? (
          <>
            <Button size="s" onClick={() => setSure(false)}>
              Keep
            </Button>
            <Button size="s" variant="danger" onClick={props.onRemove}>
              Delete
            </Button>
          </>
        ) : (
          <span class="export-saved-tools">
            <IconButton size="s" icon="edit" label={`Change "${entry.name}"`} disabled={props.locked} onClick={props.onEdit} />
            <IconButton size="s" icon="trash" label={`Delete "${entry.name}"`} disabled={props.locked} onClick={() => setSure(true)} />
          </span>
        )}
      </div>
      {shown.length > 0 && (
        <div class="export-saved-strip">
          {shown.map((layer) => (
            <span key={layer.id} class="export-saved-page" style={{ width: `${widthOf(layer)}px`, backgroundImage: props.thumbs[layer.id] ? `url("${props.thumbs[layer.id]}")` : undefined }} title={layer.name} />
          ))}
          {layers.length > shown.length && <span class="k-muted">+{layers.length - shown.length}</span>}
        </div>
      )}
      {lost.length > 0 && !props.running && (
        <Notice kind="warn">
          Deleted or hidden, so not in the next run: {nameList(lost, 6)}.
        </Notice>
      )}
      {locked && props.picked && <Field label="Password" type="password" value={props.password} placeholder="For this PDF" disabled={props.locked} onInput={props.onPassword} />}
      {props.running ? (
        <Progress value={props.progress} />
      ) : (
        <div class="k-line k-between">
          <span class="k-muted k-clip" title={gone.length > 0 ? `Gone: ${nameList(gone, 12)}` : undefined}>
            {props.problem || (found ? status(entry, layers) : 'Looking for its frames…')}
          </span>
          <Button size="s" icon="play" disabled={props.locked || layers.length === 0 || (locked && props.password === '' && props.picked)} onClick={props.onRun}>
            {props.warned && lost.length > 0 ? 'Run without' : 'Run'}
          </Button>
        </div>
      )}
      {props.result && <Outcome result={props.result} noun={entry.tool === 'combine' ? 'frame' : 'file'} />}
    </div>
  );
}

export function Saved() {
  const toast = useToast();
  const boot = useBoot();
  const open = useOpenTool();
  const task = useTask();
  const [entries, setEntries] = useState<SavedExport[] | null>(null);
  const [found, setFound] = useState<Record<string, Found | string>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [running, setRunning] = useState('');
  const [results, setResults] = useState<Record<string, JobResult>>({});
  const [warned, setWarned] = useState<string[]>([]);
  const alive = useRef(true);

  const look = async (list: ReadonlyArray<SavedExport>) => {
    for (const entry of list) {
      let answer: Found | string;
      try {
        answer = await findFrames(entry);
      } catch (err) {
        answer = (err as Error).message;
      }
      if (!alive.current) return;
      setFound((all) => ({ ...all, [entry.id]: answer }));
    }
  };
  useEffect(() => {
    client.call('saved.list').then(
      (list) => {
        setEntries(list);
        look(list);
      },
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive.current = false;
    };
  }, []);

  const strips: LayerInfo[] = [];
  for (const entry of entries || []) {
    const answer = found[entry.id];
    if (answer && typeof answer !== 'string') for (const layer of stripOf(answer.layers)) if (!strips.some((l) => l.id === layer.id)) strips.push(layer);
  }
  const thumbs = useThumbs(strips, 0, 112);

  const run = async (asked: ReadonlyArray<SavedExport>) => {
    if (running !== '' || asked.length === 0) return;
    setRunning(asked[0].id);
    task.start(1, 'Looking for its frames');
    try {
      await runAll(asked);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      task.finish();
      setRunning('');
    }
  };

  const runAll = async (asked: ReadonlyArray<SavedExport>) => {
    // Somebody else may have changed or deleted one since this list was read.
    const latest = await client.call('saved.list');
    const known = new Map((entries || []).map((e) => [e.id, JSON.stringify(e)]));
    setEntries(latest);
    look(latest.filter((e) => known.get(e.id) !== JSON.stringify(e)));
    const chosen = latest.filter((e) => asked.some((a) => a.id === e.id));
    if (chosen.length === 0) throw new Error(asked.length === 1 ? `"${asked[0].name}" is no longer saved in this file.` : 'These exports are no longer saved in this file.');
    const waiting = chosen.find((e) => needsPassword(e) && !passwords[e.id]);
    if (waiting) {
      setPicked((ids) => (ids.indexOf(waiting.id) === -1 ? ids.concat(waiting.id) : ids));
      toast(`Type the password for "${waiting.name}" first.`, true);
      return;
    }
    // A file that quietly lacks a page is worse than one more click.
    const short = chosen.filter((e) => {
      const answer = found[e.id];
      return answer && typeof answer !== 'string' && warned.indexOf(e.id) === -1 && lostFrames(e, answer.layers).length > 0;
    });
    if (short.length > 0) {
      setWarned(warned.concat(short.map((e) => e.id)));
      toast(`Frames are missing from ${nameList(short.map((e) => `"${e.name}"`))}. Press again to export without them.`, true);
      return;
    }
    setResults({});
    const all: FileEntry[] = [];
    const free = pathGiver();
    const ran: Ran[] = [];
    for (const entry of chosen) {
      if (task.stopped()) break;
      setRunning(entry.id);
      try {
        const one = await runSaved(entry, boot.fileName, task, passwords[entry.id] || '');
        if (task.stopped()) break;
        const { files } = one.result;
        setResults((r) => ({ ...r, [entry.id]: one.result }));
        if (files.length === 0) continue;
        const folder = chosen.length > 1 && files.length > 1 ? `${fileBase(entry.name)}/` : '';
        for (const file of files) all.push({ name: free(folder + file.name), data: file.data });
        ran.push(one.ran);
      } catch (err) {
        setResults((r) => ({ ...r, [entry.id]: { files: [], expected: 0, made: 0, failed: [(err as Error).message], notes: [] } }));
      }
    }
    if (!alive.current) return;
    // Stop leaves out the export it was pressed in. The ones before it are finished, so they are saved.
    const stopped = task.stopped();
    if (all.length === 0) {
      if (!stopped) toast('Nothing could be exported.', true);
      return;
    }
    saveAll(`${fileBase(chosen.length === 1 ? chosen[0].name : boot.fileName, 'exports')}.zip`, all);
    const part = ran.length < chosen.length;
    toast(`${stopped ? 'Stopped. ' : ''}${part ? `${ran.length} of ${chosen.length} exports. ` : ''}Saved ${pluralize(all.length, 'file')}, ${formatBytes(sizeOf(all))}`, part && !stopped);
    // A run counts once its files are saved.
    let list = latest;
    for (const one of ran) list = await client.call('saved.ran', one);
    setEntries(list);
    look(list.filter((e) => ran.some((one) => one.id === e.id)));
  };

  if (!entries) return <Body />;
  if (entries.length === 0) {
    return (
      <Body>
        <Empty icon="history" title="Nothing saved yet" hint="Set up an export once, then press Save setup beside Export. It keeps the frames, their order, the settings and the file name. Everyone who opens this file can run it." />
        <div class="export-start">
          <Button onClick={() => open('combine')}>One file</Button>
          <Button onClick={() => open('batch')}>Batch export</Button>
        </div>
      </Body>
    );
  }

  const chosen = entries.filter((e) => picked.indexOf(e.id) !== -1);
  const targets = chosen.length > 0 ? chosen : entries;
  const now = entries.findIndex((e) => e.id === running);
  return (
    <>
      <Body>
        {entries.map((entry) => {
          const answer = found[entry.id];
          return (
            <SavedCard
              key={entry.id}
              entry={entry}
              found={answer && typeof answer !== 'string' ? answer : null}
              problem={typeof answer === 'string' ? answer : ''}
              thumbs={thumbs}
              picked={picked.indexOf(entry.id) !== -1}
              onPick={() => setPicked(picked.indexOf(entry.id) === -1 ? picked.concat(entry.id) : picked.filter((id) => id !== entry.id))}
              password={passwords[entry.id] || ''}
              onPassword={(text) => setPasswords({ ...passwords, [entry.id]: text })}
              running={running === entry.id}
              locked={running !== ''}
              progress={task.progress}
              result={results[entry.id] || null}
              warned={warned.indexOf(entry.id) !== -1}
              onRun={() => run([entry])}
              onEdit={() => open(entry.tool, { edit: entry } as EditStart)}
              onRemove={() =>
                client.call('saved.remove', { id: entry.id }).then((list) => {
                  setEntries(list);
                  setPicked(picked.filter((id) => id !== entry.id));
                })
              }
            />
          );
        })}
        {entries.length === 1 && <Notice>Saved in this Figma file, so anyone who opens it with Pegboard Export can run it.</Notice>}
      </Body>
      <Footer meta={running !== '' && now !== -1 ? `${entries[now].name} \u00b7 ${task.state.label}` : ''}>
        {running !== '' && <Button onClick={task.stop}>Stop</Button>}
        <Button variant="primary" disabled={running !== ''} onClick={() => run(targets)}>
          {chosen.length === 0 ? (entries.length === 1 ? 'Run it' : `Run all ${entries.length}`) : `Run ${pluralize(chosen.length, 'export')}`}
        </Button>
      </Footer>
    </>
  );
}
