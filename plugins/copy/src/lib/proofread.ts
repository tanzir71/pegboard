// Proofread, the pure part: what to send, how to split it, and how to turn a reply into issues per layer.
// The request itself is made by askJson in llm.ts, from the panel.
import { hasText, locateSpan } from './edits';
import { chunk, type JsonRequest, type ObjectSchema } from './llm';
import { splitFixed } from './placeholders';
import { errorText, mayRetry, runPool } from './run';
import { guideLines, type StyleGuide } from './style-guide';

export type IssueKind = 'spelling' | 'grammar' | 'punctuation' | 'style';

export const ISSUE_KINDS: ReadonlyArray<IssueKind> = ['spelling', 'grammar', 'punctuation', 'style'];

/** One text layer: its node id, where it sits, and its full text. */
export interface ProofLayer {
  id: string;
  path: string;
  text: string;
}

export interface ProofGather {
  layers: ProofLayer[];
  scope: 'selection' | 'page';
  /** Hidden text layers that were left out. */
  hidden: number;
  /** Text layers that show a variable, so they were left out. */
  bound: number;
  /** True when there was too much text and only the first part was read. */
  truncated: boolean;
}

/** One distinct string to check, with every layer that holds it. */
export interface ProofUnit {
  key: string;
  text: string;
  layers: Array<{ id: string; path: string }>;
}

/** False for text with nothing to proofread: a single character, numbers, symbols, placeholders on their own. */
export function worthChecking(text: string): boolean {
  if (text.trim().length < 2) return false;
  for (const piece of splitFixed(text)) if (!piece.fixed && hasText(piece.text)) return true;
  return false;
}

/** Group layers by their text, so a label repeated across the page is checked once. */
export function buildProofUnits(layers: ReadonlyArray<ProofLayer>): ProofUnit[] {
  const byText = new Map<string, ProofUnit>();
  const units: ProofUnit[] = [];
  for (const layer of layers) {
    if (!worthChecking(layer.text)) continue;
    let unit = byText.get(layer.text);
    if (!unit) {
      unit = { key: `t${units.length + 1}`, text: layer.text, layers: [] };
      byText.set(layer.text, unit);
      units.push(unit);
    }
    unit.layers.push({ id: layer.id, path: layer.path });
  }
  return units;
}

/** Split into requests of at most `maxItems` strings and about `maxChars` characters. A long string gets a request of its own. */
export function proofChunks(units: ReadonlyArray<ProofUnit>, maxItems = 40, maxChars = 8000): ProofUnit[][] {
  const out: ProofUnit[][] = [];
  for (const group of chunk(units, maxItems)) {
    let current: ProofUnit[] = [];
    let size = 0;
    for (const unit of group) {
      if (current.length > 0 && size + unit.text.length > maxChars) {
        out.push(current);
        current = [];
        size = 0;
      }
      current.push(unit);
      size += unit.text.length;
    }
    if (current.length > 0) out.push(current);
  }
  return out;
}

export const PROOFREAD_SYSTEM = `You proofread the text of a product design file, such as an app screen or a web page, before it goes to engineering. A designer will accept or reject each of your corrections one at a time.

Each request gives you the language the copy is written in, whether style suggestions are wanted, and a JSON array of strings. Each string is the full text of one layer: a button label, a heading, a menu item, a paragraph.

Report the mistakes a careful editor would fix:
- spelling: misspelled or mistyped words, doubled words, the wrong word such as "their" for "there"
- grammar: agreement, tense, missing or extra words, wrong prepositions or articles
- punctuation: missing, doubled or misplaced marks, stray spaces around them, mixed straight and curly quotes within one string
- style, only when style suggestions are wanted: wordy, vague or inconsistent phrasing where a clearer wording exists

Interface text has its own conventions, so leave these alone: labels and headings without a full stop, sentence fragments on buttons and menus, sentence case or title case used consistently, placeholders such as {name}, %s and {{count}}, numbers, code, links, brand and product names, and filler text such as lorem ipsum. Follow the spelling of the stated language and region, and do not swap one correct regional spelling for another.

For each issue give:
- id: the id of the string it is in
- original: the exact characters to replace, copied from the string character for character, with the same case, spaces and punctuation. Make it long enough to occur only once in that string (add a neighbouring word when a short span repeats) and no longer than that.
- suggestion: what those characters should become. To remove text, repeat the original without the unwanted part.
- reason: one short sentence, in English, that tells the designer why
- kind: spelling, grammar, punctuation or style

Report each problem once. Separate problems in one string are separate issues whose originals do not overlap. When a string is fine, report nothing for it: an empty list is a normal answer.`;

