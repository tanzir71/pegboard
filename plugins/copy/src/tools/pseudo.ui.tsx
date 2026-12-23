// Pseudo-localize, UI side: the selected frames' own strings before and after, then what no longer fits.
// Works offline: the text never leaves the file.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Empty, Footer, IconTile, Notice, Progress, Readout, Row, SectionHeader, Slider, Toggle, selectionLabel, useSelection, useStored, useToast } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { oneLine } from '../components/Marked';
import { useShow } from '../components/show';
import { leftOut } from '../components/variables';
import { DEFAULT_PSEUDO, pseudoLocalize, type PseudoOptions } from '../lib/pseudo';
import type { GatherResult } from '../lib/translate';
import type { PseudoResult } from './pseudo.main';

interface Settings {
  options: PseudoOptions;
  inPlace: boolean;
}

const DEFAULTS: Settings = { options: DEFAULT_PSEUDO, inPlace: false };
const SAMPLES = 7;

/** A few distinct strings that would change, taken from each frame in turn, to show what the options do to this design. */
function samplesOf(gathered: GatherResult | null): string[] {
  const out: string[] = [];
  if (!gathered) return out;
  const longest = gathered.frames.reduce((max, f) => Math.max(max, f.strings.length), 0);
  for (let i = 0; i < longest; i++) {
    for (const frame of gathered.frames) {
      if (i >= frame.strings.length) continue;
      const text = frame.strings[i].text;
      if (out.indexOf(text) === -1 && pseudoLocalize(text, DEFAULT_PSEUDO) !== text) out.push(text);
      if (out.length >= SAMPLES) return out;
    }
  }
  return out;
}

export function PseudoLocalize() {
  const toast = useToast();
  const selection = useSelection();
  const [stored, setStored, ready] = useStored<Settings>('pseudo.settings', DEFAULTS);
  const settings: Settings = { ...DEFAULTS, ...stored, options: { ...DEFAULT_PSEUDO, ...(stored ? stored.options : {}) } };
  const { options } = settings;
  const patch = (next: Partial<Settings>) => setStored({ ...settings, ...next });
  const option = (next: Partial<PseudoOptions>) => patch({ options: { ...options, ...next } });
  const [gathered, setGathered] = useState<GatherResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<PseudoResult | null>(null);

  useEffect(() => client.on<{ done: number }>('pseudo.progress', (p) => setDone(p.done)), []);
  // The same read as Translate: the selected frames and the text inside them.
  useEffect(() => {
    if (!ready || busy || result) return;
    let alive = true;
    client.call('translate.gather', { hidden: true, inPlace: settings.inPlace }).then(
      (next) => alive && setGathered(next),
      () => alive && setGathered(null),
    );
    return () => {
      alive = false;
    };
  }, [ready, selection, settings.inPlace, busy, result]);

  const samples = useMemo(() => samplesOf(gathered), [gathered]);
  const strings = gathered ? gathered.frames.reduce((sum, f) => sum + f.strings.length, 0) : 0;
  const variables = settings.inPlace && gathered && gathered.bound > 0 ? `${leftOut(gathered.bound)} A copy can change ${gathered.bound === 1 ? 'it' : 'them'} too.` : '';
  const nothing = !options.accents && !options.brackets && options.expand <= 0;

  const apply = async () => {
    setBusy(true);
    setDone(0);
    try {
      const next = await client.call('pseudo.apply', { options, inPlace: settings.inPlace });
      setResult(next);
      if (next.changed === 0) toast('No text changed', true);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not pseudo-localize the selection.', true);
    }
    setBusy(false);
  };

  if (result) return <Overflowing result={result} onBack={() => setResult(null)} />;

  return (
    <>
      <Body>
        {busy && <Progress value={strings > 0 && done > 0 ? done / strings : undefined} />}
        {selection.count === 0 && <Empty icon="frame" title="Select the frames to test" hint="Their text turns longer and accented, so tight layouts show up before the real translation." />}
        {selection.count > 0 && gathered && samples.length === 0 && <Empty icon="text" title="No text to change" hint={variables || 'The selection holds only numbers, symbols or placeholders.'} />}
        {samples.length > 0 && (
          <div class="k-stack">
            <SectionHeader title="From your selection" meta={pluralize(strings, 'text layer')} />
            <div class="copy-compare">
              <span class="k-muted">Now</span>
              <span class="k-muted">After</span>
              {samples.map((text) => [
                <span key={`${text}:now`}>
                  <span class="copy-lines2">{oneLine(text)}</span>
                </span>,
                <span key={`${text}:after`}>
                  <span class="copy-lines2">{oneLine(pseudoLocalize(text, options))}</span>
                </span>,
              ])}
            </div>
          </div>
        )}
        <div>
          <Slider label="Longer by" value={options.expand} min={0} max={100} step={5} suffix="%" onInput={(expand) => option({ expand })} />
          <Toggle label="Accented letters" checked={options.accents} onChange={(accents) => option({ accents })} />
          <Toggle label="Brackets around each text, to spot cut-offs" checked={options.brackets} onChange={(brackets) => option({ brackets })} />
          <Toggle label="Change the frames themselves, without a copy" checked={settings.inPlace} onChange={(inPlace) => patch({ inPlace })} />
        </div>
        {variables !== '' && samples.length > 0 && <span class="k-muted">{variables}</span>}
        {nothing ? <Notice kind="warn">Every option is off, so nothing would change.</Notice> : <span class="k-muted">Placeholders such as {'{count}'}, numbers, links and markup stay as they are.</span>}
      </Body>
      <Footer meta={busy ? (done > 0 ? `${pluralize(done, 'text layer')} so far` : 'Working') : selectionLabel(selection)}>
        <Button variant="primary" disabled={busy || nothing || selection.count === 0} onClick={apply}>
          {selection.count > 0 ? `Apply to ${pluralize(selection.count, 'frame')}` : 'Apply'}
        </Button>
      </Footer>
    </>
  );
}

