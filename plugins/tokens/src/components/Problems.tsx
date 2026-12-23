// What a tool did not or will not write, grouped by reason so thirty tokens with one cause read as one entry.
import { SectionHeader } from '@ofp/kit';
import type { Problem } from '../lib/plan';
import { Issue } from './parts';

interface ProblemGroup {
  reason: string;
  names: string[];
}

/** Problems with the same reason, in the order the reasons first appear. */
export function groupProblems(problems: ReadonlyArray<Problem>): ProblemGroup[] {
  const groups: ProblemGroup[] = [];
  const byReason = new Map<string, ProblemGroup>();
  for (const p of problems) {
    let group = byReason.get(p.reason);
    if (!group) {
      group = { reason: p.reason, names: [] };
      byReason.set(p.reason, group);
      groups.push(group);
    }
    group.names.push(p.name);
  }
  return groups;
}

const SHOWN = 4;

export function Problems(props: { title: string; problems: ReadonlyArray<Problem> }) {
  if (props.problems.length === 0) return null;
  return (
    <div>
      <SectionHeader title={props.title} meta={props.problems.length} />
      {groupProblems(props.problems).map((group) => (
        <Issue key={group.reason} title={group.names.slice(0, SHOWN).join(', ') + (group.names.length > SHOWN ? ` and ${group.names.length - SHOWN} more` : '')} reason={group.reason} />
      ))}
    </div>
  );
}
