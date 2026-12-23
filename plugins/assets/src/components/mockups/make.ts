// Makes finished mockups: a 3D view at full size, a screen on a photo, and any mockup already on the canvas once more from
// the recipe it carries.
import { client } from '../../client';
import type { Body, PhotoLook, Recipe, SolidLook } from '../../lib/mockupPlan';
import { pictureSize, readRecipe } from '../../lib/mockupPlan';
import { coverCrop, halves, isSurface, soften, surfaceArea, surfaceAspect, tonesAround, warpRows, type Point, type Raster } from '../../lib/warp';
import type { FrameInfo, PlacedInfo } from '../../tools/mockups.main';
import { drawFinal, sceneOf, studio, toPng } from '../gl/studio';
import { decode, framePicture } from '../pictures';

export const GONE = 'Its frame is no longer in the file.';

/** The finished 3D picture. Frames are exported again, large enough for every pixel of their screens. */
export async function makeSolid(body: Body, look: SolidLook, frames: ReadonlyArray<FrameInfo>, onProgress: (value: number) => void): Promise<HTMLCanvasElement> {
  const { width, height } = pictureSize(look.shape, look.size);
  const need = Math.min(4096, Math.max(width, height) * Math.max(1, look.zoom / 100));
  const pictures: HTMLCanvasElement[] = [];
  for (const f of frames) {
    const picture = await framePicture(f.id, need);
    if (picture) pictures.push(picture);
  }
  if (frames.length > 0 && pictures.length === 0) throw new Error('Figma could not export that frame. It may be empty or hidden.');
  onProgress(0.05);
  const frame = frames[0] || { width: 390, height: 844 };
  try {
    return await drawFinal(sceneOf(body, look, frame, pictures), width, height, look.backdrop ? look.backdropColor : null, (v) => onProgress(0.05 + v * 0.9));
  } finally {
    const r = studio();
    if (typeof r !== 'string') for (const p of pictures) r.forget(p);
  }
}

export function rasterOf(canvas: HTMLCanvasElement, width = canvas.width, height = canvas.height): Raster {
  let from = canvas;
  if (width !== canvas.width || height !== canvas.height) {
    from = document.createElement('canvas');
    from.width = width;
    from.height = height;
    const ctx = from.getContext('2d') as CanvasRenderingContext2D;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, width, height);
  }
  const image = (from.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, width, height);
  return { width, height, data: image.data };
}

/** A small copy of a photo, for reading its light. */
export function smallRaster(photo: HTMLCanvasElement): Raster {
  const k = Math.min(1, 480 / Math.max(photo.width, photo.height));
  return rasterOf(photo, Math.max(1, Math.round(photo.width * k)), Math.max(1, Math.round(photo.height * k)));
}

export interface Screen {
  /** The warped picture alone, on a clear ground. */
  canvas: HTMLCanvasElement;
  /** Where it lies on the photo, in pixels of the size asked for. */
  x: number;
  y: number;
}

export interface ScreenInput {
  /** The frame and its half-size copies. */
  levels: Raster[];
  /** Corners in shares of the photo. */
  corners: ReadonlyArray<Point>;
  look: PhotoLook;
  /** A small copy of the photo. */
  light: Raster;
  /** The size of the photo to draw for. */
  width: number;
  height: number;
}

/** The frame laid onto the surface. `stop` ends it early when a newer one is wanted. */
export async function makeScreen(input: ScreenInput, stop: () => boolean, onProgress?: (value: number) => void): Promise<Screen | null> {
  const { levels, look, light, width, height } = input;
  const quad = input.corners.map((p) => ({ x: p.x * width, y: p.y * height }));
  if (!isSurface(quad)) return null;
  const aspect = surfaceAspect(quad, width, height);
  const source = levels[0];
  const crop = look.fill === 'stretch' ? { x: 0, y: 0, width: 1, height: 1 } : coverCrop(source.width / source.height, aspect);
  const blur = (look.blur / 100) * 0.004 * Math.max(width, height);
  const area = surfaceArea(quad, width, height, Math.ceil(blur * 3) + 2);
  const image = new ImageData(area.width, area.height);
  const out: Raster = { width: area.width, height: area.height, data: image.data };
  const tones = tonesAround(light, input.corners.map((p) => ({ x: p.x * light.width, y: p.y * light.height })), look.match / 100);
  const options = { quad, crop, aspect, corner: look.corner / 100, tones };
  let rows = 8;
  for (let y = 0; y < area.height; ) {
    const t = performance.now();
    const to = Math.min(area.height, y + rows);
    warpRows(levels, out, area, options, y, to);
    y = to;
    rows = Math.max(4, Math.min(400, Math.round((rows * 24) / Math.max(1, performance.now() - t))));
    if (onProgress) onProgress(y / area.height);
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (stop()) return null;
  }
  soften(out, blur);
  const canvas = document.createElement('canvas');
  canvas.width = area.width;
  canvas.height = area.height;
  (canvas.getContext('2d') as CanvasRenderingContext2D).putImageData(image, 0, 0);
  return { canvas, x: area.x, y: area.y };
}

