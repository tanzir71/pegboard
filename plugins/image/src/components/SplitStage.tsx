// A stage split by a handle: the original shows left of it, the result right of it. Drag the handle to wipe between
// them, or press and hold anywhere else (or the button in the corner) to see the whole original.
// The kit's Stage has no such comparison.
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { Icon } from '@ofp/kit';

export function SplitStage(props: {
  height?: number;
  /** A checker ground, for results that can be see-through. */
  checker?: boolean;
  before: ComponentChildren;
  after: ComponentChildren;
  beforeTag?: string;
  afterTag?: string;
  /** Shows a button that brings back the original for as long as it is held. */
  hold?: boolean;
  /** A place in the picture that can be dragged, from 0 to 100 across and down. `ratio` is the picture's width by its height. */
  point?: { x: number; y: number; ratio: number; label: string; onMove: (x: number, y: number) => void } | null;
  /** Extra things on top: a note or a small action in a corner. */
  children?: ComponentChildren;
}) {
  const [split, setSplit] = useState(50);
  const [holding, setHolding] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const mode = useRef<'idle' | 'drag' | 'hold'>('idle');

  const place = (clientX: number) => {
    const el = box.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0) setSplit(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)));
  };
  const release = () => {
    mode.current = 'idle';
    setHolding(false);
  };
  const shown = holding ? 100 : split;
  const height = props.height ?? 200;
  const { point } = props;

  // The picture sits whole in the middle of the stage; a point is placed on the picture, not on the stage.
  const picture = () => {
    const width = box.current ? box.current.clientWidth : 336;
    const ratio = point ? point.ratio : 1;
    const w = Math.min(width, height * ratio);
    const h = w / ratio;
    return { left: (width - w) / 2, top: (height - h) / 2, w, h };
  };
  const dragPoint = (e: PointerEvent) => {
    const el = box.current;
    if (!el || !point) return;
    const rect = el.getBoundingClientRect();
    const at = picture();
    const percent = (v: number, size: number) => Math.round(Math.min(100, Math.max(0, (v / size) * 100)));
    point.onMove(percent(e.clientX - rect.left - at.left, at.w), percent(e.clientY - rect.top - at.top, at.h));
  };
  const place0 = point ? picture() : null;

  return (
    <div
      ref={box}
      class={`k-preview image-split${props.checker ? ' is-checker' : ''}`}
      style={{ height: `${height}px` }}
      onPointerDown={(e) => {
        const onHandle = (e.target as HTMLElement).closest('.image-split-handle') !== null;
        mode.current = onHandle ? 'drag' : 'hold';
        if (!onHandle) setHolding(true);
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => mode.current === 'drag' && place(e.clientX)}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div class="image-split-layer">{props.before}</div>
      <div class={`image-split-layer is-after${props.checker ? ' is-checker' : ''}`} style={{ clipPath: `inset(0 0 0 ${shown}%)` }}>
        {props.after}
      </div>
      {!holding && (
        <div
          class={point ? 'image-split-handle is-low' : 'image-split-handle'}
          style={{ left: `${split}%` }}
          role="slider"
          tabIndex={0}
          aria-label="Compare the original with the result"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(split)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setSplit(Math.max(0, split - 5));
            if (e.key === 'ArrowRight') setSplit(Math.min(100, split + 5));
          }}
        >
          <span class="image-split-knob">
            <Icon name="arrow-left-right" size={12} />
          </span>
        </div>
      )}
      {props.beforeTag && shown > 22 && <span class="k-preview-tag">{props.beforeTag}</span>}
      {props.afterTag && shown < 78 && <span class="k-preview-tag is-right">{props.afterTag}</span>}
      {!holding && point && place0 && (
        <span
          class="image-split-point"
          style={{ left: `${place0.left + (point.x / 100) * place0.w}px`, top: `${place0.top + (point.y / 100) * place0.h}px` }}
          title={point.label}
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return;
            e.stopPropagation();
            dragPoint(e);
          }}
        />
      )}
      {props.hold && (
        <StageAction>
          <button
            type="button"
            class={holding ? 'k-iconbtn is-active' : 'k-iconbtn'}
            title="Hold to see the original"
            aria-label="Hold to see the original"
            onPointerDown={(e) => {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              setHolding(true);
            }}
            onPointerUp={() => setHolding(false)}
            onPointerCancel={() => setHolding(false)}
            onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && setHolding(true)}
            onKeyUp={() => setHolding(false)}
            onBlur={() => setHolding(false)}
          >
            <Icon name="git-compare" size={16} />
          </button>
        </StageAction>
      )}
      {props.children}
    </div>
  );
}

/** Wraps a control that sits on a stage, so pressing it does not start a comparison. */
export function StageAction(props: { children?: ComponentChildren }) {
  return (
    <span class="image-stage-action" onPointerDown={(e) => e.stopPropagation()}>
      {props.children}
    </span>
  );
}
