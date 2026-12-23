import { describe, expect, it } from 'vitest';
import { errorText, mayRetry, runPool } from './run';

describe('runPool', () => {
  it('returns results in item order whatever order the work finishes in', async () => {
    const waits = [30, 5, 15, 1];
    const out = await runPool(waits, 2, (ms, index) => new Promise<string>((resolve) => setTimeout(() => resolve(`${index}:${ms}`), ms)));
    expect(out).toEqual(['0:30', '1:5', '2:15', '3:1']);
  });
  it('never runs more than the limit at once', async () => {
    let running = 0;
    let peak = 0;
    await runPool([1, 2, 3, 4, 5, 6, 7], 3, async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running--;
    });
    expect(peak).toBe(3);
  });
  it('runs one at a time with a limit of one, in order', async () => {
    const seen: number[] = [];
    await runPool([1, 2, 3], 1, async (n) => {
      seen.push(n);
    });
    expect(seen).toEqual([1, 2, 3]);
  });
  it('handles an empty list and a limit below one', async () => {
    expect(await runPool([], 3, async () => 1)).toEqual([]);
    expect(await runPool([4, 5], 0, async (n) => n * 2)).toEqual([8, 10]);
  });
  it('rejects when a worker throws', async () => {
    await expect(
      runPool([1, 2], 2, async (n) => {
        if (n === 2) throw new Error('boom');
        return n;
      }),
    ).rejects.toThrow('boom');
  });
});

describe('error helpers', () => {
  it('reads the message of an error and has a fallback for anything else', () => {
    expect(errorText(new Error('Rate limit reached.'))).toBe('Rate limit reached.');
    expect(errorText('nope')).toBe('Something went wrong. Try again.');
    expect(errorText(new Error(''))).toBe('Something went wrong. Try again.');
  });
  it('treats only errors flagged retryable as worth another try', () => {
    expect(mayRetry(Object.assign(new Error('x'), { retryable: true }))).toBe(true);
    expect(mayRetry(Object.assign(new Error('x'), { retryable: false }))).toBe(false);
    expect(mayRetry(new Error('x'))).toBe(false);
    expect(mayRetry(null)).toBe(false);
  });
});
