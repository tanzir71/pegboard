import { describe, expect, it } from 'vitest';
import { EMPTY_PASS, rowsPass, runPass } from './pass';

describe('rowsPass', () => {
  it('visits each row once, in order', () => {
    const seen: number[] = [];
    const pass = rowsPass(5, (y) => seen.push(y));
    expect(pass.units).toBe(5);
    runPass(pass);
    expect(seen).toEqual([0, 1, 2, 3, 4]);
  });
  it('does only the rows it is asked for', () => {
    const seen: number[] = [];
    const pass = rowsPass(6, (y) => seen.push(y));
    pass.step(0, 2);
    expect(seen).toEqual([0, 1]);
    pass.step(2, 6);
    expect(seen).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe('EMPTY_PASS', () => {
  it('has nothing to do', () => {
    expect(EMPTY_PASS.units).toBe(0);
    expect(() => runPass(EMPTY_PASS)).not.toThrow();
  });
});
