import { describe, expect, it } from 'vitest';
import { withoutOverlap } from './labels';

describe('withoutOverlap', () => {
  it('keeps the first of two labels that touch and every one that stands clear', () => {
    const a = { text: '24', x: 50, y: 20 };
    const near = { text: '16', x: 60, y: 26 };
    const beside = { text: '8', x: 80, y: 20 };
    const below = { text: '16', x: 50, y: 34 };
    expect(withoutOverlap([a, near, beside, below])).toEqual([a, beside, below]);
  });
  it('gives longer labels more room', () => {
    expect(withoutOverlap([{ text: '1200.5', x: 0, y: 0 }, { text: '8', x: 24, y: 0 }])).toHaveLength(1);
    expect(withoutOverlap([{ text: '8', x: 0, y: 0 }, { text: '8', x: 24, y: 0 }])).toHaveLength(2);
  });
});