export const PROOFREAD_SCHEMA: ObjectSchema = {
  type: 'object',
  properties: {
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          original: { type: 'string' },
          suggestion: { type: 'string' },
          reason: { type: 'string' },
          kind: { type: 'string', enum: ['spelling', 'grammar', 'punctuation', 'style'] },
        },
        required: ['id', 'original', 'suggestion', 'reason', 'kind'],
        additionalProperties: false,
      },
    },
  },
  required: ['issues'],
  additionalProperties: false,
};

/** The material for one request: the language, the style switch, the style guide when there is one, and the strings with their ids. */
export function proofreadUser(language: string, style: boolean, units: ReadonlyArray<ProofUnit>, guide?: StyleGuide | null): string {
  const rules = guideLines(guide);
  return [
    `Language of the copy: ${language.trim() || 'English'}`,
    `Style suggestions: ${style ? 'wanted' : rules.length > 0 ? 'only where a string breaks the style guide' : 'not wanted'}`,
    ...(rules.length > 0 ? ['', ...rules, 'Report words to avoid, and wording that breaks the guide, as style issues.'] : []),
    '',
    'Strings to check, as JSON:',
    JSON.stringify(units.map((u) => ({ id: u.key, text: u.text }))),
  ].join('\n');
}

export interface ProofReply {
  issues: Array<{ id: string; original: string; suggestion: string; reason: string; kind: string }>;
}

/** One correction for one layer. */
export interface Issue {
  key: string;
  layerId: string;
  path: string;
  /** The layer's text when it was checked. */
  text: string;
  /** Where `original` starts in that text. */
  start: number;
  original: string;
  suggestion: string;
  reason: string;
  kind: IssueKind;
}

export interface IssueResult {
  issues: Issue[];
  /** Issues whose `original` could not be found in the string, or that overlapped an earlier one. They cannot be applied. */
  unusable: number;
}

/**
 * Check one reply against the strings that were sent and give every layer its own copy of each issue.
 * `seq` keeps issue keys unique across requests: pass the number of issues made so far.
 */
export function readIssues(units: ReadonlyArray<ProofUnit>, reply: ProofReply, style: boolean, seq = 0): IssueResult {
  const byKey = new Map<string, ProofUnit>();
  for (const u of units) byKey.set(u.key, u);
  const taken = new Map<string, Array<{ start: number; end: number }>>();
  const result: IssueResult = { issues: [], unusable: 0 };
  const raw = reply && Array.isArray(reply.issues) ? reply.issues : [];
  let n = seq;
  for (const item of raw) {
    if (!item || typeof item.id !== 'string' || typeof item.original !== 'string' || typeof item.suggestion !== 'string') continue;
    const unit = byKey.get(item.id);
    const kind = ISSUE_KINDS.filter((k) => k === item.kind)[0];
    if (!unit || !kind) continue;
    if (kind === 'style' && !style) continue;
    if (item.original === item.suggestion) continue;
    const span = locateSpan(unit.text, item.original);
    const spans = taken.get(unit.key) || [];
    if (!span || spans.some((s) => span.start < s.end && s.start < span.end)) {
      result.unusable++;
      continue;
    }
    spans.push(span);
    taken.set(unit.key, spans);
    for (const layer of unit.layers) {
      result.issues.push({
        key: `i${++n}`,
        layerId: layer.id,
        path: layer.path,
        text: unit.text,
        start: span.start,
        original: item.original,
        suggestion: item.suggestion,
        reason: typeof item.reason === 'string' ? item.reason.trim() : '',
        kind,
      });
    }
  }
  return result;
}

export interface IssueGroup {
  layerId: string;
  path: string;
  issues: Issue[];
}

/** Issues grouped by layer, layers in the order they first appear, issues in reading order. */
export function groupIssues(issues: ReadonlyArray<Issue>): IssueGroup[] {
  const byLayer = new Map<string, IssueGroup>();
  const groups: IssueGroup[] = [];
  for (const issue of issues) {
    let group = byLayer.get(issue.layerId);
    if (!group) {
      group = { layerId: issue.layerId, path: issue.path, issues: [] };
      byLayer.set(issue.layerId, group);
      groups.push(group);
    }
    group.issues.push(issue);
  }
  for (const g of groups) g.issues.sort((a, b) => a.start - b.start);
  return groups;
}

/** Tally by kind, for the summary line. */
export function countKinds(issues: ReadonlyArray<Issue>): Record<IssueKind, number> {
  const out: Record<IssueKind, number> = { spelling: 0, grammar: 0, punctuation: 0, style: 0 };
  for (const i of issues) out[i.kind]++;
  return out;
}

