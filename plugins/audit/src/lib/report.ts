// One report out of six checks: what each found, in the same shape, and the Markdown. No Figma here.
import { num, pluralize } from '@ofp/shared';
import { gradeRows, issuesOf, layersBehind, offScaleKeys, parentPath, shortRatio, ISSUE_TEXT } from '../components/model';
import { requiredAt, type ContrastRow, type Level } from './contrast';
import type { Flag } from './annotate';
import { groupFindings, type LintResult, type RuleSwitches } from './lint';
import { NONTEXT_RATIO, sortShapes, type ShapeRow } from './nontext';
import { thousands } from './scope';
import { assess, formatSize, MIN_GAP, type MinSize, type TargetInfo } from './targets';
import type { TypeRow } from './typeaudit';

export type CheckId = 'text' | 'shapes' | 'touch' | 'headings' | 'type' | 'lint';
/** 'none' is a check that found nothing to look at, which is not the same as a pass. */
export type Verdict = 'pass' | 'warn' | 'fail' | 'none';

export interface ReportItem {
  title: string;
  detail: string;
  /** The layers it is in, for a click. */
  ids: string[];
  /** Where to find it, for the written report. */
  where: string;
}

export interface ReportSection {
  id: CheckId;
  title: string;
  verdict: Verdict;
  /** Things to look at, and how many were checked. */
  found: number;
  total: number;
  /** "3 of 14 text layers fail AA" */
  summary: string;
  /** What the check could not see, or a guess it rests on. */
  note: string;
  items: ReportItem[];
  /** The layer its tool should open on, when that is not simply everything that was checked. */
  opens?: string;
}

export interface Report {
  scope: string;
  date: string;
  sections: ReportSection[];
}

/** Sent to the canvas and written out per check. The rest is a number, and the tool itself lists all of it. */
export const MOST_ITEMS = 50;
export const CANVAS_ITEMS = 10;

const verdictOf = (found: number, total: number, bad: Verdict): Verdict => (total === 0 ? 'none' : found > 0 ? bad : 'pass');
/** "3 of 14 text layers fail AA", or "All 14 text layers pass AA". */
function sentence(found: number, total: number, noun: string, bad: [string, string], good: string): string {
  if (total === 0) return `No ${noun}s here`;
  if (found === 0) return total === 1 ? `The one ${noun} ${good.replace(/^pass\b/, 'passes').replace(/^are\b/, 'is').replace(/^come\b/, 'comes').replace(/^reach\b/, 'reaches')}` : `All ${thousands(total)} ${noun}s ${good}`;
  return `${thousands(found)} of ${thousands(total)} ${noun}${total === 1 ? '' : 's'} ${found === 1 ? bad[0] : bad[1]}`;
}

export function textSection(rows: ReadonlyArray<ContrastRow>, level: Level, unmeasured: number): ReportSection {
  const name = level === 'aaa' ? 'AAA' : 'AA';
  const failing = gradeRows(rows, level).filter((g) => g.grade === 'fail');
  return {
    id: 'text',
    title: 'Text contrast',
    verdict: rows.length === 0 && unmeasured > 0 ? 'warn' : verdictOf(failing.length, rows.length, 'fail'),
    found: failing.length,
    total: rows.length,
    summary: sentence(failing.length, rows.length, 'text layer', [`fails ${name}`, `fail ${name}`], `pass ${name}`),
    note: unmeasured > 0 ? `${pluralize(unmeasured, 'text layer')} over a picture or gradient not measured. The Contrast tool can measure them.` : '',
    items: failing.slice(0, MOST_ITEMS).map(({ row }) => ({ title: row.name, detail: `${row.fg} on ${row.bg} is ${shortRatio(row.ratio)}, needs ${num(requiredAt(level, row.large), 1)}${row.measured ? ', measured at its weakest part' : ''}`, ids: [row.id], where: parentPath(row.path, row.name) })),
  };
}

export function shapeSection(rows: ReadonlyArray<ShapeRow>, unmeasured: number): ReportSection {
  const failing = sortShapes(rows).filter((r) => !r.ok);
  return {
    id: 'shapes',
    title: 'Icon and border contrast',
    verdict: verdictOf(failing.length, rows.length, 'fail'),
    found: failing.length,
    total: rows.length,
    summary: rows.length === 0 ? 'No icons or controls here' : failing.length === 0 ? `All ${thousands(rows.length)} reach 3 to 1` : `${thousands(failing.length)} of ${thousands(rows.length)} ${failing.length === 1 ? 'is' : 'are'} under 3 to 1`,
    note: unmeasured > 0 ? `${pluralize(unmeasured, 'icon')} over a picture or gradient not measured.` : '',
    items: failing.slice(0, MOST_ITEMS).map((r) => ({ title: r.name, detail: `${r.fg} on ${r.bg} is ${shortRatio(r.ratio)}, needs ${NONTEXT_RATIO}`, ids: [r.id], where: parentPath(r.path, r.name) })),
  };
}

export function touchSection(targets: ReadonlyArray<TargetInfo>, min: MinSize): ReportSection {
  const { small, pairs } = assess(targets, min);
  const items: ReportItem[] = small.map((t) => ({ title: t.name, detail: `${formatSize(t.width, t.height)}, needs ${min}`, ids: [t.id], where: parentPath(t.path, t.name) }));
  for (const p of pairs) items.push({ title: `${p.a.name} and ${p.b.name}`, detail: `${num(p.gap, 1)} px apart, needs ${MIN_GAP}`, ids: [p.a.id, p.b.id], where: parentPath(p.a.path, p.a.name) });
  return {
    id: 'touch',
    title: 'Touch targets',
    verdict: verdictOf(small.length, targets.length, 'fail'),
    found: small.length,
    total: targets.length,
    summary: sentence(small.length, targets.length, 'target', [`is under ${min} px`, `are under ${min} px`], `are ${min} px or more`),
    note: '',
    items: items.slice(0, MOST_ITEMS),
  };
}

