import { describe, expect, it } from 'vitest';
import { assess, closePairs, formatSize, gapBetween, interactiveTerm, isPointerTrigger, isTooSmall, nameWords, type TargetBox } from './targets';

const box = (id: string, x: number, y: number, width: number, height: number): TargetBox => ({ id, x, y, width, height });

describe('interactiveTerm', () => {
  it('finds the listed words whatever the case or separator', () => {
    const cases: Array<[string, string]> = [
      ['Button', 'button'],
      ['button/primary/large', 'button'],
      ['Primary-Btn', 'btn'],
      ['CTA', 'cta'],
      ['Footer link', 'link'],
      ['Tab', 'tab'],
      ['Tab2', 'tab'],
      ['Filter chip', 'chip'],
      ['Toggle / On', 'toggle'],
      ['Switch', 'switch'],
      ['Checkbox', 'checkbox'],
      ['Radio', 'radio'],
      ['Input', 'input'],
      ['Email field', 'field'],
      ['Nav', 'nav'],
      ['primaryButton', 'button'],
      ['SubmitBTN', 'btn'],
      ['Dropdown', 'dropdown'],
      ['Volume slider', 'slider'],
    ];
    for (const [name, term] of cases) expect(interactiveTerm(name), name).toBe(term);
  });

  it('reports the longer phrase when there is one', () => {
    expect(interactiveTerm('Icon button')).toBe('icon button');
    expect(interactiveTerm('IconButton / Close')).toBe('icon button');
    expect(interactiveTerm('Menu item')).toBe('menu item');
    expect(interactiveTerm('menu-item-active')).toBe('menu item');
    expect(interactiveTerm('Radio button')).toBe('radio button');
    expect(interactiveTerm('Search field')).toBe('search field');
    expect(interactiveTerm('Nav item / Home')).toBe('nav item');
  });

  it('matches whole words only', () => {
    for (const name of ['Table', 'Tablet', 'Tabs', 'Buttons', 'Links', 'Linked accounts', 'Fieldset', 'Switcher', 'Navigation', 'Inputs', 'Radios', 'Chipset', 'Card', 'Avatar', 'Menu', 'Item', 'Icon', '']) {
      expect(interactiveTerm(name), name).toBeNull();
    }
  });

  it('skips the holders of controls', () => {
    for (const name of ['Tab bar', 'Button group', 'Link list', 'Nav bar', 'Chip row', 'Input wrapper', 'Tab item list', 'Icon button group', 'Radio group']) {
      expect(interactiveTerm(name), name).toBeNull();
    }
    // A control named after its holder still counts.
    expect(interactiveTerm('Tab bar / Tab')).toBe('tab');
    expect(interactiveTerm('Button group / Button')).toBe('button');
  });

  it('splits names into words', () => {
    expect(nameWords('IconBtn2/Primary_large')).toEqual(['icon', 'btn', '2', 'primary', 'large']);
  });
});

describe('isPointerTrigger', () => {
  it('keeps taps, presses, drags and hovers', () => {
    for (const t of ['ON_CLICK', 'ON_PRESS', 'ON_DRAG', 'ON_HOVER', 'MOUSE_DOWN', 'MOUSE_UP', 'MOUSE_ENTER', 'MOUSE_LEAVE']) expect(isPointerTrigger(t), t).toBe(true);
  });

  it('drops timers, keys and media cues', () => {
    for (const t of ['AFTER_TIMEOUT', 'ON_KEY_DOWN', 'ON_MEDIA_HIT', 'ON_MEDIA_END', '', null, undefined]) expect(isPointerTrigger(t), String(t)).toBe(false);
  });
});