/** Draws the screen on whatever is on the canvas, with its opacity and blend mode. */
export function lay(ctx: CanvasRenderingContext2D, screen: Screen, look: PhotoLook): void {
  ctx.save();
  ctx.globalAlpha = look.opacity / 100;
  ctx.globalCompositeOperation = look.blend === 'multiply' ? 'multiply' : 'source-over';
  ctx.drawImage(screen.canvas, screen.x, screen.y);
  ctx.restore();
}

/** The screen on a clear canvas as large as the photo, for a layer that holds both. */
export function onClear(screen: Screen, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  (canvas.getContext('2d') as CanvasRenderingContext2D).drawImage(screen.canvas, screen.x, screen.y);
  return canvas;
}

export const boxOf = (screen: Screen, width: number, height: number) => ({ x: screen.x / width, y: screen.y / height, width: screen.canvas.width / width, height: screen.canvas.height / height });

/** What the sandbox needs to put a screen on its photo again. */
async function remakePhoto(placed: PlacedInfo, recipe: Recipe, onProgress: (value: number) => void): Promise<{ ok: boolean; reason: string }> {
  const got = await client.call('mockups.photo', { id: recipe.over || placed.id, under: !recipe.over });
  if (!got) return { ok: false, reason: 'Its photo is no longer in the file.' };
  const photo = await decode(got.bytes, { longest: 4096 });
  const picture = await framePicture(placed.sources[0].id, 4096);
  if (!picture || !recipe.corners || !recipe.photo) return { ok: false, reason: GONE };
  const screen = await makeScreen({ levels: halves(rasterOf(picture)), corners: recipe.corners, look: recipe.photo, light: smallRaster(photo), width: photo.width, height: photo.height }, () => false, onProgress);
  if (!screen) return { ok: false, reason: 'Its corners no longer make a surface.' };
  return swapPhoto(placed.id, recipe, screen, photo.width, photo.height);
}

export async function swapPhoto(id: string, recipe: Recipe, screen: Screen, width: number, height: number): Promise<{ ok: boolean; reason: string }> {
  const look = recipe.photo as PhotoLook;
  const over = recipe.over ? { id: recipe.over, ...boxOf(screen, width, height) } : undefined;
  const image = await toPng(over ? screen.canvas : onClear(screen, width, height));
  return client.call('mockups.swap', { id, image, width, height, recipe: JSON.stringify(recipe), multiply: look.blend === 'multiply', opacity: look.opacity / 100, over });
}

/** Makes one placed mockup again from its recipe. The caller commits when all are done. */
export async function remake(placed: PlacedInfo, onProgress: (value: number) => void): Promise<{ ok: boolean; reason: string }> {
  const recipe = readRecipe(placed.recipe);
  if (!recipe) return { ok: false, reason: 'It was made by a newer version of this tool.' };
  if (placed.sources.length === 0) return { ok: false, reason: GONE };
  if (recipe.mode === 'flat') return client.call('mockups.refresh', placed.id);
  if (recipe.mode === 'photo') return remakePhoto(placed, recipe, onProgress);
  if (!recipe.body || !recipe.solid) return { ok: false, reason: 'Its settings could not be read.' };
  const canvas = await makeSolid(recipe.body, recipe.solid, placed.sources, onProgress);
  return client.call('mockups.swap', { id: placed.id, image: await toPng(canvas), width: canvas.width, height: canvas.height, recipe: placed.recipe });
}
