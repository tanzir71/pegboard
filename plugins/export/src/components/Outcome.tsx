// What an export gave, in words: how many frames made it, how large the files are, and anything to know about them.
import { Notice } from '@ofp/kit';
import { formatBytes, pluralize } from '@ofp/shared';
import { sizeOf, type JobResult } from '../ui/jobs/job';

export function outcomeText(result: JobResult, noun: string): string {
  const size = formatBytes(sizeOf(result.files));
  const { made, expected } = result;
  const who = made < expected ? `${made} of ${pluralize(expected, noun)}` : expected === 2 ? `Both ${noun}s` : `${expected > 2 ? 'All ' : ''}${pluralize(expected, noun)}`;
  return `${who} exported, ${size}.`;
}

/** The toast after an export. The second value is true when something is missing, for the warning look. */
export function savedText(result: JobResult, what: string, noun: string): [text: string, warn: boolean] {
  const missing = result.expected - result.made;
  return [`Saved ${what}, ${formatBytes(sizeOf(result.files))}${missing > 0 ? `, without ${pluralize(missing, noun)}` : ''}`, missing > 0];
}

/** How many failed frames are listed one by one. */
const MOST = 6;

export function Outcome(props: { result: JobResult; noun: string }) {
  const { result, noun } = props;
  const bad = result.made < result.expected;
  const more = result.failed.length - MOST;
  return (
    <Notice kind={bad ? 'warn' : 'info'}>
      {[outcomeText(result, noun)].concat(result.notes).join(' ')}
      {result.failed.length > 0 && (
        <ul class="export-failed">
          {result.failed.slice(0, more === 1 ? MOST + 1 : MOST).map((line, i) => (
            <li key={i}>{line}</li>
          ))}
          {more > 1 && <li title={result.failed.slice(MOST).join('\n')}>and {more} more</li>}
        </ul>
      )}
    </Notice>
  );
}
