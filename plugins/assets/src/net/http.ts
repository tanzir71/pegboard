// Fetch for the UI iframe, with errors written for people. Only the hosts in manifest.json can be reached.

export type NetFailure = 'offline' | 'missing' | 'http' | 'aborted' | 'format';

export class NetError extends Error {
  readonly kind: NetFailure;
  constructor(message: string, kind: NetFailure) {
    super(message);
    this.name = 'NetError';
    this.kind = kind;
  }
}

export function isAborted(err: unknown): boolean {
  return err instanceof NetError && err.kind === 'aborted';
}

export function isMissing(err: unknown): boolean {
  return err instanceof NetError && err.kind === 'missing';
}

/** GET a URL. `host` is the name shown in messages, for example "api.iconify.design". */
export async function request(url: string, host: string, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    // No cookies and no referrer: the request carries the URL and nothing about the file.
    res = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch (_err) {
    if (signal && signal.aborted) throw new NetError('Stopped.', 'aborted');
    throw new NetError(`Could not reach ${host}. Check your connection and try again.`, 'offline');
  }
  if (res.status === 404) throw new NetError(`${host} does not have that item.`, 'missing');
  if (!res.ok) throw new NetError(`${host} answered with an error (${res.status}). Try again in a moment.`, 'http');
  return res;
}

async function body<T>(read: () => Promise<T>, host: string, signal?: AbortSignal): Promise<T> {
  try {
    return await read();
  } catch (_err) {
    if (signal && signal.aborted) throw new NetError('Stopped.', 'aborted');
    throw new NetError(`The answer from ${host} was cut off. Try again.`, 'offline');
  }
}

export async function fetchText(url: string, host: string, signal?: AbortSignal): Promise<string> {
  const res = await request(url, host, signal);
  return body(() => res.text(), host, signal);
}

export async function fetchJson(url: string, host: string, signal?: AbortSignal): Promise<unknown> {
  const text = await fetchText(url, host, signal);
  try {
    return JSON.parse(text) as unknown;
  } catch (_err) {
    throw new NetError(`${host} sent an answer this plugin cannot read.`, 'format');
  }
}

export async function fetchBytes(url: string, host: string, signal?: AbortSignal): Promise<{ bytes: Uint8Array; type: string }> {
  const res = await request(url, host, signal);
  const buffer = await body(() => res.arrayBuffer(), host, signal);
  return { bytes: new Uint8Array(buffer), type: res.headers.get('content-type') || '' };
}
