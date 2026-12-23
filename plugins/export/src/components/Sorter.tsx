// The pages as pictures, in the order the file will have. Drag one to move it, click it to leave it out.
import { Icon, cx } from '@ofp/kit';
import { useRef, useState } from 'preact/hooks';
import type { LayerInfo } from '../lib/types';
import type { FrameSet } from '../ui/frameset';
import { pageLabel } from '../ui/logic';
import { useThumbs } from '../ui/thumbs';

/** Tall frames get more columns than wide ones, so either kind fills the panel. */
export function sorterColumns(pages: ReadonlyArray<LayerInfo>): number {
  if (pages.length === 0) return 3;
  const shapes = pages.map((p) => p.width / p.height).sort((a, b) => a - b);
  const middle = shapes[Math.floor(shapes.length / 2)];
  if (middle > 1.15) return pages.length <= 4 ? 2 : 3;
  return middle > 0.6 ? 4 : 5;
}

const LONG: Record<number, number> = { 2: 240, 3: 200, 4: 160, 5: 180 };

export function Sorter(props: { frames: FrameSet; locked: boolean; /** "page" or "slide". */ noun: string }) {
  const { frames } = props;
  const { pages } = frames;
  const columns = sorterColumns(pages);
  const thumbs = useThumbs(pages, 0, LONG[columns]);
  const from = useRef(-1);
  /** The gap the dragged page would drop into, counted from 0. */
  const [gap, setGap] = useState(-1);
  const box = columns >= 4 ? 1.45 : 0.75;
  let place = 0;

  const drop = () => {
    const to = gap > from.current ? gap - 1 : gap;
    if (from.current !== -1 && gap !== -1 && to !== from.current) frames.move(from.current, to);
    from.current = -1;
    setGap(-1);
  };

  return (
    <div class="export-sorter" style={{ '--cols': String(columns), '--shape': String(1 / box) }} onDragOver={(e) => e.preventDefault()} onDrop={drop}>
      {pages.map((page, i) => {
        const out = frames.isOut(page.id);
        const src = thumbs[page.id];
        const number = out ? '' : String(++place);
        const ratio = page.width / page.height;
        return (
          <button
            key={page.id}
            type="button"
            role="checkbox"
            aria-checked={!out}
            aria-label={`${page.name}, ${props.noun} ${number || 'left out'}`}
            class={cx('export-tile', out && 'is-out', gap === i && 'is-before', gap === i + 1 && i === pages.length - 1 && 'is-after')}
            title={`${page.name}\n${pageLabel(page.width, page.height)}\n${out ? 'Left out. Click to put it back.' : 'Click to leave it out. Drag, or Alt and an arrow key, to move it.'}`}
            disabled={props.locked}
            draggable={!props.locked && pages.length > 1}
            onClick={() => frames.setOut(page.id, !out)}
            onKeyDown={(e) => {
              if (!e.altKey) return;
              const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -columns : e.key === 'ArrowDown' ? columns : 0;
              if (by === 0) return;
              e.preventDefault();
              frames.move(i, Math.max(0, Math.min(pages.length - 1, i + by)));
            }}
            onDragStart={(e) => {
              from.current = i;
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', page.name);
              }
            }}
            onDragOver={(e) => {
              if (from.current === -1) return;
              e.preventDefault();
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setGap(e.clientX > rect.left + rect.width / 2 ? i + 1 : i);
            }}
            onDragEnd={() => {
              from.current = -1;
              setGap(-1);
            }}
          >
            <span class="export-tile-box">
              <span class="export-tile-sheet" style={{ aspectRatio: String(ratio), [ratio > 1 / box ? 'width' : 'height']: '100%', backgroundImage: src ? `url("${src}")` : undefined }}>
                {!src && <Icon name="frame" size={14} />}
              </span>
            </span>
            <span class="export-tile-name">
              <span class="export-tile-number">{number || <Icon name="eye-off" size={12} />}</span>
              <span class="k-clip">{page.name}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
