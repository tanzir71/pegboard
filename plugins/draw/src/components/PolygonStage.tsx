// The live preview of a polygon background, on a canvas so that thousands of shapes still follow a slider. The same
// drawing code makes the picture when the background goes into Figma as one image.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { canvasToBytes } from '@ofp/kit';
import { OVERLAP, grown, type Art, type PolygonOptions } from '../lib/polygons';

function paintArt(ctx: CanvasRenderingContext2D, art: Art, options: PolygonOptions, scale: number, thinnest: number): void {
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  for (const shape of art.shapes) {
    const xy = grown(shape.xy, OVERLAP / scale);
    ctx.beginPath();
    for (let i = 0; i < xy.length; i += 2) ctx.lineTo(xy[i], xy[i + 1]);
    ctx.closePath();
    ctx.fillStyle = shape.fill;
    ctx.fill();
  }
  if (art.lines.length === 0) return;
  ctx.beginPath();
  for (let i = 0; i < art.lines.length; i += 4) {
    ctx.moveTo(art.lines[i], art.lines[i + 1]);
    ctx.lineTo(art.lines[i + 2], art.lines[i + 3]);
  }
  ctx.strokeStyle = options.lineColor;
  ctx.lineWidth = Math.max(options.lineWidth, thinnest / scale);
  ctx.lineCap = 'round';
  ctx.stroke();
}

/** The drawing as PNG bytes, `scale` pixels per unit. */
export function polygonPng(art: Art, options: PolygonOptions, scale: number): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(art.width * scale));
  canvas.height = Math.max(1, Math.round(art.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('This browser could not draw the image.'));
  paintArt(ctx, art, options, scale, 0);
  return canvasToBytes(canvas, 'image/png');
}

export function PolygonStage(props: { art: Art; options: PolygonOptions; width: number; height: number; /** Set when the drawing has a centre to drag. */ onCentre?: (cx: number, cy: number) => void }) {
  const { art, options } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const fit = Math.min(props.width / art.width, props.height / art.height);
  const [w, h] = [Math.max(1, Math.round(art.width * fit)), Math.max(1, Math.round(art.height * fit))];
  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas && canvas.getContext('2d');
    if (!canvas || !ctx) return;
    const dense = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    canvas.width = Math.round(w * dense);
    canvas.height = Math.round(h * dense);
    // A 1 px line on a large frame is thinner than a pixel here, so it is drawn just wide enough to see.
    paintArt(ctx, art, options, canvas.width / art.width, 0.5 * dense);
  }, [art, options, w, h]);
  const move = (e: PointerEvent) => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const part = (at: number, size: number): number => Math.round(Math.min(1, Math.max(0, at / size)) * 100);
    props.onCentre?.(part(e.clientX - box.left, box.width), part(e.clientY - box.top, box.height));
  };
  return (
    <div
      class={props.onCentre ? 'poly-art is-draggable' : 'poly-art'}
      style={{ width: `${w}px`, height: `${h}px` }}
      onPointerDown={(e) => {
        if (!props.onCentre) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => props.onCentre && e.buttons === 1 && move(e)}
    >
      <canvas ref={ref} role="img" aria-label="Preview" />
      {props.onCentre && <i style={{ left: `${options.cx}%`, top: `${options.cy}%` }} />}
    </div>
  );
}
