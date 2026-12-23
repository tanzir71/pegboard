// A photo with the frame lying on a surface in it. The four corners are dragged onto the surface, with a magnifier to hit
// them exactly; dragging inside the shape moves all four.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PhotoLook } from '../../lib/mockupPlan';
import { isSurface, type Point, type Raster } from '../../lib/warp';
import { lay, makeScreen } from './make';

const NAMES = ['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner'];
const LOUPE = 104;
const LOUPE_ZOOM = 3;

export interface PhotoStageProps {
  photo: HTMLCanvasElement;
  levels: Raster[] | null;
  light: Raster;
  corners: Point[];
  look: PhotoLook;
  height: number;
  onCorners: (corners: Point[]) => void;
}

export function PhotoStage(props: PhotoStageProps) {
  const { photo, levels, light, corners, look } = props;
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState(336);
  const [held, setHeld] = useState<number | null>(null);
  const grip = useRef<{ index: number; x: number; y: number; corners: Point[] } | null>(null);

  useEffect(() => {
    const measure = () => host.current && setRoom(host.current.clientWidth);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const aspect = photo.width / photo.height;
  const width = Math.round(Math.min(room, props.height * aspect));
  const height = Math.round(width / aspect);
  const sharp = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(width * sharp));
  const h = Math.max(1, Math.round(height * sharp));

  // The photo at the size of the stage, so it is not scaled down again for every step of a drag.
  const small = useRef<{ of: HTMLCanvasElement; canvas: HTMLCanvasElement } | null>(null);
  const backdrop = () => {
    const known = small.current;
    if (known && known.of === photo && known.canvas.width === w && known.canvas.height === h) return known.canvas;
    const made = document.createElement('canvas');
    made.width = w;
    made.height = h;
    const ctx = made.getContext('2d') as CanvasRenderingContext2D;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(photo, 0, 0, w, h);
    small.current = { of: photo, canvas: made };
    return made;
  };

  useEffect(() => {
    const el = canvas.current;
    const ctx = el && el.getContext('2d');
    if (!el || !ctx) return;
    let stale = false;
    if (el.width !== w || el.height !== h) {
      el.width = w;
      el.height = h;
      ctx.drawImage(backdrop(), 0, 0);
    }
    if (!levels) {
      ctx.drawImage(backdrop(), 0, 0);
      return;
    }
    void makeScreen({ levels, corners, look, light, width: w, height: h }, () => stale).then((screen) => {
      if (stale) return;
      ctx.drawImage(backdrop(), 0, 0);
      if (screen) lay(ctx, screen, look);
    });
    return () => {
      stale = true;
    };
  }, [photo, levels, light, corners, look, w, h]);

  // The magnifier shows the photo alone, without the frame, so the edge under the corner stays visible.
  useEffect(() => {
    const el = loupe.current;
    const ctx = el && el.getContext('2d');
    if (!el || !ctx || held === null || held > 3) return;
    const p = corners[held];
    const size = LOUPE * 2;
    const span = (LOUPE / LOUPE_ZOOM / width) * photo.width;
    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(photo, p.x * photo.width - span / 2, p.y * photo.height - span / 2, span, span, 0, 0, size, size);
  }, [held, corners, photo, width]);

  const move = (next: Point[]) => {
    const inside = next.map((p) => ({ x: Math.min(1.2, Math.max(-0.2, p.x)), y: Math.min(1.2, Math.max(-0.2, p.y)) }));
    if (isSurface(inside.map((p) => ({ x: p.x * photo.width, y: p.y * photo.height })))) props.onCorners(inside);
  };
  const down = (index: number) => (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    grip.current = { index, x: e.clientX, y: e.clientY, corners };
    setHeld(index);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const drag = (e: PointerEvent) => {
    const g = grip.current;
    if (!g) return;
    const dx = (e.clientX - g.x) / width;
    const dy = (e.clientY - g.y) / height;
    move(g.corners.map((p, i) => (g.index === 4 || i === g.index ? { x: p.x + dx, y: p.y + dy } : p)));
  };
  const up = () => {
    grip.current = null;
    setHeld(null);
  };
  const nudge = (index: number) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1;
    const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = by[e.key];
    if (!d) return;
    e.preventDefault();
    move(corners.map((p, i) => (i === index ? { x: p.x + d[0] / photo.width, y: p.y + d[1] / photo.height } : p)));
  };

  const at = corners.map((p) => ({ x: p.x * width, y: p.y * height }));
  // The magnifier sits in the corner of the stage furthest from the hand.
  const away = held !== null && held < 4 ? { left: at[held].x > width / 2 ? 8 : width - LOUPE - 8, top: at[held].y > height / 2 ? 8 : height - LOUPE - 8 } : null;
  return (
    <div ref={host} class="assets-turn is-still" style={{ height: `${props.height}px` }}>
      <div class="assets-quad" style={{ width: `${width}px`, height: `${height}px` }}>
        <canvas ref={canvas} width={2} height={2} style={{ width: `${width}px`, height: `${height}px` }} />
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          <polygon points={at.map((p) => `${p.x},${p.y}`).join(' ')} onPointerDown={down(4)} onPointerMove={drag} onPointerUp={up} onPointerCancel={up} />
        </svg>
        {at.map((p, i) => (
          <button key={i} type="button" class={`assets-corner${held === i ? ' is-held' : ''}`} style={{ left: `${p.x}px`, top: `${p.y}px` }} aria-label={`${NAMES[i]}. Use the arrow keys to move it by a pixel.`} title={NAMES[i]} onPointerDown={down(i)} onPointerMove={drag} onPointerUp={up} onPointerCancel={up} onKeyDown={nudge(i)} />
        ))}
        {away && <div class="assets-loupe" style={{ left: `${away.left}px`, top: `${away.top}px` }}><canvas ref={loupe} width={LOUPE * 2} height={LOUPE * 2} /></div>}
      </div>
    </div>
  );
}
