// Measuring layers off their rendered pixels: asks the sandbox for the pictures a few at a time, does the sums, and shows what was found.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { client } from '../client';
import { adviseOver, measureOver, readMeasured, shareUnder, type Measured } from '../lib/measured';
import { shortRatio } from './model';
import { decodeImage, Picture, shrink } from './pictures';

export interface Sampled {
  measured: Measured;
  /** The layer where it sits, small enough to show in a row. */
  picture: ImageData;
}

/** Measured without being asked. More than this takes a click, as every layer is rendered twice. */
export const FIRST_SAMPLES = 24;
const BATCH = 4;

/** Measure layers in small batches. `keep` is asked between batches, so a scan that went stale stops early. */
export async function sampleLayers(ids: ReadonlyArray<string>, onFound: (found: Record<string, Sampled>, failed: Record<string, string>) => void, keep: () => boolean): Promise<void> {
  for (let i = 0; i < ids.length && keep(); i += BATCH) {
    const found: Record<string, Sampled> = {};
    const failed: Record<string, string> = {};
    const answers = await client.call('contrast.sample', { ids: ids.slice(i, i + BATCH) });
    for (const answer of answers) {
      if (!answer.alone || !answer.seen) {
        failed[answer.id] = answer.why || 'Figma could not render it';
        continue;
      }
      const alone = await decodeImage(answer.alone.bytes);
      const seen = await decodeImage(answer.seen.bytes);
      const measured = measureOver(alone, seen, answer.scale, answer.place);
      if (measured) found[answer.id] = { measured, picture: shrink(seen, 640, 192) };
      else failed[answer.id] = 'Cut off or covered, so there is nothing to compare';
    }
    if (keep()) onFound(found, failed);
  }
}

export interface Samples {
  found: Record<string, Sampled>;
  failed: Record<string, string>;
  busy: boolean;
  /** Layers waiting for a click. */
  left: number;
  more: () => void;
}

/** Measures the first few rows by itself and the rest when asked. A new list starts over. */
export function useSamples(rows: ReadonlyArray<{ id: string }>): Samples {
  const [found, setFound] = useState<Record<string, Sampled>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(0);
  const turn = useRef(0);

  const measure = useCallback((ids: string[]) => {
    const mine = turn.current;
    const keep = () => mine === turn.current;
    if (ids.length === 0) return;
    setBusy(true);
    sampleLayers(
      ids,
      (more, bad) => {
        setFound((old) => ({ ...old, ...more }));
        setFailed((old) => ({ ...old, ...bad }));
      },
      keep,
    ).then(
      () => keep() && setBusy(false),
      (err: Error) => {
        if (!keep()) return;
        const bad: Record<string, string> = {};
        for (const id of ids) bad[id] = err.message;
        setFailed((old) => ({ ...bad, ...old }));
        setBusy(false);
      },
    );
  }, []);

  useEffect(() => {
    turn.current++;
    setFound({});
    setFailed({});
    setBusy(false);
    setAsked(Math.min(rows.length, FIRST_SAMPLES));
    measure(rows.slice(0, FIRST_SAMPLES).map((r) => r.id));
    return () => {
      turn.current++;
    };
  }, [rows]);

  return {
    found,
    failed,
    busy,
    left: Math.max(0, rows.length - asked),
    more: () => {
      setAsked(rows.length);
      measure(rows.slice(asked).map((r) => r.id));
    },
  };
}

/** What opens under a measured row: the place itself, how much of it is too weak, and what would help. */
export function MeasuredDetail(props: { sample: Sampled; need: number; where: string }) {
  const { measured, picture } = props.sample;
  const r = readMeasured(measured);
  const under = shareUnder(measured, props.need);
  const tips = r.low < props.need ? adviseOver(measured, props.need) : null;
  const lines: string[] = [];
  if (tips && tips.veil) lines.push(`A ${tips.veil.opacity}% ${tips.veil.colour} layer behind it reaches ${props.need}.`);
  if (tips && tips.text.ratio >= props.need) lines.push(`Plain ${tips.text.colour} text here reaches ${shortRatio(tips.text.ratio)}.`);
  if (tips && lines.length === 0) lines.push('No plain colour or layer gets there. Move it, or change the picture.');
  return (
    <div class="audit-detail">
      <Picture image={picture} class="audit-crop" />
      <span>
        {shortRatio(r.low)} at the weakest part, {shortRatio(r.mid)} in the middle.{under > 0.005 ? ` ${Math.max(1, Math.round(under * 100))}% is under ${props.need}.` : ''}
      </span>
      {lines.length > 0 && <span class="k-muted">{lines.join(' ')}</span>}
      {props.where && <span class="k-muted k-clip">{props.where}</span>}
    </div>
  );
}
