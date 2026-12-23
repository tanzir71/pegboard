// A small sun on the edge of the stage. It stands where the light comes from; dragging it, or the stage, moves the light.
import { useRef } from 'preact/hooks';
import { Icon } from '@ofp/kit';

/** Room between the sun and the edge of the stage, in px. */
const EDGE = 18;

export function LightHandle(props: { width: number; height: number; angle: number; onInput: (angle: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const turn = (props.angle * Math.PI) / 180;
  const across = Math.sin(turn);
  const down = -Math.cos(turn);
  // Where the direction of the light meets the inner edge of the stage.
  const halfWidth = props.width / 2 - EDGE;
  const halfHeight = props.height / 2 - EDGE;
  const reach = Math.min(Math.abs(across) < 1e-6 ? Infinity : halfWidth / Math.abs(across), Math.abs(down) < 1e-6 ? Infinity : halfHeight / Math.abs(down));

  const aim = (e: PointerEvent) => {
    const box = ref.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    if (Math.hypot(dx, dy) < 6) return;
    const angle = (Math.atan2(dx, -dy) * 180) / Math.PI + 360;
    // The eight main directions pull a little, unless Shift is held.
    const main = Math.round(angle / 45) * 45;
    props.onInput(Math.round(!e.shiftKey && Math.abs(angle - main) < 4 ? main : angle) % 360);
  };

  return (
    <div
      ref={ref}
      class="image-light"
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        aim(e);
      }}
      onPointerMove={(e) => dragging.current && aim(e)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
    >
      <button
        type="button"
        class="image-light-sun"
        role="slider"
        aria-label="Light angle"
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={props.angle}
        title={`Light from ${props.angle}°. Drag to move it`}
        style={{ left: `calc(50% + ${Math.round(across * reach)}px)`, top: `calc(50% + ${Math.round(down * reach)}px)` }}
        onKeyDown={(e) => {
          const step = ({ ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 } as Record<string, number | undefined>)[e.key];
          if (!step) return;
          e.preventDefault();
          props.onInput((props.angle + step + 360) % 360);
        }}
      >
        <Icon name="sun" size={14} />
      </button>
    </div>
  );
}
