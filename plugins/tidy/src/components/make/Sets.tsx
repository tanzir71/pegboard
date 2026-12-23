// The Find tab of Make components: sets of similar layers as strips of pictures, and one set opened up with what
// every member keeps, what it cannot keep, and the properties its differences could become.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Checkbox, Empty, Field, Footer, IconButton, Notice, Progress, Row, SectionHeader, Segmented, Stage, Thumb, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { client } from '../../client';
import { LongList } from '../LongList';
import type { Kept } from '../../lib/carry';
import { countOf, dots, formatCount } from '../../lib/labels';
import type { CompareResult, FindResult, SimilarSet } from '../../tools/components.main';
import { percent, useThumbs } from './thumbs';

type Where = 'page' | 'selection';
const WHERE: ReadonlyArray<Option<Where>> = [
  { value: 'page', label: 'This page' },
  { value: 'selection', label: 'Selection' },
];
/** Members this sure are ticked when a set is opened. */
const SURE = 0.75;
const STRIP = { width: 336, height: 56, gap: 6, more: 40 };

export function Sets() {
  const sel = useSelection();
  const toast = useToast();
  const [where, setWhere] = useStored<Where>('components.scope', 'page');
  const [found, setFound] = useState<FindResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const turn = useRef(0);

  const scan = () => {
    const mine = ++turn.current;
    setBusy(true);
    return client.call('components.find', { scope: where }).then(
      (next) => {
        if (mine !== turn.current) return;
        setFound(next);
        setBusy(false);
        setVersion((v) => v + 1);
        // A selection of several frames is the set itself, so there is nothing to choose from.
        setOpenId(next.source === 'picked' && next.sets.length > 0 ? next.sets[0].id : null);
      },
      (err: Error) => {
        if (mine !== turn.current) return;
        setBusy(false);
        toast(err.message, true);
      },
    );
  };
  useEffect(() => {
    scan();
  }, [where, where === 'selection' ? sel : null]);

  const sets = found ? found.sets : [];
  const open = openId === null ? null : sets.filter((set) => set.id === openId)[0] || null;
  if (open) {
    return (
      <OneSet
        key={`${open.id} ${version}`}
        set={open}
        onBack={() => setOpenId(null)}
        onDone={() => {
          setOpenId(null);
          // The selection is now the new component, so look at the page again.
          if (where === 'selection') setWhere('page');
          else scan();
        }}
      />
    );
  }

  const layers = sets.reduce((n, set) => n + set.members.length, 0);
  return (
    <>
      <Body flush>
        <div class="k-pad">
          <div class="k-line">
            <div class="k-grow">
              <Segmented value={where} options={WHERE} onChange={setWhere} />
            </div>
            <IconButton icon="refresh" label="Look again" disabled={busy} onClick={scan} />
          </div>
          {busy && <Progress />}
        </div>
        {!busy && found && sets.length === 0 && (
          <Empty
            icon="puzzle"
            title={where === 'selection' ? 'Select two or more similar frames' : 'No similar frames on this page'}
            hint={where === 'selection' ? 'They become one component and its instances. Or select a screen to look inside it.' : 'Frames and groups with the same layers inside show up here. To choose them yourself, select them on the canvas.'}
          />
        )}
        <Strips sets={sets} version={version} onOpen={setOpenId} />
      </Body>
      <Footer meta={found ? dots([countOf(sets.length, 'set'), layers > 0 && countOf(layers, 'layer'), `${formatCount(found.scanned)} checked`]) : 'Looking for similar frames'}>
        <Button variant="primary" disabled={sets.length === 0} onClick={() => sets[0] && setOpenId(sets[0].id)}>
          Review first set
        </Button>
      </Footer>
    </>
  );
}

/** How many pictures of a set fit next to each other, and how big each one is. Wide layers get two in a lower strip. */
function strip(set: SimilarSet): { width: number; height: number; count: number } {
  const lead = set.members.filter((m) => m.id === set.id)[0] || set.members[0];
  const widest = Math.floor((STRIP.width - STRIP.more - STRIP.gap) / 2);
  const width = Math.round(Math.min(widest, Math.max(28, (STRIP.height * lead.w) / Math.max(1, lead.h))));
  const height = Math.round(Math.min(STRIP.height, Math.max(18, (width * lead.h) / Math.max(1, lead.w))));
  const fits = Math.floor((STRIP.width + STRIP.gap) / (width + STRIP.gap));
  // When some are left over, the end of the strip says how many.
  return { width, height, count: set.members.length <= fits ? set.members.length : Math.max(1, Math.floor((STRIP.width - STRIP.more + STRIP.gap) / (width + STRIP.gap))) };
}

