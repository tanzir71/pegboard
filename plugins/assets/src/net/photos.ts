// Fetches placeholder photos from picsum.photos as bytes. The request carries a seed and a size, nothing else.
import { picsumUrl, type PhotoOptions } from '../lib/placeholders';
import { NetError, fetchBytes } from './http';

const HOST = 'picsum.photos';

export async function loadPhoto(options: PhotoOptions, signal?: AbortSignal): Promise<Uint8Array> {
  const { bytes, type } = await fetchBytes(picsumUrl(options), HOST, signal);
  if (bytes.length === 0 || (type !== '' && type.indexOf('image/') !== 0)) throw new NetError(`${HOST} sent something that is not a photo.`, 'format');
  return bytes;
}
