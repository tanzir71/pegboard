import { describe, expect, it } from 'vitest';
import { withValues } from './drawing';
import { blankLayout, blankNode, blankText } from './snapshot';

const button = (hug: boolean) =>
  blankNode({
    id: 'b', width: 100, height: 32, sizing: { horizontal: hug ? 'hug' : 'fixed', vertical: 'fixed' }, layout: { ...blankLayout(), mode: 'row', gap: 8 },
    children: [
      blankNode({ id: 'i', x: 10, width: 16, height: 16, refs: { visible: 'Icon' } }),
      blankNode({ id: 't', kind: 'text', x: 34, width: 40, height: 20, sizing: { horizontal: 'hug', vertical: 'hug' }, refs: { text: 'Label' }, text: blankText({ characters: 'Save' }) }),
      blankNode({ id: 'c', x: 82, width: 8, height: 8 }),
    ],
  });

describe('withValues', () => {
  it('hides what a switch turns off and closes the gap in a row that hugs', () => {
    const out = withValues(button(true), { Icon: false });
    expect(out.children.map((c) => [c.id, c.x])).toEqual([['t', 10], ['c', 58]]);
    expect(out.width).toBe(76);
  });
  it('grows with a longer text', () => {
    const out = withValues(button(true), { Label: 'SaveSave' });
    expect(out.children[1].text?.characters).toBe('SaveSave');
    expect(out.children[1].width).toBeCloseTo(80);
    expect(out.children[2].x).toBeCloseTo(122);
    expect(out.width).toBeCloseTo(140);
  });
  it('leaves a fixed frame its size, and leaves other values alone', () => {
    expect(withValues(button(false), { Icon: false }).width).toBe(100);
    expect(withValues(button(true), { Other: 'x', Icon: true })).toEqual(button(true));
  });
});