function Strips(props: { sets: ReadonlyArray<SimilarSet>; version: number; onOpen: (id: string) => void }) {
  // The main layer goes first, because its picture says best what the set is.
  const ordered = (set: SimilarSet) => set.members.filter((m) => m.id === set.id).concat(set.members.filter((m) => m.id !== set.id));
  const [seen, setSeen] = useState(8);
  useEffect(() => setSeen(8), [props.sets]);
  const ids: string[] = [];
  for (const set of props.sets.slice(0, seen)) for (const m of ordered(set).slice(0, strip(set).count)) ids.push(m.id);
  const thumbs = useThumbs(ids, props.version);
  return (
    <>
      {props.sets.slice(0, seen).map((set) => {
        const { width, height, count } = strip(set);
        const low = Math.min(...set.members.map((m) => m.sure));
        return (
          <button key={set.id} type="button" class="tidy-set" title={`Open ${set.name}`} onClick={() => props.onOpen(set.id)}>
            <span class="tidy-set-head">
              <span class="tidy-set-name">{set.name}</span>
              <span class="k-muted k-grow">{dots([`${formatCount(set.members.length)} alike`, countOf(set.layers, 'layer'), set.within && `inside ${set.within}`])}</span>
              <Badge kind={low >= 0.9 ? 'pass' : low >= SURE ? 'neutral' : 'warn'}>{low >= 0.995 ? '100%' : `from ${percent(low)}`}</Badge>
            </span>
            <span class="tidy-strip" style={{ height: `${height}px` }}>
              {ordered(set)
                .slice(0, count)
                .map((m) => (
                  <span key={m.id} class="tidy-shot" style={{ width: `${width}px`, backgroundImage: thumbs[m.id] ? `url("${thumbs[m.id]}")` : undefined }} />
                ))}
              {set.members.length > count && <span class="k-muted">+{formatCount(set.members.length - count)}</span>}
            </span>
          </button>
        );
      })}
      {props.sets.length > seen && (
        <div class="k-pad">
          <Button onClick={() => setSeen(seen + 12)}>Show {formatCount(Math.min(12, props.sets.length - seen))} more</Button>
        </div>
      )}
    </>
  );
}

function keepsLine(k: Kept): string {
  return dots([k.texts > 0 && 'text', k.images > 0 && 'images', k.colors > 0 && 'colours', k.styles > 0 && 'styles', k.hidden > 0 && `${k.hidden} hidden`, k.swaps > 0 && 'swaps', k.resized && 'size']);
}

type Choice = { on: boolean; name: string };

