// The canvas half of Compare: bring two pictures to one width, and run the pixel diff in slices so the window
// keeps painting while a large picture is compared.
import { diffRows, mismatchPercent, planCompare, type ComparePlan } from '../lib/diff';
import { MAX_SIDE } from '../lib/scale';
import { context, encode, newCanvas, nextFrame, pixelsOf, redraw } from './canvas';

/** The tallest picture compared. Browsers refuse canvases far beyond this. */
export const MAX_COMPARE_HEIGHT = 8192;

export interface Pair {
  plan: ComparePlan;
  /** The taller of the two heights: the height of the diff. */
  height: number;
  a: ImageData;
  b: ImageData;
  /** Both pictures at the compared size, for showing. */
  aPng: Uint8Array;
  bPng: Uint8Array;
}

export async function makePair(design: HTMLCanvasElement, build: HTMLCanvasElement): Promise<Pair> {
  const plan = planCompare(design, build, MAX_SIDE, MAX_COMPARE_HEIGHT);
  const a = redraw(design, plan.width, plan.heightA);
  const b = redraw(build, plan.width, plan.heightB);
  return { plan, height: Math.max(plan.heightA, plan.heightB), a: pixelsOf(a), b: pixelsOf(b), aPng: await encode(a, 'png'), bPng: await encode(b, 'png') };
}

export interface DiffPicture {
  png: Uint8Array;
  width: number;
  height: number;
  mismatched: number;
  total: number;
  percent: number;
}

/** Compare a pair. Returns null when `alive` turns false part-way, which means a newer run has taken over. */
export async function diffPair(pair: Pair, tolerance: number, alive: () => boolean): Promise<DiffPicture | null> {
  const { plan, height } = pair;
  const out = new Uint8ClampedArray(plan.width * height * 4);
  const slice = Math.max(16, Math.floor(1500000 / plan.width));
  let mismatched = 0;
  for (let row = 0; row < height; row += slice) {
    mismatched += diffRows(pair.a.data, plan.heightA, pair.b.data, plan.heightB, plan.width, out, row, Math.min(height, row + slice), { tolerance });
    if (row + slice < height) {
      await nextFrame();
      if (!alive()) return null;
    }
  }
  const canvas = newCanvas(plan.width, height);
  context(canvas).putImageData(new ImageData(out, plan.width, height), 0, 0);
  const png = await encode(canvas, 'png');
  if (!alive()) return null;
  const total = plan.width * height;
  return { png, width: plan.width, height, mismatched, total, percent: mismatchPercent(mismatched, total) };
}
