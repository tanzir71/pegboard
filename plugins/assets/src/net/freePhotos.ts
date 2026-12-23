// Asks Openverse and Pexels for photos. Openverse gets the search words and nothing else. The Pexels key goes to
// api.pexels.com alone: the pictures themselves are fetched without it.
import { DAY_LIMIT, pictureUrl, readAnswer, searchUrl, type FreePhoto, type PhotoAnswer, type PhotoQuery } from '../lib/freePhotos';
import { NetError, fetchBytes } from './http';

/** The day's searches are used up, or the key was turned down. The panel answers each in its own way. */
export class SearchRefused extends Error {
  readonly why: 'limit' | 'key';
  constructor(message: string, why: 'limit' | 'key') {
    super(message);
    this.name = 'SearchRefused';
    this.why = why;
  }
}

export async function searchPhotos(q: PhotoQuery, page: number, key: string, signal?: AbortSignal): Promise<PhotoAnswer> {
  const pexels = q.source === 'pexels';
  const host = pexels ? 'api.pexels.com' : 'api.openverse.org';
  let res: Response;
  let body: unknown;
  try {
    res = await fetch(searchUrl(q, page), { signal, credentials: 'omit', referrerPolicy: 'no-referrer', headers: pexels ? { Authorization: key } : undefined });
    body = await res.json().catch(() => null);
  } catch (_err) {
    if (signal && signal.aborted) throw new NetError('Stopped.', 'aborted');
    throw new NetError(`Could not reach ${host}. Check your connection and try again.`, 'offline');
  }
  if (res.status === 429) {
    throw new SearchRefused(
      pexels
        ? 'Pexels says this key has made too many searches. Wait an hour, or until next month if the monthly number is used up.'
        : `Openverse allows ${DAY_LIMIT} searches a day from one connection, and they are used up. Earlier searches still open. Try again tomorrow, or use Pexels with your own free key.`,
      'limit',
    );
  }
  if (pexels && (res.status === 401 || res.status === 403)) throw new SearchRefused('Pexels did not accept this key. Check that all of it was copied.', 'key');
  if (!res.ok) throw new NetError(`${host} answered with an error (${res.status}). Try again in a moment.`, 'http');
  const answer = readAnswer(q.source, body);
  if (!answer) throw new NetError(`${host} sent an answer this plugin cannot read.`, 'format');
  return answer;
}

export async function loadPicture(photo: FreePhoto, width: number, signal?: AbortSignal): Promise<Uint8Array> {
  const host = photo.source === 'pexels' ? 'images.pexels.com' : 'api.openverse.org';
  const { bytes, type } = await fetchBytes(pictureUrl(photo, width), host, signal);
  if (bytes.length === 0 || (type !== '' && type.indexOf('image/') !== 0)) throw new NetError(`${host} sent something that is not a picture.`, 'format');
  return bytes;
}
