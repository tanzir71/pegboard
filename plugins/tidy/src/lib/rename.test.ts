import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENAME,
  RECIPES,
  applyAffix,
  applyCase,
  applyPattern,
  buildFinder,
  caseSafe,
  contentNeeds,
  findReplace,
  letters,
  orderLayers,
  padNumber,
  planRename,
  renameSteps,
  sequence,
  stripTrailingNumbers,
  textName,
  trimSpaces,
  usesNumbers,
  willRename,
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

describe('names from content', () => {
  const card = { ...layer('1', 'Frame 1'), text: ' Starter\n plan ', main: 'Card', color: '#0D99FF' };
  it('fills text, main component, colour and letters', () => {
    expect(applyPattern('$text / $main $color $A', card, 28)).toBe('Starter plan / Card #0D99FF AB');
    expect([letters(1), letters(26), letters(27), letters(703)]).toEqual(['A', 'Z', 'AA', 'AAA']);
    expect(textName('The quick brown fox jumps over the lazy dog again')).toBe('The quick brown fox jumps over the lazy');
  });
  it('keeps the name when there is nothing to name after', () => {
    const plan = planRename([card, layer('2', 'Frame 2')], opts({ pattern: 'Card $text' }));
    expect(plan.rows.map((r) => r.to)).toEqual(['Card Starter plan', 'Frame 2']);
    expect(plan.empty).toBe(1);
  });
  it('only asks for what a pattern uses', () => {
    expect(contentNeeds({ mode: 'pattern', pattern: '$text $n' })).toEqual({ text: true, main: false, color: false });
    expect(contentNeeds({ mode: 'case', pattern: '$text' })).toEqual({ text: false, main: false, color: false });
  });
});

describe('add and trim', () => {
  it('cuts both ends, then adds', () => {
    expect(applyAffix('ic_arrow_24', { prefix: 'icon/', suffix: '', cutStart: 3, cutEnd: 3, trim: true })).toBe('icon/arrow');
    expect(applyAffix('ab', { prefix: '', suffix: '!', cutStart: 5, cutEnd: 5, trim: false })).toBe('!');
  });
});

describe('clashes', () => {
  const variable = (id: string, name: string) => ({ ...layer(id, name), group: 'c', rule: 'variable' as const });
  const lower = opts({ mode: 'case', caseStyle: 'lower' });
  it('refuses doubles where names must be unique, and only warns elsewhere', () => {
    const list = [variable('1', 'Blue'), variable('2', 'blue'), variable('3', 'RED'), variable('4', 'Red'), variable('5', 'Ink')];
    const strict = planRename(list, lower, { unique: true });
    expect(strict.rows.map((r) => r.flag)).toEqual(['taken', undefined, 'twin', 'twin', undefined]);
    expect([strict.changed, strict.blocked, strict.clashes]).toEqual([1, 3, 3]);
    const loose = planRename(list, lower);
    expect([loose.changed, loose.blocked, loose.clashes]).toEqual([4, 0, 3]);
    expect(willRename(strict.rows[0], true)).toBe(false);
    expect(willRename(loose.rows[0], false)).toBe(true);
  });
  it('flags characters Figma does not take', () => {
    const plan = planRename([variable('1', 'space')], opts({ mode: 'affix', suffix: '.100' }), { unique: true });
    expect(plan.rows[0].flag).toBe('invalid');
    expect(plan.changed).toBe(0);
  });
  it('leaves skipped layers out of the numbering but keeps their names taken', () => {
    const plan = planRename([layer('1', 'a'), layer('2', 'Card 1'), layer('3', 'c')], opts({ pattern: 'Card $n', order: 'layers' }), { skip: new Set(['2']) });
    expect(plan.rows.map((r) => [r.to, r.flag])).toEqual([
      ['Card 1', 'taken'],
      ['Card 1', undefined],
      ['Card 2', undefined],
    ]);
  });
  it('steps aside only where names cross', () => {
    expect(renameSteps([{ id: '1', from: 'a', to: 'b' }, { id: '2', from: 'b', to: 'c' }])).toEqual([
      { id: '2', name: 'renaming 2 b' },
      { id: '1', name: 'b' },
      { id: '2', name: 'c' },
    ]);
  });
});

describe('recipes', () => {
  const run = (name: string, from: string) => {
    const recipe = RECIPES.filter((r) => r.name === name)[0];
    return planRename([layer('1', from)], { ...DEFAULT_RENAME, ...recipe.options }).rows[0].to;
  };
  it('do what their names say', () => {
    expect(run('Drop copy numbers', 'Card copy 3')).toBe('Card');
    expect(run('Drop copy numbers', 'Hero copy')).toBe('Hero');
    expect(run('Drop copy numbers', 'Frame 2041')).toBe('Frame');
    expect(run('Drop copy numbers', 'H1')).toBe('H1');
    expect(run('Dashes to slashes', 'icon-arrow_right')).toBe('icon / arrow / right');
    expect(run('Swap both sides of a slash', 'Primary / Button')).toBe('Button / Primary');
    expect(run('kebab-case for code', 'Card/Pricing Plan')).toBe('card/pricing-plan');
  });
});
