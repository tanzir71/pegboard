// UI side of the bridge: call sandbox handlers and listen for its events.
import type { BaseApi, RpcEvent, RpcRequest, RpcResponse } from '@ofp/shared';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFn = (...args: any[]) => any;

export interface Client<Api> {
  call<K extends keyof Api & string>(
    method: K,
    ...args: Api[K] extends AnyFn ? Parameters<Api[K]> : never
  ): Promise<Api[K] extends AnyFn ? Awaited<ReturnType<Api[K]>> : never>;
  on<T = unknown>(event: string, listener: (data: T) => void): () => void;
}

let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
const listeners = new Map<string, Set<(data: unknown) => void>>();
let wired = false;

function wire(): void {
  if (wired) return;
  wired = true;
  window.addEventListener('message', (e: MessageEvent) => {
    const msg = e.data && (e.data.pluginMessage as RpcResponse | RpcEvent | undefined);
    if (!msg) return;
    if (msg.rpc === 'res') {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(msg.error || 'Something went wrong'));
    } else if (msg.rpc === 'evt') {
      const set = listeners.get(msg.event);
      if (set) set.forEach((fn) => fn(msg.data));
    }
  });
}

function call(method: string, ...args: unknown[]): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    const req: RpcRequest = { rpc: 'req', id, method, params: args[0] };
    parent.postMessage({ pluginMessage: req }, '*');
  });
}

function on(event: string, listener: (data: unknown) => void): () => void {
  let set = listeners.get(event);
  if (!set) {
    set = new Set();
    listeners.set(event, set);
  }
  const target = set;
  target.add(listener);
  return () => {
    target.delete(listener);
  };
}

/**
 * One typed client per suite: createClient<typeof handlers>().
 * The base handlers (boot, storage, notify, resize, close) are always available.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export function createClient<H = {}>(): Client<H & BaseApi> {
  wire();
  return { call, on } as unknown as Client<H & BaseApi>;
}