function OneSet(props: { set: SimilarSet; onBack: () => void; onDone: () => void }) {
  const { set } = props;
  const toast = useToast();
  const [main, setMain] = useState(set.id);
  const [ticked, setTicked] = useState<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = {};
    for (const m of set.members) out[m.id] = m.sure >= SURE;
    return out;
  });
  const [name, setName] = useState(set.name);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | undefined>(undefined);

  useEffect(() => client.on<{ done: number; total: number }>('components.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : undefined)), []);
  const chosen = set.members.filter((m) => m.id !== main && ticked[m.id]);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      // Every member is compared, ticked or not, so the list can say what each would lose. Properties follow the ticked ones.
      client.call('components.compare', { main, ids: set.members.map((m) => m.id) }).then(
        (next) => alive && setResult(next),
        (err: Error) => alive && toast(err.message, true),
      );
    }, 60);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [main]);

  const thumbs = useThumbs([main].concat(set.members.slice(0, 60).map((m) => m.id).filter((id) => id !== main)));
  const members = result ? result.members : set.members.map((m) => ({ ...m, keeps: null, loses: [] }));
  const proposals = result ? result.proposals : [];
  const choice = (key: string, fallback: string): Choice => choices[key] || { on: true, name: fallback };
  const patch = (key: string, next: Choice) => setChoices({ ...choices, [key]: next });
  const keyOf = (p: CompareResult['proposals'][number]) => `${p.kind} ${p.path.join('.')}`;
  const properties = proposals.map((p) => ({ path: p.path, kind: p.kind, ...choice(keyOf(p), p.name) })).filter((p) => p.on && p.name.trim() !== '');
  const lost = members.filter((m) => m.id !== main && ticked[m.id] && m.loses.length > 0);
  const lossCount = lost.reduce((n, m) => n + m.loses.length, 0);
  const lead = set.members.filter((m) => m.id === main)[0];

  const show = (id: string) => client.call('tidy.show', { id }).catch(() => undefined);
  const make = async () => {
    setBusy(true);
    setProgress(undefined);
    try {
      const done = await client.call('components.make', { main, members: chosen.map((m) => m.id), name, properties: properties.map((p) => ({ path: p.path, kind: p.kind, name: p.name.trim() })) });
      const skipped = done.skipped.length;
      toast(
        dots([
          `Made ${name || 'a component'} with ${countOf(done.replaced, 'instance')}`,
          done.shifted > 0 && `${countOf(done.shifted, 'layer')} moved`,
          done.refused > 0 && `${countOf(done.refused, 'setting')} not kept`,
          skipped > 0 && `${skipped} left as they are: ${done.skipped[0].why}`,
        ]),
        skipped > 0,
      );
      props.onDone();
    } catch (err) {
      toast((err as Error).message, true);
      setBusy(false);
    }
  };

  return (
    <>
      <Body flush>
        <div class="k-pad">
          <div class="k-line">
            <IconButton icon="arrow-left" label="All sets" onClick={props.onBack} />
            <div class="k-grow">
              <Field value={name} placeholder="Component name" onInput={setName} />
            </div>
          </div>
          <Stage height={152}>{thumbs[main] && <img class="tidy-main-shot" src={thumbs[main]} alt={lead ? `The main one: ${lead.name}` : ''} />}
</Stage>
          {busy && <Progress value={progress} />}
        </div>

        <SectionHeader inset title="Becomes an instance" meta={`${chosen.length} of ${set.members.length - 1}`} />
        <LongList
          items={members.filter((m) => m.id !== main)}
          rowHeight={44}
          render={(m) => (
            <Row
              key={m.id}
              lead={<Thumb src={thumbs[m.id] || undefined} icon="frame" size={28} contain />}
              title={m.name}
              sub={m.keeps ? dots([keepsLine(m.keeps) ? `Keeps ${keepsLine(m.keeps)}` : 'Looks the same', m.loses.length > 0 && `${m.loses.length} lost`]) : m.path}
              hint={m.path ? `${m.path} / ${m.name}` : m.name}
              checked={!!ticked[m.id]}
              onCheck={(on) => setTicked({ ...ticked, [m.id]: on })}
              onClick={() => show(m.id)}
              trail={
                <>
                  <Badge kind={m.sure >= 0.9 ? 'pass' : m.sure >= SURE ? 'neutral' : 'warn'}>{percent(m.sure)}</Badge>
                  <IconButton icon="component" size="s" label={`Use ${m.name} as the main one`} disabled={busy} onClick={() => setMain(m.id)} />
                </>
              }
            />
          )}
        />

        {proposals.length > 0 && (
          <>
            <SectionHeader inset title="Properties" meta={`${properties.length} of ${proposals.length}`} />
            <div class="tidy-block">
              {proposals.map((p) => {
                const key = keyOf(p);
                const now = choice(key, p.name);
                return <PropertyLine key={key} kind={p.kind} values={p.values} shown={p.shown} total={p.total} choice={now} onChange={(next) => patch(key, next)} />;
              })}
            </div>
          </>
        )}

        {lossCount > 0 && (
          <>
            <SectionHeader inset title="Will not carry over" meta={formatCount(lossCount)} />
            {lost.slice(0, 20).map((m) => (
              <Row
                key={m.id}
                title={m.name}
                sub={m.loses
                  .slice(0, 3)
                  .map((l) => `${l.layer}: ${l.what}`)
                  .concat(m.loses.length > 3 ? [`${m.loses.length - 3} more`] : [])
                  .join(' · ')}
                hint={m.loses.map((l) => `${l.layer}: ${l.what}`).join('\n')}
                onClick={() => show(m.id)}
              />
            ))}
          </>
        )}
        {chosen.length === 0 && (
          <div class="k-pad">
            <Notice>Nothing else is ticked, so only the component is made.</Notice>
          </div>
        )}
      </Body>
      <Footer meta={dots([`1 component, ${countOf(chosen.length, 'instance')}`, properties.length > 0 && countOf(properties.length, 'property', 'properties')])}>
        <Button variant="primary" disabled={busy || !result} onClick={make}>
          Make component
        </Button>
      </Footer>
    </>
  );
}

/** One difference that can become a component property: a tick, its name, and the values it has now. */
export function PropertyLine(props: { kind: 'text' | 'toggle'; values: ReadonlyArray<string>; shown: number; total: number; choice: Choice; onChange: (next: Choice) => void }) {
  const { choice } = props;
  const about = props.kind === 'text' ? props.values.join(', ') : `Shown in ${props.shown} of ${props.total}`;
  return (
    <div class="tidy-propline">
      <Checkbox checked={choice.on} onChange={(on) => props.onChange({ ...choice, on })} />
      <Field value={choice.name} disabled={!choice.on} placeholder="Property name" onInput={(name) => props.onChange({ ...choice, name })} />
      <span class="tidy-propline-about" title={about}>
        {about}
      </span>
    </div>
  );
}
