import { describe, expect, it } from 'vitest';
import { CLEAN_KINDS, NO_COUNTS, countClean, dropTwins, idsOf, isFraction, keptLines, planClean, reportLines, roundBox, skipKey, tally, type CleanAction, type CleanNode } from './clean';

/** A visible, unlocked, drawn layer on whole pixels. Tests override what they need. */
const node = (id: string, patch: Partial<CleanNode> = {}, children: CleanNode[] = []): CleanNode => ({
  id,
  type: 'RECTANGLE',
  visible: true,
  locked: false,
  opacity: 1,
  children,
  inUse: true,
  deadPaints: 0,
  styledPaints: 0,
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  canMove: true,
  canResizeW: true,
  canResizeH: true,
  definition: false,
  inAutoLayout: false,
  plain: false,
  ...patch,
});
const frame = (id: string, patch: Partial<CleanNode> = {}, children: CleanNode[] = []) => node(id, { type: 'FRAME', inUse: false, ...patch }, children);
const group = (id: string, patch: Partial<CleanNode> = {}, children: CleanNode[] = []) => node(id, { type: 'GROUP', inUse: false, plain: true, ...patch }, children);
const ops = (actions: CleanAction[]) => actions.map((a) => `${a.op}:${a.id}`);

describe('roundBox', () => {
  const all = { move: true, width: true, height: true };

  it('spots fractions and ignores float noise', () => {
    expect(isFraction(12.5)).toBe(true);
    expect(isFraction(12)).toBe(false);
    expect(isFraction(12.0000001)).toBe(false);
    expect(isFraction(-0.25)).toBe(true);
  });

  it('returns only the values that change', () => {
    expect(roundBox({ x: 10.4, y: 20, w: 99.6, h: 50 }, all)).toEqual({ x: 10, w: 100 });
    expect(roundBox({ x: 10, y: 20, w: 100, h: 50 }, all)).toBeNull();
    expect(roundBox({ x: -3.5, y: 0.5, w: 10, h: 10 }, all)).toEqual({ x: -3, y: 1 });
  });

  it('respects what may be changed', () => {
    const box = { x: 10.4, y: 20.4, w: 99.6, h: 50.2 };
    expect(roundBox(box, { move: false, width: true, height: false })).toEqual({ w: 100 });
    expect(roundBox(box, { move: true, width: false, height: false })).toEqual({ x: 10, y: 20 });
    expect(roundBox(box, { move: false, width: false, height: false })).toBeNull();
  });

  it('never rounds a size down to nothing', () => {
    expect(roundBox({ x: 0, y: 0, w: 0.3, h: 0.4 }, all)).toEqual({ w: 1, h: 1 });
    // A line's zero height is not a fraction and stays.
    expect(roundBox({ x: 0, y: 0, w: 120, h: 0 }, all)).toBeNull();
  });
});

describe('planClean: hidden and zero-opacity layers', () => {
  it('deletes the hidden layer once, not what is inside it', () => {
    const tree = [frame('page-frame', { inUse: true }, [frame('hidden', { visible: false }, [node('a', { visible: false }), node('b')]), node('c')])];
    const plan = planClean(tree, ['hidden']);
    expect(ops(plan.actions)).toEqual(['remove:hidden']);
  });

  it('never deletes a component, what is inside one, or what contains one', () => {
    const tree = [
      node('component', { type: 'COMPONENT', definition: true, visible: false }),
      node('set', { type: 'COMPONENT_SET', definition: true }, [
        node('variant', { type: 'COMPONENT', definition: true, visible: false }, [node('inner', { definition: true, visible: false })]),
      ]),
      frame('shelf', { visible: false }, [node('kept-component', { type: 'COMPONENT', definition: true }), node('stray', { visible: false })]),
      node('plain-hidden', { visible: false }),
    ];
    const plan = planClean(tree, ['hidden']);
    // The shelf holds a component, so it stays, but the stray hidden layer inside it still goes.
    expect(ops(plan.actions)).toEqual(['remove:stray', 'remove:plain-hidden']);
    expect(plan.kept.hiddenDefinitions).toBe(4);
  });

  it('treats zero opacity the same way and does not count a layer twice', () => {
    const tree = [node('ghost', { opacity: 0 }), node('both', { opacity: 0, visible: false }), node('kept', { opacity: 0, visible: false, definition: true }), node('faint', { opacity: 0.02 })];
    const plan = planClean(tree, ['hidden', 'zero']);
    expect(plan.actions).toEqual([
      { kind: 'zero', op: 'remove', id: 'ghost' },
      { kind: 'hidden', op: 'remove', id: 'both' },
    ]);
    expect(plan.kept.hiddenDefinitions).toBe(1);
    expect(plan.kept.zeroDefinitions).toBe(0);
    expect(planClean(tree, ['zero']).kept.zeroDefinitions).toBe(1);
  });
});