export interface ProofRun {
  layers: ReadonlyArray<ProofLayer>;
  /** The language the copy is written in, as the person typed it. */
  language: string;
  /** Also report style issues. */
  style: boolean;
  /** The shared style guide. Text that breaks it is reported as a style issue, also when style issues are off otherwise. */
  guide?: StyleGuide | null;
  /** One model request. Rejects with an Error whose message can be shown as it is. */
  ask: (request: JsonRequest) => Promise<ProofReply>;
  onProgress?: (progress: { done: number; total: number }) => void;
  /** Checked before each request. Requests already under way finish and their issues are kept. */
  cancelled?: () => boolean;
  /** How many requests run at once. */
  parallel?: number;
}

export interface ProofOutcome {
  issues: Issue[];
  /** Distinct strings that were sent and answered. */
  checked: number;
  /** Issues the model reported that could not be tied to a span, so they are not listed. */
  unusable: number;
  requests: number;
  /** Requests that failed, with how many strings each one held. Those strings were not checked. */
  failures: Array<{ message: string; strings: number }>;
  /** Why the run gave up early, when the first request showed that none could work (a rejected key, for one). */
  stopped: string | null;
  cancelled: boolean;
}

/**
 * Check every layer: ask in chunks and collect the issues. A failed request only loses the strings it held.
 * Nothing here touches the network directly; `ask` does, which is also how the tests drive it.
 */
export async function runProofread(run: ProofRun): Promise<ProofOutcome> {
  const units = buildProofUnits(run.layers);
  const chunks = proofChunks(units);
  const out: ProofOutcome = { issues: [], checked: 0, unusable: 0, requests: 0, failures: [], stopped: null, cancelled: false };
  const replies: Array<ProofReply | null> = chunks.map(() => null);
  let done = 0;
  let succeeded = 0;
  const work = async (group: ProofUnit[], index: number): Promise<void> => {
    if (out.stopped === null && run.cancelled && run.cancelled()) out.cancelled = true;
    if (out.stopped !== null || out.cancelled) return;
    out.requests++;
    try {
      replies[index] = await run.ask({ system: PROOFREAD_SYSTEM, user: proofreadUser(run.language, run.style, group, run.guide), schema: PROOFREAD_SCHEMA });
      succeeded++;
    } catch (err) {
      const message = errorText(err);
      out.failures.push({ message, strings: group.length });
      // Before anything has worked, an error that a retry cannot fix means the key or the model is wrong: stop asking.
      if (succeeded === 0 && !mayRetry(err)) out.stopped = message;
    }
    done++;
    if (run.onProgress) run.onProgress({ done, total: chunks.length });
  };
  // The very first request goes alone, so a rejected key costs one request and not a burst of them.
  await runPool(chunks.slice(0, 1), 1, (group) => work(group, 0));
  await runPool(chunks.slice(1), run.parallel === undefined ? 3 : run.parallel, (group, index) => work(group, index + 1));

  const style = run.style || guideLines(run.guide).length > 0;
  // Issues are numbered here, in sheet order, so keys do not depend on which request came back first.
  for (let i = 0; i < chunks.length; i++) {
    const reply = replies[i];
    if (!reply) continue;
    const read = readIssues(chunks[i], reply, style, out.issues.length);
    out.checked += chunks[i].length;
    out.unusable += read.unusable;
    for (const issue of read.issues) out.issues.push(issue);
  }
  return out;
}

/** One accepted correction, as the sandbox applies it. */
export interface ProofFix {
  key: string;
  /** The text layer's node id. */
  id: string;
  original: string;
  suggestion: string;
}

/** What the sandbox reports after applying fixes: issue keys, by what happened to them. */
export interface ProofApplied {
  applied: string[];
  /** The original text is no longer in the layer. */
  stale: string[];
  /** A font the layer uses is not installed. */
  missingFont: string[];
  /** The layer was deleted. */
  gone: string[];
}

export type IssueStatus = 'open' | 'applied' | 'stale' | 'font' | 'gone' | 'dismissed';

/** The fixes to send for these issues. Within a layer the later span goes first, so earlier text is still as it was read. */
export function fixesFor(issues: ReadonlyArray<Issue>): ProofFix[] {
  const first: Record<string, number> = {};
  issues.forEach((issue, index) => {
    if (first[issue.layerId] === undefined) first[issue.layerId] = index;
  });
  return issues
    .slice()
    .sort((a, b) => first[a.layerId] - first[b.layerId] || b.start - a.start)
    .map((issue) => ({ key: issue.key, id: issue.layerId, original: issue.original, suggestion: issue.suggestion }));
}

/** Issue key to its new status, from what the sandbox reported. */
export function statusesFrom(applied: ProofApplied): Record<string, IssueStatus> {
  const out: Record<string, IssueStatus> = {};
  for (const key of applied.applied) out[key] = 'applied';
  for (const key of applied.stale) out[key] = 'stale';
  for (const key of applied.missingFont) out[key] = 'font';
  for (const key of applied.gone) out[key] = 'gone';
  return out;
}
