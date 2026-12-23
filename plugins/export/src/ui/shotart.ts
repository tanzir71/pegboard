// Draws portfolio shots on a canvas. The panel's previews and the finished files go through the same code, so a file
// always looks like its preview.
import { backdropColors } from '../lib/backdrops';
import { chromeOf, drawnAs, type FrameStyle, type Placed, type Shot } from '../lib/shots';
import { context, newCanvas, pixelsOf, solidColor } from './canvas';

export type Backdrop =
  /** One of the colours taken from the screens. */
  | { kind: 'auto'; index: number }
  | { kind: 'color'; hex: string }
  /** The first screen, enlarged and blurred. */
  | { kind: 'blur' }
  /** A photo or any other layer of the file. */
  | { kind: 'layer'; id: string; name: string };

export interface Look {
  frame: FrameStyle;
  shadow: boolean;
}

export type Pictures = Map<string, HTMLCanvasElement>;

/** What is behind the screens, ready to draw at any size. */
export type Behind = string | { picture: HTMLCanvasElement };

const CHROME = {
  light: { rim: '#FFFFFF', bar: '#F4F4F5', field: '#E5E5E7' },
  dark: { rim: '#1B1C1E', bar: '#26272A', field: '#3A3B3F' },
};

/** The colours of a set of screens, from small copies of them. */
export function colorsOf(pictures: Pictures): string[] {
  const small: Uint8ClampedArray[] = [];
  pictures.forEach((picture) => {
    const width = 40;
    // A long page counts for its first part, the way it is shown.
    const height = Math.max(1, Math.min(90, Math.round((picture.height / picture.width) * width)));
    const canvas = newCanvas(width, height);
    context(canvas).drawImage(picture, 0, 0, width, (picture.height / picture.width) * width);
    small.push(pixelsOf(canvas).data);
  });
  return backdropColors(small);
}

/** A picture enlarged until only soft patches of colour are left. Doubling step by step hides the pixel grid. */
export function blurred(picture: HTMLCanvasElement, shape: number): HTMLCanvasElement {
  let width = 12;
  let canvas = newCanvas(width, Math.max(2, Math.round(width * shape)));
  const top = Math.min(picture.height, picture.width * shape);
  // Two steps down, so every pixel of the picture counts and not only one in a hundred.
  const middle = newCanvas(96, 96 * shape);
  context(middle).drawImage(picture, 0, 0, picture.width, top, 0, 0, middle.width, middle.height);
  context(canvas).drawImage(middle, 0, 0, canvas.width, canvas.height);
  while (width < 768) {
    width *= 2;
    const next = newCanvas(width, width * shape);
    // Half a pixel of the smaller picture is cut off all around: smoothing leaves a hard edge there.
    const cut = 0.5;
    context(next).drawImage(canvas, cut, cut, canvas.width - 2 * cut, canvas.height - 2 * cut, 0, 0, next.width, next.height);
    canvas = next;
  }
  return canvas;
}

/** Turns a backdrop setting into something to draw. `picture` is the one to blur, `layer` the picture of a layer backdrop. */
export function behindFor(backdrop: Backdrop, colors: ReadonlyArray<string>, picture: HTMLCanvasElement | undefined, shape: number, layer: HTMLCanvasElement | null): Behind {
  if (backdrop.kind === 'color') return solidColor(backdrop.hex);
  if (backdrop.kind === 'layer' && layer) return { picture: layer };
  if (backdrop.kind === 'blur' && picture) return { picture: blurred(picture, Math.max(0.3, Math.min(1.6, shape))) };
  return colors[backdrop.kind === 'auto' ? Math.max(0, Math.min(colors.length - 1, backdrop.index)) : 1];
}

