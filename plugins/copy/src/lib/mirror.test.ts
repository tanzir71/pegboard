import { describe, expect, it } from 'vitest';
import { edges, facing, flipMatrix, keepsOrder, linesOf, mirrorOrder, mirrorShift, rtlValue, wordsOf, type Matrix } from './mirror';

describe('which icons turn around', () => {
  it('reads names however they are written', () => {
    expect(wordsOf('iconArrowLeft')).toEqual(['icon', 'arrow', 'left']);
    expect(wordsOf('Icons/24/arrow-left')).toEqual(['icons', 'arrow', 'left']);
    expect(wordsOf('Name=chevron_right, Size=24')).toEqual(['name', 'chevron', 'right', 'size']);
  });
  it('turns arrows, chevrons, back and forward, undo and reply', () => {
    for (const name of ['arrow-left', 'ChevronRight', 'icon / back', 'next', 'caret-right', 'undo', 'reply', 'send', 'log-out', 'arrow-up-right', 'align-left', 'Arrow']) expect([name, facing([name])]).toEqual([name, 'flip']);
  });
  it('leaves what has no side', () => {
    for (const name of ['chevron-down', 'arrow-up', 'arrow-left-right', 'search', 'check', 'Background', 'heart']) expect([name, facing([name])]).toEqual([name, null]);
  });
  it('never turns logos, media controls, clocks or numbers, even when they point', () => {
    for (const name of ['Logo arrow', 'play', 'skip-back', 'fast-forward', 'clock', 'rotate-clockwise', 'history', 'number-right']) expect([name, facing([name])]).toEqual([name, 'never']);
  });
  it('looks at the name of the component as well', () => {
    expect(facing(['Icon', 'arrow-left', 'Icons'])).toBe('flip');
    expect(facing(['Icon right', 'play'])).toBe('never');
    expect(facing(['Icon', 'star'])).toBeNull();
  });
  it('keeps logos, playback controls, clocks and number pads in their order', () => {
    for (const name of ['Logo', 'Player controls', 'Playback', 'Countdown', 'Keypad', 'OTP']) expect([name, keepsOrder([name])]).toEqual([name, true]);
    for (const name of ['Video card', 'Product', 'Player profile']) expect([name, keepsOrder([name])]).toEqual([name, false]);
  });
});

describe('component properties made for direction', () => {
  it('finds the right-to-left value', () => {
    expect(rtlValue('Direction', ['LTR', 'RTL'])).toBe('RTL');
    expect(rtlValue('Reading direction', ['Left to right', 'Right to left'])).toBe('Right to left');
    expect(rtlValue('RTL', ['False', 'True'])).toBe('True');
    expect(rtlValue('Direction', ['Up', 'Down'])).toBeNull();
    expect(rtlValue('Align', ['RTL'])).toBeNull();
  });
});

describe('arithmetic', () => {
  const plain: Matrix = [
    [1, 0, 20],
    [0, 1, 5],
  ];
  it('flips in place, and back again', () => {
    const flipped = flipMatrix(plain, 24);
    expect(flipped).toEqual([
      [-1, 0, 44],
      [0, 1, 5],
    ]);
    expect(edges(flipped, 24, 24)).toEqual(edges(plain, 24, 24));
    expect(flipMatrix(flipped, 24)).toEqual(plain);
  });
  it('finds the edges of a rotated layer', () => {
    // A quarter turn: 40 wide and 10 high becomes 10 wide.
    const turned: Matrix = [
      [0, -1, 100],
      [1, 0, 0],
    ];
    expect(edges(turned, 40, 10)).toEqual({ left: 90, right: 100 });
  });
  it('moves a layer to the same distance from the other side', () => {
    expect(mirrorShift({ left: 0, right: 320 }, { left: 16, right: 116 })).toBe(188);
    expect(mirrorShift({ left: 0, right: 320 }, { left: 110, right: 210 })).toBe(0);
    // Inside a group the area is the group itself.
    expect(mirrorShift({ left: 40, right: 140 }, { left: 40, right: 60 })).toBe(80);
  });
});

describe('order', () => {
  const flow = (line = 0) => ({ flow: true, line });
  it('reverses the flow and leaves floating children where they are in the stack', () => {
    expect(mirrorOrder([flow(), flow(), flow()])).toEqual([2, 1, 0]);
    expect(mirrorOrder([flow(), { flow: false, line: 0 }, flow(), flow()])).toEqual([3, 1, 2, 0]);
    expect(mirrorOrder([])).toEqual([]);
  });
  it('reverses each line of a wrapping row by itself', () => {
    expect(linesOf([0, 50, 100, 0, 50])).toEqual([0, 0, 0, 1, 1]);
    expect(linesOf([0, null, 50, 0])).toEqual([0, 0, 0, 1]);
    expect(mirrorOrder([flow(0), flow(0), flow(0), flow(1), flow(1)])).toEqual([2, 1, 0, 4, 3]);
  });
});