/** Every text layer that no longer fits, with how far it runs over. */
function Overflowing(props: { result: PseudoResult; onBack: () => void }) {
  const show = useShow();
  const { result } = props;
  const [current, setCurrent] = useState('');
  const { overflow } = result;
  return (
    <>
      <div class="copy-top">
        <Readout value={overflow.length === 0 ? 'All fit' : `${overflow.length} of ${result.changed}`} tone={overflow.length === 0 && result.changed > 0 ? 'success' : undefined} caption={overflow.length === 0 ? `${pluralize(result.changed, 'text layer')} changed in ${pluralize(result.frames, 'frame')}` : 'changed text layers no longer fit'} />
        {result.missingFont > 0 && <Notice kind="warn">{pluralize(result.missingFont, 'layer')} skipped because a font is not installed.</Notice>}
        {result.unmeasured > 0 && <Notice kind="warn">{pluralize(result.unmeasured, 'fixed-size layer')} could not be measured, so check {result.unmeasured === 1 ? 'it' : 'them'} by eye.</Notice>}
        {result.truncated && <Notice kind="warn">The selection is very large, so only the first part was changed.</Notice>}
        {result.bound > 0 && <span class="k-muted">{pluralize(result.bound, 'layer')} left alone: {result.bound === 1 ? 'it shows' : 'they show'} a variable.</span>}
        {result.unchanged > 0 && <span class="k-muted">{pluralize(result.unchanged, 'layer')} left alone: only numbers, symbols or placeholders.</span>}
      </div>
      <Body flush>
        {overflow.map((o) => {
          const parts = o.path.split(' / ');
          return (
            <Row
              key={o.id}
              lead={<IconTile icon={o.reason === 'box' ? 'crop' : 'maximize'} tone="warning" />}
              title={parts.length > 1 ? parts.slice(1).join(' / ') : o.path}
              sub={`${o.reason === 'box' ? 'Cut off in its box' : 'Sticks out of its frame'}${parts.length > 1 ? `, in ${parts[0]}` : ''}`}
              hint={o.path}
              selected={current === o.id}
              onClick={() => {
                setCurrent(o.id);
                show([o.id]);
              }}
              trail={<Badge kind="warn">{o.by} px over</Badge>}
            />
          );
        })}
      </Body>
      <Footer meta={pluralize(result.frames, 'frame')}>
        <Button onClick={props.onBack}>New run</Button>
        {overflow.length > 0 && (
          <Button variant="primary" onClick={() => show(overflow.map((o) => o.id))}>
            Select {pluralize(overflow.length, 'layer')}
          </Button>
        )}
      </Footer>
    </>
  );
}
