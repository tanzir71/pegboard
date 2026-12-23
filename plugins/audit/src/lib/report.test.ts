import { describe, expect, it } from 'vitest';
import type { ContrastRow } from './contrast';
import { DEFAULT_SWITCHES, emptyCounts } from './lint';
import { headingSection, lintSection, reportToMarkdown, shapeSection, tallyReport, textSection, touchSection, typeSection } from './report';
import type { TypeRow } from './typeaudit';

const text = (id: string, ratio: number, large = false): ContrastRow => ({
  id, name: `Text ${id}`, path: `Page | one / Text ${id}`, fontSize: large ? 32 : 14, fontWeight: 400, fg: '#777777', bg: '#FFFFFF', ratio, lc: 60, large,
  aa: ratio >= (large ? 3 : 4.5), aaa: ratio >= (large ? 4.5 : 7), required: large ? 3 : 4.5, runs: 1, fix: null, fixAaa: null,
});
const target = (id: string, x: number, size: number) => ({ id, name: `Button ${id}`, path: `Bar / Button ${id}`, why: '', x, y: 0, width: size, height: size });

describe('sections', () => {
  it('counts text against the chosen level', () => {
    const rows = [text('a', 2.5), text('b', 5), text('c', 3.4, true)];
    const aa = textSection(rows, 'aa', 0);
    expect(aa.summary).toBe('1 of 3 text layers fails AA');
    expect(aa.items[0]).toEqual({ title: 'Text a', detail: '#777777 on #FFFFFF is 2.5, needs 4.5', ids: ['a'], where: 'Page | one' });
    expect(textSection(rows, 'aaa', 0).found).toBe(3);
    expect(textSection([text('b', 5)], 'aa', 0).summary).toBe('The one text layer passes AA');
  });
  it('does not call an unmeasured page a pass', () => {
    const s = textSection([], 'aa', 2);
    expect(s.verdict).toBe('warn');
    expect(s.note).toContain('2 text layers over a picture');
    expect(shapeSection([], 0).verdict).toBe('none');
  });
  it('lists small targets and crowded pairs', () => {
    const s = touchSection([target('a', 0, 20), target('b', 22, 20), target('c', 200, 48)], 44);
    expect(s.summary).toBe('2 of 3 targets are under 44 px');
    expect(s.items.map((i) => i.detail)).toEqual(['20 × 20, needs 44', '20 × 20, needs 44', '2 px apart, needs 8']);
  });
  it('says when headings are guessed', () => {
    const s = headingSection([{ id: '1', name: 'Home', count: 3, guessed: true, flags: [{ id: '9', text: 'Skips h2' }] }, { id: '2', name: 'About', count: 1, guessed: false, flags: [] }]);
    expect(s.verdict).toBe('warn');
    expect(s.summary).toBe('Out of order on 1 of 2 screens');
    expect(s.items[0].ids).toEqual(['9']);
    expect(s.note).toContain('1 screen');
  });
  it('sums up type and lint', () => {
    const row = (key: string, size: number, flags: TypeRow['flags']): TypeRow => ({ key, family: 'Inter', style: 'Regular', size, lineHeight: 'Auto', ratio: null, layers: 2, ids: ['1', '2'], styled: 'all', unstyledLayers: 0, unstyledIds: [], styleNames: ['Body'], flags });
    expect(typeSection([row('a', 16, []), row('b', 10, ['small'])])).toMatchObject({ verdict: 'fail', found: 1, summary: '1 of 2 type settings needs a look' });
    expect(typeSection([row('a', 16, [])]).verdict).toBe('pass');
    const counts = { ...emptyCounts(), gap: 240, hidden: 3 };
    const f = (n: number) => ({ rule: 'gap' as const, id: String(n), name: n < 2 ? 'Card' : `Row ${n}`, path: '', detail: 'Gap 13' });
    const lint = lintSection({ findings: [f(0), f(1), f(2)], counts, layers: 1200, ignoredCount: 0 }, { ...DEFAULT_SWITCHES, hidden: false });
    expect(lint).toMatchObject({ verdict: 'warn', found: 240, summary: '240 issues in 1,200 layers' });
    expect(lint.items).toEqual([{ title: 'Gap off the scale', detail: '240', ids: ['0', '1', '2'], where: 'Card, Row 2' }]);
  });
});

describe('the written report', () => {
  const rows = Array.from({ length: 60 }, (_, i) => text(String(i), 2));
  const report = { scope: 'Checkout', date: '4 March 2026', sections: [textSection(rows, 'aa', 0), headingSection([])] };
  it('has a table, the findings and what was left out', () => {
    const md = reportToMarkdown(report);
    expect(md).toContain('| Text contrast | Fail | 60 of 60 text layers fail AA |');
    expect(md).toContain('| Headings | Nothing to check | No headings found |');
    expect(md).toContain('- **Text 0**: #777777 on #FFFFFF is 2, needs 4.5 (Page \\| one)');
    expect(md).toContain('- 10 more');
    expect(md).not.toContain('## Headings');
  });
  it('tallies the checks', () => {
    expect(tallyReport(report.sections)).toEqual({ pass: 0, warn: 0, fail: 1, none: 1 });
  });
});
