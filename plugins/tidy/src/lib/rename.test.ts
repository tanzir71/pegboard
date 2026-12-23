import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENAME,
  applyCase,
  applyPattern,
  buildFinder,
  caseSafe,
  findReplace,
  orderLayers,
  padNumber,
  planRename,
  sequence,
  stripTrailingNumbers,
  trimSpaces,
  usesNumbers,
  type RenameLayer,
  type RenameOptions,
} from './rename';

const layer = (id: string, name: string, x = 0, y = 0, z = 0, extra: Partial<RenameLayer> = {}): RenameLayer => ({
  id,
  name,
  type: 'FRAME',
  w: 320,
  h: 240.5,
  parent: 'Pricing',
  x,
  y,
  z,
  ...extra,
});

const opts = (patch: Partial<RenameOptions>): RenameOptions => ({ ...DEFAULT_RENAME, ...patch });

describe('padNumber and sequence', () => {
  it('pads to the width', () => {
    expect(padNumber(7, 1)).toBe('7');
    expect(padNumber(7, 2)).toBe('07');
    expect(padNumber(7, 3)).toBe('007');
    expect(padNumber(1234, 2)).toBe('1234');
    expect(padNumber(-3, 2)).toBe('-03');
  });

  it('counts up from start by step', () => {
    expect(sequence(4, 1, 1, false)).toEqual([1, 2, 3, 4]);
    expect(sequence(3, 10, 5, false)).toEqual([10, 15, 20]);
  });

  it('counts down over the same numbers', () => {
    expect(sequence(4, 1, 1, true)).toEqual([4, 3, 2, 1]);
    expect(sequence(3, 10, 5, true)).toEqual([20, 15, 10]);
    expect(sequence(0, 1, 1, true)).toEqual([]);
  });
});

describe('applyPattern', () => {
  const card = layer('1', 'Pricing');

  it('fills name and numbers', () => {
    expect(applyPattern('Card / $nn / $name', card, 3)).toBe('Card / 03 / Pricing');
    expect(applyPattern('$n-$nn-$nnn', card, 7)).toBe('7-07-007');
  });

  it('fills type, size and parent', () => {
    expect(applyPattern('$type $w x $h in $parent', card, 1)).toBe('Frame 320 x 240.5 in Pricing');
    expect(applyPattern('$type', layer('2', 'x', 0, 0, 0, { type: 'COMPONENT_SET' }), 1)).toBe('Component set');
  });

  it('lets tokens touch other text', () => {
    expect(applyPattern('$wx$h', card, 1)).toBe('320x240.5');
    expect(applyPattern('$name_$n', card, 4)).toBe('Pricing_4');
    expect(applyPattern('$names', card, 1)).toBe('Pricings');
    expect(applyPattern('$nnnnnnn', card, 5)).toBe('000005n');
  });

  it('keeps a doubled dollar as one dollar and never re-reads inserted text', () => {
    expect(applyPattern('$$name costs $$5', card, 1)).toBe('$name costs $5');
    expect(applyPattern('$name', layer('3', '$n $parent'), 9)).toBe('$n $parent');
  });

  it('knows when a pattern numbers the layers', () => {
    expect(usesNumbers('Card $nn')).toBe(true);
    expect(usesNumbers('$name / $type')).toBe(false);
    expect(usesNumbers('$$n')).toBe(false);
  });
});

describe('find and replace', () => {
  it('replaces plain text everywhere, ignoring case by default', () => {
    const { re } = buildFinder('card', false, false);
    expect(findReplace('Card / card copy', re as RegExp, 'Tile', false)).toBe('Tile / Tile copy');
  });

  it('matches case when asked', () => {
    const { re } = buildFinder('card', false, true);
    expect(findReplace('Card / card copy', re as RegExp, 'Tile', false)).toBe('Card / Tile copy');
  });

  it('treats plain text literally on both sides', () => {
    const { re } = buildFinder('a.b (1)', false, false);
    expect(findReplace('a.b (1) axb (1)', re as RegExp, '$1 $&', false)).toBe('$1 $& axb (1)');
  });

  it('supports capture groups in regular expressions', () => {
    const { re } = buildFinder('^(\\w+) (\\d+)$', true, false);
    expect(findReplace('Frame 2041', re as RegExp, '$2-$1', true)).toBe('2041-Frame');
    const swap = buildFinder('(\\w+)/(\\w+)', true, false);
    expect(findReplace('icon/home', swap.re as RegExp, '$2/$1', true)).toBe('home/icon');
  });

  it('reports a broken regular expression instead of throwing', () => {
    const finder = buildFinder('(unclosed', true, false);
    expect(finder.re).toBeNull();
    expect(finder.error).toMatch(/^This regular expression does not work/);
  });

  it('has nothing to do for an empty search', () => {
    expect(buildFinder('', true, false)).toEqual({ re: null, error: '' });
  });
});