describe('sizes', () => {
  it('flags a target when either side is under the minimum', () => {
    expect(isTooSmall({ width: 44, height: 44 }, 44)).toBe(false);
    expect(isTooSmall({ width: 120, height: 40 }, 44)).toBe(true);
    expect(isTooSmall({ width: 40, height: 120 }, 44)).toBe(true);
    expect(isTooSmall({ width: 24, height: 24 }, 24)).toBe(false);
    expect(isTooSmall({ width: 47.9, height: 48 }, 48)).toBe(true);
  });

  it('forgives float dust', () => {
    expect(isTooSmall({ width: 43.9999, height: 44 }, 44)).toBe(false);
  });

  it('formats a size', () => {
    expect(formatSize(32, 20)).toBe('32 × 20');
    expect(formatSize(31.96, 20.04)).toBe('32 × 20');
    expect(formatSize(16.5, 16.25)).toBe('16.5 × 16.3');
  });
});

describe('gaps', () => {
  const a = box('a', 0, 0, 20, 20);

  it('measures side by side and stacked boxes', () => {
    expect(gapBetween(a, box('b', 24, 0, 20, 20))).toBe(4);
    expect(gapBetween(box('b', 24, 0, 20, 20), a)).toBe(4);
    expect(gapBetween(a, box('b', 0, 32, 20, 20))).toBe(12);
    expect(gapBetween(a, box('b', 5, 26, 20, 20))).toBe(6);
  });

  it('measures diagonal boxes corner to corner', () => {
    expect(gapBetween(a, box('b', 23, 24, 20, 20))).toBe(5);
  });

  it('gives 0 for touching edges and null for overlap', () => {
    expect(gapBetween(a, box('b', 20, 0, 20, 20))).toBe(0);
    expect(gapBetween(a, box('b', 10, 10, 20, 20))).toBeNull();
    expect(gapBetween(a, box('b', 4, 4, 8, 8))).toBeNull();
  });

  it('lists close pairs nearest first', () => {
    const boxes = [a, box('b', 24, 0, 20, 20), box('c', 46, 0, 20, 20), box('d', 200, 0, 20, 20), box('inside', 2, 2, 8, 8)];
    expect(closePairs(boxes, 8)).toEqual([
      { a: 'b', b: 'c', gap: 2 },
      { a: 'a', b: 'b', gap: 4 },
    ]);
  });

  it('treats exactly the minimum gap as enough', () => {
    expect(closePairs([a, box('b', 28, 0, 20, 20)], 8)).toEqual([]);
    expect(closePairs([a, box('b', 27, 0, 20, 20)], 8)).toEqual([{ a: 'a', b: 'b', gap: 7 }]);
  });

  it('finds pairs that are close vertically but far apart in the sort order', () => {
    const boxes = [box('top', 0, 0, 300, 20), box('mid', 10, 100, 20, 20), box('under', 40, 24, 20, 20)];
    expect(closePairs(boxes, 8)).toEqual([{ a: 'top', b: 'under', gap: 4 }]);
  });
});

describe('assess', () => {
  const targets = [box('ok', 0, 0, 120, 48), box('close', 0, 60, 20, 20), box('save', 26, 60, 40, 30), box('icon', 300, 60, 32, 32), box('wide', 0, 200, 200, 44)];

  it('splits by the minimum, smallest first', () => {
    const at44 = assess(targets, 44);
    expect(at44.small.map((t) => t.id)).toEqual(['close', 'save', 'icon']);
    expect(at44.fine.map((t) => t.id)).toEqual(['ok', 'wide']);
    const at24 = assess(targets, 24);
    expect(at24.small.map((t) => t.id)).toEqual(['close']);
    expect(assess(targets, 48).small.map((t) => t.id)).toEqual(['close', 'save', 'icon', 'wide']);
  });

  it('pairs only flagged targets', () => {
    const at44 = assess(targets, 44);
    expect(at44.pairs.map((p) => [p.a.id, p.b.id, p.gap])).toEqual([['close', 'save', 6]]);
    // At 24 px only "close" is flagged, so there is nothing to pair it with.
    expect(assess(targets, 24).pairs).toEqual([]);
  });
});