describe('planClean: empty groups and frames', () => {
  it('deletes frames with no children and nothing drawn', () => {
    const tree = [frame('empty'), frame('filled', { inUse: true }), frame('holder', {}, [node('rect')]), node('rect-2')];
    expect(ops(planClean(tree, ['empty']).actions)).toEqual(['remove:empty']);
  });

  it('removes the outermost container when everything inside is empty', () => {
    const tree = [frame('outer', {}, [group('g', {}, [frame('inner')]), frame('inner-2')]), frame('other', {}, [frame('inner-3'), node('rect')])];
    expect(ops(planClean(tree, ['empty']).actions)).toEqual(['remove:outer', 'remove:inner-3']);
  });

  it('counts a frame as empty once its hidden children are deleted', () => {
    const tree = [frame('shell', {}, [node('ghost', { visible: false })])];
    expect(ops(planClean(tree, ['empty']).actions)).toEqual([]);
    expect(planClean(tree, ['hidden', 'empty']).actions).toEqual([{ kind: 'empty', op: 'remove', id: 'shell' }]);
  });

  it('keeps spacers, components and frames that hold one', () => {
    const tree = [
      frame('stack', { inUse: true }, [frame('spacer', { inAutoLayout: true }), node('label')]),
      frame('empty-component', { type: 'COMPONENT', definition: true }),
      frame('hollow-auto', { inAutoLayout: true }, [frame('inside')]),
    ];
    const plan = planClean(tree, ['empty']);
    // A frame in auto layout that only held empty frames is not a spacer: it had content to remove.
    expect(ops(plan.actions)).toEqual(['remove:hollow-auto']);
    expect(plan.kept.spacers).toBe(1);
    expect(plan.kept.emptyDefinitions).toBe(0);
    const set = [node('set', { type: 'COMPONENT_SET', definition: true, inUse: false }, [frame('slot', { definition: true })])];
    expect(planClean(set, ['empty']).kept.emptyDefinitions).toBe(1);
    expect(planClean(set, ['empty']).actions).toEqual([]);
  });
});

describe('planClean: single-child groups', () => {
  it('ungroups from the inside out', () => {
    const tree = [group('g1', {}, [group('g2', {}, [node('rect')])]), group('pair', {}, [node('a'), node('b')])];
    expect(ops(planClean(tree, ['single']).actions)).toEqual(['ungroup:g2', 'ungroup:g1']);
  });

  it('keeps groups that carry something of their own', () => {
    const tree = [group('faded', { plain: false }, [node('rect')])];
    const plan = planClean(tree, ['single']);
    expect(plan.actions).toEqual([]);
    expect(plan.kept.groups).toBe(1);
  });

  it('ungroups a pair once its hidden half is deleted, and plans nothing else for the group', () => {
    const tree = [group('pair', { locked: true, x: 0.5 }, [node('ghost', { visible: false }), node('rect', { x: 0.5 })])];
    const plan = planClean(tree, ['hidden', 'single', 'locked', 'fraction']);
    expect(ops(plan.actions)).toEqual(['remove:ghost', 'round:rect', 'ungroup:pair']);
  });

  it('does not ungroup a group whose only child is being deleted', () => {
    const tree = [group('g', {}, [node('ghost', { visible: false })])];
    expect(ops(planClean(tree, ['hidden', 'single']).actions)).toEqual(['remove:ghost']);
  });
});

describe('planClean: paints, locks and fractions', () => {
  const tree = [
    frame('card', { inUse: true, deadPaints: 2, locked: true, x: 10.5, w: 320.4 }, [
      node('label', { type: 'TEXT', y: 12.25, canResizeW: false, canResizeH: false, h: 17.6 }),
      node('icon', { type: 'VECTOR', x: 3.3, w: 13.33, canMove: false, canResizeW: false, canResizeH: false }),
      node('fill', { styledPaints: 1, canMove: false, w: 319.5 }),
    ]),
  ];

  it('plans children before their parent', () => {
    const plan = planClean(tree, ['paints', 'locked', 'fraction']);
    expect(plan.actions).toEqual([
      { kind: 'fraction', op: 'round', id: 'label', move: true, width: false, height: false },
      { kind: 'fraction', op: 'round', id: 'fill', move: false, width: true, height: true },
      { kind: 'paints', op: 'paints', id: 'card', count: 2 },
      { kind: 'locked', op: 'unlock', id: 'card' },
      { kind: 'fraction', op: 'round', id: 'card', move: true, width: true, height: true },
    ]);
    expect(plan.kept.styledPaints).toBe(1);
  });

  it('leaves artwork and auto-sized text alone', () => {
    const ids = idsOf(tree, 'fraction');
    expect(ids).toEqual(['label', 'fill', 'card']);
    expect(ids).not.toContain('icon');
  });
});

