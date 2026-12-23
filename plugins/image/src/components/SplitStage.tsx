// A stage split by a handle: the original shows left of it, the result right of it. Drag the handle to wipe between
// them, or press and hold anywhere else to see the whole original. The kit's Stage has no such comparison.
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

  return (
    <div
      ref={box}
      class={`k-preview image-split${props.checker ? ' is-checker' : ''}`}
      style={{ height: `${props.height ?? 200}px` }}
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
          class="image-split-handle"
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
