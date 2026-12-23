import { rgbToHex } from '@ofp/shared';
import { describe, expect, it } from 'vitest';
import { col, n, sampleFile, to, v } from '../testing/sample';
import { applyCase, fillPattern, planBulk, readCell, renameSteps, scopesThatFit, type BulkAction, type VarChange } from './bulk';
import { indexVars } from './vars';

const rename = (extra: Partial<Extract<BulkAction, { kind: 'rename' }>>): BulkAction => ({ kind: 'rename', find: '', replace: '', regex: false, matchCase: false, lastOnly: false, case: 'keep', ...extra });
const names = (changes: VarChange[]) => changes.map((c) => (c.field === 'name' ? `${c.from} > ${c.to}` : c.field));

describe('planBulk', () => {
  it('renames with plain text, taking the replacement literally', () => {
    const plan = planBulk(sampleFile(), ['ink', 'paper', 's4'], rename({ find: 'GRAY', replace: 'neutral/$1' }));
    expect(names(plan.changes)).toEqual(['gray/900 > neutral/$1/900', 'gray/50 > neutral/$1/50']);
    expect(plan.same).toBe(1);
  });
  it('renames with a pattern and its groups', () => {
    const plan = planBulk(sampleFile(), ['ink', 'paper'], rename({ find: '^gray/(\\d+)$', replace: 'grey-$1', regex: true }));
    expect(names(plan.changes)).toEqual(['gray/900 > grey-900', 'gray/50 > grey-50']);
    expect(planBulk(sampleFile(), ['ink'], rename({ find: '(', regex: true })).changes).toEqual([]);
  });
  it('changes case part by part and only at the end when asked', () => {
    expect(applyCase('text/primaryLink', 'kebab')).toBe('text/primary-link');
    expect(applyCase('text/primary link', 'pascal')).toBe('Text/PrimaryLink');
    expect(names(planBulk(sampleFile(), ['text'], rename({ case: 'upper', lastOnly: true })).changes)).toEqual(['text/primary > text/PRIMARY']);
  });
  it('refuses a name that is taken, or that two would share', () => {
    const clash = planBulk(sampleFile(), ['ink'], rename({ find: '900', replace: '50' }));
    expect(clash.changes).toEqual([]);
    expect(clash.skipped).toEqual([{ name: 'gray/900', reason: 'Would become gray/50, which is already in the collection' }]);
    const both = planBulk(sampleFile(), ['ink', 'paper'], rename({ find: '\\d+', replace: 'x', regex: true }));
    expect(names(both.changes)).toEqual(['gray/900 > gray/x']);
    expect(both.skipped).toEqual([{ name: 'gray/50', reason: 'Would become gray/x, which gray/900 becomes too' }]);
  });
  it('lets two variables trade names', () => {
    const steps = renameSteps([
      { id: 'a', from: 'x', to: 'y', collectionId: 'c' },
      { id: 'b', from: 'y', to: 'x', collectionId: 'c' },
      { id: 'd', from: 'q', to: 'z', collectionId: 'c' },
    ]);
    expect(steps).toEqual([{ id: 'd', to: 'z' }, { id: 'a', to: 'y (moving 1)' }, { id: 'b', to: 'x' }, { id: 'a', to: 'y' }]);
  });
  it('moves to another group, with or without the groups inside', () => {
    expect(names(planBulk(sampleFile(), ['text', 'icon'], { kind: 'group', to: 'content', keepInner: true, from: 'text' }).changes)).toEqual(['text/primary > content/primary']);
    expect(planBulk(sampleFile(), ['text', 'icon'], { kind: 'group', to: 'content', keepInner: true, from: 'text' }).skipped[0].reason).toBe('Would become content/primary, which text/primary becomes too');
    expect(names(planBulk(sampleFile(), ['s4'], { kind: 'group', to: '', keepInner: false, from: '' }).changes)).toEqual(['space/4 > 4']);
  });
  it('adjusts colours and leaves references and numbers alone', () => {
    const plan = planBulk(sampleFile(), ['raw', 'text', 's4'], { kind: 'color', shift: { light: 0, saturate: 0, hue: 0, alpha: 50 }, modes: ['l'] });
    expect(plan.changes).toHaveLength(1);
    const c = plan.changes[0];
    expect(c.field === 'value' && c.to.kind === 'color' && rgbToHex(c.to.color)).toBe('#11111180');
    expect(plan.skipped.map((s) => s.reason)).toEqual(['Follows another variable in Light', 'Is not a colour']);
  });
  it('takes the amounts as the panel shows them, in per cent', () => {
    const plan = planBulk(sampleFile(), ['raw'], { kind: 'color', shift: { light: 50, saturate: 0, hue: 0, alpha: null }, modes: ['l'] });
    const c = plan.changes[0];
    const lightness = c.field === 'value' && c.to.kind === 'color' ? c.to.color.r : 0;
    expect(lightness).toBeGreaterThan(0.4);
    expect(lightness).toBeLessThan(0.7);
  });
  it('scales, adds to and rounds numbers', () => {
    const run = (op: 'multiply' | 'add' | 'round' | 'set', amount: number) => {
      const c = planBulk(sampleFile(), ['s4'], { kind: 'number', op, amount, modes: null }).changes[0];
      return c && c.field === 'value' ? c.to : null;
    };
    expect(run('multiply', 1.25)).toEqual(n(20));
    expect(run('add', -4)).toEqual(n(12));
    expect(run('round', 10)).toEqual(n(20));
    expect(run('multiply', 1)).toBeNull();
  });
  it('sets scopes only where they fit', () => {
    expect(scopesThatFit('color', ['TEXT_FILL', 'GAP'])).toEqual(['TEXT_FILL']);
    expect(scopesThatFit('number', ['TEXT_FILL'])).toBeNull();
    expect(scopesThatFit('string', ['ALL_SCOPES'])).toEqual(['ALL_SCOPES']);
    const plan = planBulk(sampleFile(), ['ink', 's4'], { kind: 'scopes', scopes: ['GAP'] });
    expect(plan.changes).toEqual([]);
    expect(plan.same).toBe(1);
    expect(plan.skipped).toHaveLength(1);
  });
  it('fills code syntax from a pattern and takes it away again', () => {
    expect(fillPattern('var(--{kebab})', 'text/primaryLink', 'Theme')).toBe('var(--text-primary-link)');
    expect(fillPattern('{collection}.{dots} {nope}', 'text/primary link', 'Theme')).toBe('Theme.text.primaryLink {nope}');
    const file = sampleFile();
    file.variables[0].syntax.WEB = 'old';
    const plan = planBulk(file, ['ink', 'paper'], { kind: 'code', platform: 'WEB', pattern: null });
    expect(plan.changes).toEqual([{ id: 'ink', name: 'gray/900', field: 'syntax', platform: 'WEB', from: 'old', to: null }]);
    expect(plan.same).toBe(1);
  });
  it('hands a value on to whatever pointed at a deleted variable', () => {
    const all = planBulk(sampleFile(), ['ink'], { kind: 'delete', keepValues: false });
    expect(all.changes).toEqual([{ id: 'ink', name: 'gray/900', field: 'delete' }]);
    const plan = planBulk(sampleFile(), ['ink'], { kind: 'delete', keepValues: true });
    expect(plan.changes.filter((c) => c.field === 'value').map((c) => c.name).sort()).toEqual(['icon/primary', 'text/lost', 'text/primary']);
    expect(plan.changes[plan.changes.length - 1].field).toBe('delete');
    // A reference to a deleted middle step goes to what that step pointed at, and stays live.
    const file = sampleFile();
    file.variables.push(v('top', 'top', 'theme', { l: to('text'), d: to('text') }));
    const chain = planBulk(file, ['text'], { kind: 'delete', keepValues: true }).changes.filter((c) => c.field === 'value');
    expect(chain.map((c) => (c.field === 'value' ? [c.mode, c.to] : null)).sort()).toEqual([['d', to('paper')], ['l', to('ink')]]);
  });
  it('reads cells: values, sums and references', () => {
    const ix = indexVars(sampleFile());
    const cell = (id: string, text: string) => readCell(ix, ix.byId.get(id)!, text);
    expect(cell('ink', '112233')).toEqual(col('#112233'));
    expect(cell('ink', 'blurple')).toBe('Not a colour');
    expect(cell('s4', '16 * 1.5')).toEqual(n(24));
    expect(cell('s4', '2rem')).toEqual(n(32));
    expect(cell('raw', '{gray/900}')).toEqual(to('ink'));
    expect(cell('raw', '{Primitives/gray/50}')).toEqual(to('paper'));
    expect(cell('raw', '{space/4}')).toBe('space/4 is not the same kind of variable');
    expect(cell('ink', '{text/primary}')).toBe('text/primary already points here, so this would go round in a circle');
    expect(cell('ink', '{nope}')).toBe('There is no variable called nope');
  });
});
