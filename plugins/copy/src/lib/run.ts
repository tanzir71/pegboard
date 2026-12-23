// Small helpers for runs made of several model requests.

/**
 * Run `worker` over every item, at most `limit` at a time, and return the results in item order.
 * Rejects with the first error a worker throws; workers that should not stop the run catch their own errors.
 */
export async function runPool<T, R>(items: ReadonlyArray<T>, limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  };
  const lanes: Array<Promise<void>> = [];
  for (let i = 0; i < Math.max(1, Math.min(Math.floor(limit), items.length)); i++) lanes.push(lane());
  await Promise.all(lanes);
  return results;
}

/** The sentence to show for something that was thrown. */
export function errorText(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Something went wrong. Try again.';
}

/** True when trying the same request again could work. Errors say so with a `retryable` flag, as LlmError does. */
export function mayRetry(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { retryable?: unknown }).retryable === true;
}
