// A small canvas drawn from pixels, for previews inside tiles and chips.
import { useEffect, useRef } from 'preact/hooks';
import { paint } from './canvas';

/**
 * `draw` returns RGBA pixels and their size. They are shown at `width` by `height` CSS pixels; leave those out to
 * let the class decide the size.
 * `tile` repeats the pixels at their real size (two device pixels each) instead of stretching them.
 * `watch` says when to draw again.
 */
export function Mini(props: { width?: number; height?: number; class?: string; tile?: boolean; watch: string; draw: () => { data: Uint8ClampedArray; width: number; height: number } }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const image = props.draw();
    if (!props.tile) {
      paint(canvas, image.data, image.width, image.height);
      return;
    }
    const source = document.createElement('canvas');
    paint(source, image.data, image.width, image.height);
    const w = props.width ?? image.width;
    const h = props.height ?? image.height;
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext('2d');
    const pattern = ctx ? ctx.createPattern(source, 'repeat') : null;
    if (!ctx || !pattern) return;
    ctx.imageSmoothingEnabled = false;
    ctx.scale(2, 2);
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
  }, [props.watch]);
  const style = props.width !== undefined && props.height !== undefined ? { width: `${props.width}px`, height: `${props.height}px` } : undefined;
  return <canvas ref={ref} class={props.class ?? 'image-mini'} style={style} />;
}
