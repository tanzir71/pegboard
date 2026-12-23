// The 3D preview: the picture as it will be placed, turned by dragging. It draws a quick version while it moves and settles
// into the finished one when it stops. SolidThumb is the same renderer at the size of a tile.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Camera } from '../lib/render/scene';
import { draw, isSlow, studio } from './gl/studio';
import type { SceneSpec } from './gl/renderer';

const wrap = (deg: number) => {
  const d = ((((deg + 180) % 360) + 360) % 360) - 180;
  return Math.round(d * 10) / 10;
};
const tip = (deg: number) => Math.round(Math.min(90, Math.max(-60, deg)) * 10) / 10;

export interface SolidStageProps {
  spec: SceneSpec;
  /** Width over height of the picture. */
  aspect: number;
  height: number;
  background: string | null;
  onCamera: (camera: Camera) => void;
  /** Back to the view's own angle. */
  onReset: () => void;
}

export function SolidStage(props: SolidStageProps) {
  const { spec, aspect, background } = props;
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState(336);
  const [error, setError] = useState('');
  const grip = useRef<{ x: number; y: number; camera: Camera } | null>(null);

  useEffect(() => {
    const measure = () => host.current && setRoom(host.current.clientWidth);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const width = Math.round(Math.min(room, props.height * aspect));
  const height = Math.round(width / aspect);

  useEffect(() => {
    const el = canvas.current;
    const r = studio();
    if (typeof r === 'string') {
      setError(r);
      return;
    }
    if (!el) return;
    let cancel: () => void = () => undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = (quality: number, scale: number, then?: () => void) => {
      const w = Math.max(8, Math.round(width * scale));
      const h = Math.max(8, Math.round(height * scale));
      cancel = draw({
        rank: 0,
        quiet: false,
        start: () => r.start(spec, w, h, quality),
        show: (job) => {
          if (el.width !== w || el.height !== h) {
            el.width = w;
            el.height = h;
          }
          const ctx = el.getContext('2d');
          if (ctx) job.paint(ctx, background);
          if (job.done && then) then();
        },
        fail: (err) => setError(err instanceof Error ? err.message : 'The 3D view stopped.'),
      });
    };
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    if (grip.current) go(16, isSlow() ? 0.5 : sharp, () => (timer = setTimeout(() => go(64, sharp), 160)));
    else go(64, sharp);
    return () => {
      cancel();
      clearTimeout(timer);
    };
  }, [spec, width, height, background]);

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    grip.current = { x: e.clientX, y: e.clientY, camera: spec.camera };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const g = grip.current;
    if (!g) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (e.shiftKey) props.onCamera({ ...g.camera, roll: wrap(g.camera.roll + dx * 0.4) });
    else props.onCamera({ ...g.camera, yaw: wrap(g.camera.yaw - dx * 0.5), pitch: tip(g.camera.pitch + dy * 0.4) });
  };
  const up = () => {
    grip.current = null;
  };
  const key = (e: KeyboardEvent) => {
    const c = spec.camera;
    const step = e.shiftKey ? 15 : 5;
    const next: Record<string, Partial<Camera>> = {
      ArrowLeft: { yaw: wrap(c.yaw + step) },
      ArrowRight: { yaw: wrap(c.yaw - step) },
      ArrowUp: { pitch: tip(c.pitch - step) },
      ArrowDown: { pitch: tip(c.pitch + step) },
    };
    if (!next[e.key]) return;
    e.preventDefault();
    props.onCamera({ ...c, ...next[e.key] });
  };

  return (
    <div
      ref={host}
      class={`assets-turn${background ? '' : ' is-clear'}`}
      style={{ height: `${props.height}px` }}
      role="application"
      tabIndex={0}
      aria-label="3D preview. Drag or use the arrow keys to turn the device."
      title="Drag to turn. Hold Shift to lean. Double-click to go back to the view."
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDblClick={props.onReset}
      onKeyDown={key}
    >
      {error ? <span class="k-muted assets-turn-error">{error}</span> : <canvas ref={canvas} width={2} height={2} style={{ width: `${width}px`, height: `${height}px` }} />}
    </div>
  );
}

/** A small render for a tile. `id` says what is in it: the same id is not drawn twice. */
export function SolidThumb(props: { id: string; make: () => SceneSpec; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const r = studio();
    if (!el || typeof r === 'string') return;
    return draw({
      rank: 1,
      quiet: true,
      start: () => r.start(props.make(), props.width * 2, props.height * 2, 24),
      show: (job) => {
        const ctx = el.getContext('2d');
        if (ctx) job.paint(ctx, null);
      },
      fail: () => undefined,
    });
  }, [props.id, props.width, props.height]);
  return <canvas ref={canvas} class="assets-render" width={props.width * 2} height={props.height * 2} style={{ width: `${props.width}px`, height: `${props.height}px` }} aria-hidden="true" />;
}