describe('countClean', () => {
  const tree = [
    frame('screen', { inUse: true, y: 0.5 }, [
      node('ghost', { visible: false, locked: true }),
      frame('empty'),
      group('wrap', {}, [node('rect', { deadPaints: 1 })]),
      node('faded', { opacity: 0 }),
    ]),
  ];

  it('counts each rule on its own', () => {
    const { counts } = countClean(tree);
    expect(counts).toEqual({ ...NO_COUNTS, hidden: 1, empty: 1, single: 1, paints: 1, fraction: 1, locked: 1, zero: 1 });
  });

  it('counts fewer when rules overlap in one run', () => {
    // The locked layer is hidden and gets deleted, so there is nothing left to unlock.
    const plan = planClean(tree, CLEAN_KINDS);
    expect(tally(plan.actions)).toEqual({ ...NO_COUNTS, hidden: 1, empty: 1, single: 1, paints: 1, fraction: 1, locked: 0, zero: 1 });
  });
});

describe('report', () => {
  it('writes one line per rule that did something', () => {
    expect(reportLines({ ...NO_COUNTS, hidden: 12, empty: 1, single: 4, paints: 7, fraction: 31, locked: 0, zero: 1 }, 9)).toEqual([
      'Deleted 12 hidden layers',
      'Deleted 1 zero-opacity layer',
      'Deleted 1 empty group or frame',
      'Ungrouped 4 single-child groups',
      'Removed 9 invisible paints from 7 layers',
      'Rounded 31 layers to whole pixels',
    ]);
    expect(reportLines({ ...NO_COUNTS, hidden: 0, empty: 0, single: 0, paints: 0, fraction: 0, locked: 0, zero: 0 }, 0)).toEqual([]);
  });

  it('explains what was kept for the ticked rules only', () => {
    const kept = { hiddenDefinitions: 2, zeroDefinitions: 1, emptyDefinitions: 0, spacers: 1, groups: 3, styledPaints: 1 };
    expect(keptLines(kept, ['hidden', 'empty'])).toEqual([
      '2 layers kept: they are components, or sit inside or around one.',
      '1 empty frame kept: auto layout places it, so it may be a spacer.',
    ]);
    expect(keptLines(kept, ['zero', 'single', 'paints'])).toEqual([
      '1 layer kept: it is a component, or sits inside or around one.',
      '3 groups kept: they carry opacity, an effect, a mask, a lock or an export setting.',
      '1 invisible paint kept: it belongs to a style.',
    ]);
    expect(keptLines(kept, [])).toEqual([]);
  });
});

describe('the newer rules', () => {
  const plan = (roots: CleanNode[], kinds: Parameters<typeof planClean>[1], skip?: Set<string>) => planClean(roots, kinds, skip);

  it('deletes stray layers, but not masks, gaps in auto layout or parts of components', () => {
    const roots = [node('a', { stray: true }), node('b', { stray: true, mask: true }), node('c', { stray: true, inAutoLayout: true }), node('d', { stray: true, definition: true })];
    const result = plan(roots, ['stray']);
    expect(ops(result.actions)).toEqual(['remove:a']);
    expect(result.kept.placed).toBe(1);
  });

  it('keeps hidden layers a variable can show, and transparent masks', () => {
    const result = plan([node('a', { visible: false, switched: true }), node('b', { visible: false }), node('c', { opacity: 0, mask: true })], ['hidden', 'zero']);
    expect(ops(result.actions)).toEqual(['remove:b']);
    expect(keptLines(result.kept, ['hidden'])).toEqual(['1 hidden layer kept: a variable can show it again.']);
  });

  it('counts guides one by one and images by layer', () => {
    const result = plan([node('p', { type: 'PAGE', guides: 4 }), node('i', { brokenImages: 2 })], ['guides', 'images']);
    expect(tally(result.actions)).toEqual({ ...NO_COUNTS, guides: 4, images: 1 });
  });

  it('leaves out what was unticked, and then still looks inside it', () => {
    const roots = [frame('a', { visible: false }, [node('b', { deadPaints: 1 })]), node('c', { visible: false })];
    expect(ops(plan(roots, ['hidden', 'paints']).actions)).toEqual(['remove:a', 'remove:c']);
    expect(ops(plan(roots, ['hidden', 'paints'], new Set([skipKey('hidden', 'a')])).actions)).toEqual(['paints:b', 'remove:c']);
  });
});

describe('dropTwins', () => {
  const red = { type: 'SOLID', color: { r: 1, g: 0, b: 0 } };
  const blue = { type: 'SOLID', color: { r: 0, g: 0, b: 1 } };
  it('drops opaque copies and keeps the one on top', () => {
    expect(dropTwins([red, blue, { ...red, visible: true, opacity: 1 }])).toEqual({ keep: [blue, { ...red, visible: true, opacity: 1 }], removed: 1, stacked: 0 });
  });
  it('keeps see-through copies, because they add up', () => {
    const glass = { ...red, opacity: 0.5 };
    expect(dropTwins([glass, glass])).toEqual({ keep: [glass, glass], removed: 0, stacked: 1 });
  });
  it('does not touch hidden or different paints', () => {
    const off = { ...red, visible: false };
    expect(dropTwins([off, off, red, blue]).removed).toBe(0);
  });
});
