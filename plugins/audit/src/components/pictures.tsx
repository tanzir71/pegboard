// Pictures of a frame drawn on canvases: one image, two images compared by a divider or side by side, and the image sums around them.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { bytesToCanvas } from '@ofp/kit';
import { isColourSim, simulatePixels, type SimId } from '../lib/vision';
import { simulateLow, type LowOptions } from '../lib/lowvision';

/** Bytes arrive as a Uint8Array from Figma. The browser preview answers from JSON, where they are a plain list. */
export function asBytes(value: Uint8Array | ArrayLike<number>): Uint8Array {
  return ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(Array.from(value));
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export async function decodeImage(bytes: Uint8Array | ArrayLike<number>): Promise<ImageData> {
  const canvas = await bytesToCanvas(asBytes(bytes));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** The image made smaller until it fits the box. An image that already fits comes back as it is. */
export function shrink(image: ImageData, maxWidth: number, maxHeight: number): ImageData {
  const k = Math.min(1, maxWidth / image.width, maxHeight / image.height);
  if (k === 1) return image;
  const from = document.createElement('canvas');
  from.width = image.width;
  from.height = image.height;
  const to = document.createElement('canvas');
  to.width = Math.max(1, Math.round(image.width * k));
  to.height = Math.max(1, Math.round(image.height * k));
  const a = from.getContext('2d');
  const b = to.getContext('2d');
  if (!a || !b) return image;
  a.putImageData(image, 0, 0);
  b.imageSmoothingQuality = 'high';
  b.drawImage(from, 0, 0, to.width, to.height);
  return b.getImageData(0, 0, to.width, to.height);
}

function* steps(image: ImageData, out: ImageData, id: SimId, options: LowOptions): Generator<number> {
  if (!isColourSim(id)) {
    yield* simulateLow(image.data, out.data, image.width, image.height, id as Exclude<SimId, Parameters<typeof simulatePixels>[2]>, options);
    return;
  }
  const total = image.width * image.height;
  // About a quarter of a 2048 px square at a time, so the bar moves and the panel stays responsive.
  const slice = 1 << 20;
  for (let from = 0; from < total; from += slice) {
    const to = Math.min(total, from + slice);
    simulatePixels(image.data, out.data, id, from, to, options.strength);
    yield to / total;
  }
}

/** Simulate a small image in one go, for previews. */
export function simulateNow(image: ImageData, id: SimId, options: LowOptions): ImageData {
  const out = new ImageData(image.width, image.height);
  const run = steps(image, out, id, options);
  while (!run.next().done);
  return out;
}

/** Simulate a full-size image and let the panel draw between the steps. */
export async function simulateSlowly(image: ImageData, id: SimId, options: LowOptions, onProgress: (part: number) => void): Promise<ImageData> {
  const out = new ImageData(image.width, image.height);
  for (const part of steps(image, out, id, options)) {
    onProgress(part);
    await nextFrame();
  }
  return out;
}

/** An image on a canvas that fills whatever box its class gives it. */
export function Picture(props: { image: ImageData; class?: string; style?: Record<string, string>; onPick?: (x: number, y: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.width = props.image.width;
    el.height = props.image.height;
    el.getContext('2d')?.putImageData(props.image, 0, 0);
  }, [props.image]);
  const pick = props.onPick;
  return (
    <canvas
      ref={ref}
      class={props.class}
      style={props.style}
      onClick={
        pick &&
        ((e: MouseEvent) => {
          const box = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect();
          pick((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
        })
      }
    />
  );
}

/** The width a panel gives its content. */
const ROOM = 336;

/**
 * The original against a simulated copy. A wide frame is one picture with a divider to drag;
 * a tall one is two pictures side by side, because half a phone screen shows nothing.
 */
export function Compare(props: { before: ImageData; after: ImageData; label: string; onPick?: (x: number, y: number) => void }) {
  const [at, setAt] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const ratio = props.before.width / props.before.height;
  const tall = ratio < 0.95;
  if (tall) {
    const height = Math.round(Math.min(252, (ROOM / 2 - 12) / ratio));
    const size = { width: `${Math.round(height * ratio)}px`, height: `${height}px` };
    return (
      <div class="audit-pair" style={{ height: `${height + 36}px` }}>
        <figure>
          <Picture image={props.before} style={size} />
          <figcaption>Original</figcaption>
        </figure>
        <figure>
          <Picture image={props.after} style={size} class={props.onPick && 'is-pickable'} onPick={props.onPick} />
          <figcaption>{props.label}</figcaption>
        </figure>
      </div>
    );
  }
  const width = Math.min(ROOM, 252 * ratio);
  const drag = (e: PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (r && e.buttons === 1) setAt(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
  };
  return (
    <div>
      <div class="audit-wipe" ref={box} style={{ width: `${Math.round(width)}px`, height: `${Math.round(width / ratio)}px` }}>
        <Picture image={props.before} />
        <Picture image={props.after} style={{ clipPath: `inset(0 0 0 ${at}%)` }} class={props.onPick && 'is-pickable'} onPick={props.onPick} />
        <div
          class="audit-wipe-bar"
          style={{ left: `${at}%` }}
          role="slider"
          tabIndex={0}
          aria-label="Divider between original and simulated"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(at)}
          onPointerDown={(e) => (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)}
          onPointerMove={drag}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setAt(Math.max(0, at - 5));
            if (e.key === 'ArrowRight') setAt(Math.min(100, at + 5));
          }}
        />
      </div>
      <div class="audit-wipe-names">
        <span>Original</span>
        <span>{props.label}</span>
      </div>
    </div>
  );
}