export const behindShot = (backdrop: Backdrop, colors: ReadonlyArray<string>, shot: Shot, pictures: Pictures, layer: HTMLCanvasElement | null): Behind =>
  behindFor(backdrop, colors, pictures.get(shot.screens[0].id), shot.height / shot.width, layer);

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/** Two soft shadows, fractions of the picture's working width: one close, one wide and faint. */
const SHADOWS = [
  { y: 0.004, blur: 0.01, color: 'rgba(0, 0, 0, 0.12)' },
  { y: 0.018, blur: 0.048, color: 'rgba(0, 0, 0, 0.2)' },
];

function drawScreen(ctx: CanvasRenderingContext2D, shot: Shot, item: Placed, picture: HTMLCanvasElement | undefined, look: Look, k: number): void {
  const screen = shot.screens[item.screen];
  const kind = drawnAs(shot.layout, screen);
  const { rim, bar, radius } = chromeOf(kind, look.frame);
  const { width: w, height: h } = item;
  const r = radius * w;
  const paint = look.frame === 'dark' ? CHROME.dark : CHROME.light;
  const unit = Math.min(shot.width, (shot.height * 4) / 3);

  ctx.save();
  ctx.translate(item.cx, item.cy);
  ctx.rotate((item.turn * Math.PI) / 180);
  ctx.translate(-w / 2, -h / 2);

  roundRect(ctx, 0, 0, w, h, r);
  ctx.fillStyle = paint.rim;
  if (look.shadow) {
    for (const shadow of SHADOWS) {
      // Shadow sizes ignore the transform, so they are scaled here. That also makes them fall straight down from a turned screen.
      ctx.shadowColor = shadow.color;
      ctx.shadowBlur = shadow.blur * unit * k;
      ctx.shadowOffsetY = shadow.y * unit * k;
      ctx.fill();
    }
    ctx.shadowColor = 'transparent';
  } else {
    ctx.fill();
  }

  ctx.save();
  const inset = rim * w;
  const top = inset + bar * w;
  // A bar and its page share the window's corners. A rim leaves the screen corners of its own.
  roundRect(ctx, inset, inset, w - 2 * inset, h - 2 * inset, Math.max(0, r - inset));
  ctx.clip();
  if (bar > 0) {
    ctx.fillStyle = paint.bar;
    ctx.fillRect(0, 0, w, top);
    ctx.fillStyle = paint.field;
    roundRect(ctx, w * 0.32, top * 0.26, w * 0.36, top * 0.48, top * 0.24);
    ctx.fill();
    roundRect(ctx, inset, top, w - 2 * inset, h - top - inset, 0);
    ctx.clip();
  }
  if (picture) {
    ctx.imageSmoothingQuality = 'high';
    const width = w - 2 * inset;
    ctx.drawImage(picture, inset, top, width, (width * picture.height) / picture.width);
  } else {
    ctx.fillStyle = '#D9D9DC';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();

  // A hairline keeps a white screen apart from a white backdrop.
  roundRect(ctx, 0, 0, w, h, r);
  ctx.lineWidth = unit * 0.0007;
  ctx.strokeStyle = look.frame === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.1)';
  ctx.stroke();
  ctx.restore();
}

export function drawBehind(ctx: CanvasRenderingContext2D, behind: Behind, width: number, height: number): void {
  if (typeof behind === 'string') {
    ctx.fillStyle = behind;
    ctx.fillRect(0, 0, width, height);
    return;
  }
  const { picture } = behind;
  const scale = Math.max(width / picture.width, height / picture.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture, (width - picture.width * scale) / 2, (height - picture.height * scale) / 2, picture.width * scale, picture.height * scale);
}

/** Draws a shot, or the part of it from `top` down, at `k` pixels for each of its own. */
export function drawShot(ctx: CanvasRenderingContext2D, shot: Shot, pictures: Pictures, look: Look, behind: Behind, k: number, top = 0): void {
  ctx.setTransform(k, 0, 0, k, 0, -top * k);
  drawBehind(ctx, behind, shot.width, shot.height);
  for (const item of shot.items) drawScreen(ctx, shot, item, pictures.get(shot.screens[item.screen].id), look, k);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
