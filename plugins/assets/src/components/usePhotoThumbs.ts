// Small versions of the photos on offer, from the same service and seeds as the fills. Kept for the life of the panel.
import { useEffect, useState } from 'preact/hooks';
import { picsumUrl, type PhotoOptions } from '../lib/placeholders';
import { isAborted } from '../net/http';
import { loadPhoto } from '../net/photos';
import { errorText } from './hooks';

/** Requests in flight at once. */
const LANES = 4;
/** Cells are about 107 px wide, so this is sharp at 2x. */
const THUMB = { width: 216, height: 162 };

const urls = new Map<string, string>();

export interface PhotoThumb {
  /** An object URL, or undefined while the photo loads or when it failed. */
  src?: string;
  failed: boolean;
}

export interface PhotoThumbs {
  photos: PhotoThumb[];
  loading: boolean;
  failed: number;
  /** What went wrong first, as a sentence. */
  reason: string;
  retry: () => void;
}

export function usePhotoThumbs(seeds: ReadonlyArray<string>, look: { grayscale: boolean; blur: number }, ready: boolean): PhotoThumbs {
  const options: PhotoOptions[] = seeds.map((seed) => ({ seed, ...THUMB, grayscale: look.grayscale, blur: look.blur }));
  const keys = options.map(picsumUrl);
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [, redraw] = useState(0);

  useEffect(() => {
    if (!ready) return;
    setFailures({});
    const todo = options.filter((_o, i) => !urls.has(keys[i]));
    if (todo.length === 0) {
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    let cursor = 0;
    const lane = async () => {
      while (cursor < todo.length && !ctrl.signal.aborted) {
        const option = todo[cursor++];
        const key = picsumUrl(option);
        try {
          const bytes = await loadPhoto(option, ctrl.signal);
          urls.set(key, URL.createObjectURL(new Blob([bytes as BlobPart])));
          if (!ctrl.signal.aborted) redraw((n) => n + 1);
        } catch (err) {
          if (isAborted(err) || ctrl.signal.aborted) return;
          setFailures((prev) => ({ ...prev, [key]: errorText(err) }));
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(LANES, todo.length) }, lane)).then(() => {
      if (!ctrl.signal.aborted) setLoading(false);
    });
    // Another seed or look cancels what is still on its way.
    return () => ctrl.abort();
  }, [keys.join('|'), ready, attempt]);

  const failed = keys.filter((key) => failures[key] !== undefined);
  return {
    photos: keys.map((key) => ({ src: urls.get(key), failed: failures[key] !== undefined })),
    loading,
    failed: failed.length,
    reason: failed.length > 0 ? failures[failed[0]] : '',
    retry: () => setAttempt((n) => n + 1),
  };
}