describe('case', () => {
  it('converts every style', () => {
    expect(applyCase('Primary Button large', 'kebab', false)).toBe('primary-button-large');
    expect(applyCase('Primary Button large', 'snake', false)).toBe('primary_button_large');
    expect(applyCase('Primary Button large', 'camel', false)).toBe('primaryButtonLarge');
    expect(applyCase('Primary Button large', 'pascal', false)).toBe('PrimaryButtonLarge');
    expect(applyCase('primary-button_large', 'title', false)).toBe('Primary Button Large');
    expect(applyCase('primaryButtonLarge', 'sentence', false)).toBe('Primary button large');
    expect(applyCase('Leave Me', 'none', true)).toBe('Leave Me');
  });

  it('keeps slash groups and their spacing', () => {
    expect(applyCase('Button / Primary Large', 'kebab', true)).toBe('button / primary-large');
    expect(applyCase('Icon/Arrow Left/24', 'camel', true)).toBe('icon/arrowLeft/24');
    expect(applyCase('Button / Primary Large', 'kebab', false)).toBe('button-primary-large');
  });

  it('strips trailing numbers only after a separator', () => {
    expect(stripTrailingNumbers('Frame 2041')).toBe('Frame');
    expect(stripTrailingNumbers('Icon-24')).toBe('Icon');
    expect(stripTrailingNumbers('Card copy 2')).toBe('Card copy');
    expect(stripTrailingNumbers('H1')).toBe('H1');
    expect(stripTrailingNumbers('2041')).toBe('2041');
    expect(stripTrailingNumbers('Step 2 of 3 done')).toBe('Step 2 of 3 done');
  });

  it('trims and collapses spaces', () => {
    expect(trimSpaces('  Card   title \t')).toBe('Card title');
    expect(trimSpaces('Card')).toBe('Card');
  });

  it('flags names with letters outside ASCII', () => {
    expect(caseSafe('Card – Pricing → large')).toBe(true);
    expect(caseSafe('Café menu')).toBe(false);
    expect(caseSafe('日本語')).toBe(false);
  });
});

describe('orderLayers', () => {
  const layers = [layer('c', 'C', 0, 300, 0), layer('a', 'A', 0, 0, 2), layer('b', 'B', 400, 0, 1)];

  it('orders by rows, columns or the layers panel', () => {
    expect(orderLayers(layers, 'rows').map((l) => l.id)).toEqual(['a', 'b', 'c']);
    expect(orderLayers(layers, 'columns').map((l) => l.id)).toEqual(['a', 'c', 'b']);
    expect(orderLayers(layers, 'layers').map((l) => l.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('planRename', () => {
  const layers = [layer('3', 'Enterprise', 800, 0), layer('1', 'Pricing', 0, 0), layer('2', 'Teams', 400, 0)];

  it('numbers layers in canvas order', () => {
    const plan = planRename(layers, opts({ mode: 'pattern', pattern: 'Card / $nn / $name' }));
    expect(plan.rows.map((r) => r.to)).toEqual(['Card / 01 / Pricing', 'Card / 02 / Teams', 'Card / 03 / Enterprise']);
    expect(plan.rows.map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(plan.changed).toBe(3);
    expect(plan.unchanged).toBe(0);
  });

  it('applies start, step and descending', () => {
    const plan = planRename(layers, opts({ mode: 'pattern', pattern: '$n', start: 10, step: 10, descending: true }));
    expect(plan.rows.map((r) => r.to)).toEqual(['30', '20', '10']);
  });

  it('counts unchanged names instead of renaming them', () => {
    const plan = planRename(layers, opts({ mode: 'replace', find: 'Teams', replace: 'Team' }));
    expect(plan.changed).toBe(1);
    expect(plan.unchanged).toBe(2);
    expect(plan.rows.filter((r) => r.changed)).toEqual([{ id: '2', from: 'Teams', to: 'Team', changed: true }]);
    expect(plan.rows[0]).toEqual({ id: '1', from: 'Pricing', to: 'Pricing', changed: false });
  });

  it('never produces an empty name', () => {
    const plan = planRename(layers, opts({ mode: 'replace', find: '^Teams$', replace: '', regex: true }));
    expect(plan.empty).toBe(1);
    expect(plan.changed).toBe(0);
    expect(plan.rows.find((r) => r.id === '2')).toEqual({ id: '2', from: 'Teams', to: 'Teams', changed: false });
    expect(planRename(layers, opts({ mode: 'pattern', pattern: '' })).empty).toBe(3);
  });

  it('stops on a broken regular expression', () => {
    const plan = planRename(layers, opts({ mode: 'replace', find: '[', replace: 'x', regex: true }));
    expect(plan.error).not.toBe('');
    expect(plan.changed).toBe(0);
  });

  it('runs trim, strip and case in that order', () => {
    const messy = [layer('1', '  Hero Card  12 '), layer('2', 'hero-card'), layer('3', 'Über Card 2')];
    const plan = planRename(messy, opts({ mode: 'case', caseStyle: 'kebab', stripNumbers: true, trim: true, order: 'layers' }));
    const byId = (id: string) => plan.rows.find((r) => r.id === id);
    expect(byId('1')?.to).toBe('hero-card');
    expect(byId('2')?.changed).toBe(false);
    // Non-ASCII letters: trimmed and stripped, but the case is left alone.
    expect(byId('3')?.to).toBe('Über Card');
    expect(plan.kept).toBe(1);
    expect(plan.changed).toBe(2);
    expect(plan.unchanged).toBe(1);
  });
});