export interface ScreenHeadings {
  id: string;
  name: string;
  count: number;
  guessed: boolean;
  flags: Flag[];
}

export function headingSection(screens: ReadonlyArray<ScreenHeadings>): ReportSection {
  const items: ReportItem[] = [];
  let bad = 0;
  for (const s of screens) {
    if (s.flags.length > 0) bad++;
    for (const f of s.flags) items.push({ title: s.name, detail: f.text.replace(/\.$/, ''), ids: [f.id || s.id], where: '' });
  }
  const guessed = screens.filter((s) => s.guessed).length;
  return {
    id: 'headings',
    title: 'Headings',
    verdict: verdictOf(bad, screens.length, 'warn'),
    found: items.length,
    total: screens.length,
    summary: screens.length === 0 ? 'No headings found' : bad === 0 ? `In order on ${screens.length === 1 ? 'the one screen' : `all ${thousands(screens.length)} screens`}` : `Out of order on ${thousands(bad)} of ${pluralize(screens.length, 'screen')}`,
    note: guessed > 0 ? `Levels on ${pluralize(guessed, 'screen')} are partly guessed from names and sizes. Confirm them in Annotations.` : '',
    items: items.slice(0, MOST_ITEMS),
    opens: (screens.find((s) => s.flags.length > 0) || screens[0] || { id: undefined }).id,
  };
}

export function typeSection(rows: ReadonlyArray<TypeRow>): ReportSection {
  const off = new Set(offScaleKeys(rows));
  const items: ReportItem[] = [];
  let found = 0;
  let worst: Verdict = 'pass';
  for (const row of rows) {
    const issues = issuesOf(row, off.has(row.key));
    if (issues.length === 0) continue;
    found++;
    if (issues[0] === 'missing' || issues[0] === 'small') worst = 'fail';
    else if (worst !== 'fail') worst = 'warn';
    const ids = layersBehind(row, issues);
    items.push({ title: `${row.family} ${row.style} ${num(row.size, 2)}`, detail: issues.map((i, at) => (at === 0 ? ISSUE_TEXT[i] : ISSUE_TEXT[i].toLowerCase())).join(', '), ids: ids.slice(0, 200), where: pluralize(ids.length, 'layer') });
  }
  return {
    id: 'type',
    title: 'Type',
    verdict: rows.length === 0 ? 'none' : worst,
    found,
    total: rows.length,
    summary: sentence(found, rows.length, 'type setting', ['needs a look', 'need a look'], 'come from text styles'),
    note: '',
    items: items.slice(0, MOST_ITEMS),
  };
}

export function lintSection(result: Pick<LintResult, 'findings' | 'counts' | 'layers' | 'ignoredCount'>, switches: RuleSwitches): ReportSection {
  const groups = groupFindings(result, switches, 'all');
  const found = groups.reduce((n, g) => n + g.count, 0);
  const hard = groups.some((g) => g.rule.kind === 'error');
  return {
    id: 'lint',
    title: 'Lint',
    verdict: result.layers === 0 ? 'none' : found === 0 ? 'pass' : hard ? 'fail' : 'warn',
    found,
    total: result.layers,
    summary: result.layers === 0 ? 'No layers here' : found === 0 ? `Nothing in ${pluralize(result.layers, 'layer')}` : `${thousands(found)} ${found === 1 ? 'issue' : 'issues'} in ${thousands(result.layers)} ${result.layers === 1 ? 'layer' : 'layers'}`,
    note: result.ignoredCount ? `${pluralize(result.ignoredCount, 'finding')} ignored on purpose.` : '',
    items: groups.map((g) => {
      const names: string[] = [];
      for (const f of g.rows) if (names.length < 3 && names.indexOf(f.name) === -1) names.push(f.name);
      return { title: g.rule.title, detail: thousands(g.count), ids: g.rows.map((f) => f.id), where: names.join(', ') };
    }),
  };
}

export const VERDICT_TEXT: Record<Verdict, string> = { pass: 'Pass', warn: 'Look at', fail: 'Fail', none: 'Nothing to check' };

/** Checks by outcome, for the readout and its bar. */
export function tallyReport(sections: ReadonlyArray<ReportSection>): Record<Verdict, number> {
  const out: Record<Verdict, number> = { pass: 0, warn: 0, fail: 0, none: 0 };
  for (const s of sections) out[s.verdict]++;
  return out;
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ');

export function reportToMarkdown(report: Report): string {
  const lines = [`# Audit: ${cell(report.scope)}`, '', report.date, '', '| Check | Result | Found |', '| --- | --- | --- |'];
  for (const s of report.sections) lines.push(`| ${s.title} | ${VERDICT_TEXT[s.verdict]} | ${s.summary} |`);
  for (const s of report.sections) {
    if (s.items.length === 0 && !s.note) continue;
    lines.push('', `## ${s.title}`, '', `${s.summary}.`);
    if (s.items.length > 0) {
      lines.push('');
      for (const i of s.items) lines.push(`- **${cell(i.title)}**: ${cell(i.detail)}${i.where ? ` (${cell(i.where)})` : ''}`);
      const rest = s.id === 'touch' || s.id === 'text' || s.id === 'shapes' || s.id === 'type' ? s.found - s.items.length : 0;
      if (rest > 0) lines.push(`- ${thousands(rest)} more`);
    }
    if (s.note) lines.push('', s.note);
  }
  return `${lines.join('\n')}\n`;
}
