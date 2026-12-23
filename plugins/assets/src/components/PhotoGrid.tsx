// Search results as rows of whole photos: every row is filled to the edge and no photo is cut. A picked photo shows its
// number, which is the order the layers get them in.
import { useState } from 'preact/hooks';
import { Icon } from '@ofp/kit';
import { thumbUrl, type FreePhoto } from '../lib/freePhotos';

/** Height a row aims for, in px. Rows grow a little to reach the edge. */
const ROW = 92;

export interface PhotoGridProps {
  photos: ReadonlyArray<FreePhoto>;
  /** Ids in the order they were picked. */
  picked: ReadonlyArray<string>;
  /** Thumbnails are asked for again when this changes. */
  attempt: number;
  onPick: (photo: FreePhoto) => void;
  onFail: (id: string) => void;
}

export function PhotoGrid(props: PhotoGridProps) {
  return (
    <div class="assets-rows">
      {props.photos.map((p) => {
        const at = props.picked.indexOf(p.id);
        const shape = Math.min(3, Math.max(0.5, p.width / p.height));
        return (
          <button
            key={p.id}
            type="button"
            class={at !== -1 ? 'is-selected' : ''}
            aria-pressed={at !== -1}
            title={`${p.title}${p.creator ? ` by ${p.creator}` : ''}, ${p.site}, ${p.license}`}
            style={{ flex: `${shape} 1 ${Math.round(shape * ROW)}px`, aspectRatio: String(shape) }}
            onClick={() => props.onPick(p)}
          >
            <Thumb key={props.attempt} photo={p} onFail={props.onFail} />
            {at !== -1 && <span class="assets-pick k-data">{at + 1}</span>}
          </button>
        );
      })}
      <i />
    </div>
  );
}

function Thumb(props: { photo: FreePhoto; onFail: (id: string) => void }) {
  const [state, setState] = useState<'wait' | 'ok' | 'failed'>('wait');
  return (
    <>
      {state !== 'ok' && <Icon name={state === 'failed' ? 'offline' : 'image'} size={18} class="assets-wait" />}
      {state !== 'failed' && (
        <img
          class="assets-photo"
          src={thumbUrl(props.photo)}
          alt=""
          referrerpolicy="no-referrer"
          onLoad={() => setState('ok')}
          onError={() => {
            setState('failed');
            props.onFail(props.photo.id);
          }}
        />
      )}
    </>
  );
}
