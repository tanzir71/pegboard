// One renderer for the whole panel, and a queue in front of it: it can only work on one picture at a time. The preview goes
// before the small views, and whatever is asked for last wins.
import type { DeviceKind } from '../../lib/devices';
import { shellHex, shellIsMetal, solidShape } from '../../lib/devices';
import type { Body, SolidLook } from '../../lib/mockupPlan';
import { buildModel, type Model } from '../../lib/render/models';
import { canvasToBytes } from '@ofp/kit';
import { Renderer, type Job, type Picture, type SceneSpec } from './renderer';

let renderer: Renderer | null = null;
let failure = '';

/** The renderer, or a sentence that says why there is none. */
export function studio(): Renderer | string {
  if (renderer && !renderer.broken) return renderer;
  if (failure) return failure;
  try {
    renderer = new Renderer();
    return renderer;
  } catch (err) {
    failure = err instanceof Error ? err.message : 'The 3D view could not start.';
    return failure;
  }
}

const models = new Map<string, Model>();

function model(kind: DeviceKind, aspect: number, thickness: number): Model {
  const key = `${kind}/${aspect.toFixed(3)}/${thickness}`;
  let made = models.get(key);
  if (!made) {
    if (models.size > 60) models.delete(models.keys().next().value as string);
    made = buildModel(kind, aspect, thickness / 100);
    models.set(key, made);
  }
  return made;
}

export function sceneOf(body: Body, look: SolidLook, frame: { width: number; height: number }, pictures: ReadonlyArray<Picture>): SceneSpec {
  const { aspect, turned } = solidShape(body.device, frame.width, frame.height, body.fit);
  return {
    model: model(body.device, aspect, look.thickness),
    turned,
    view: look.view,
    camera: look.camera,
    color: shellHex(body.shell, body.custom),
    metal: shellIsMetal(body.shell, body.device),
    pictures,
    light: look.light,
    softness: look.softness,
    shadow: look.shadow,
    reflection: look.reflection,
    glare: look.glare,
    zoom: look.zoom,
  };
}

interface Task {
  /** Lower goes first. */
  rank: number;
  start: () => Job;
  /** Called with what there is so far, at least once when it is done. */
  show: (job: Job) => void;
  /** Only call show at the end. */
  quiet: boolean;
  fail: (err: unknown) => void;
}

const queue: Task[] = [];
let running = false;
/** Milliseconds one pass took lately, so each turn stays short on a slow card and wastes nothing on a fast one. */
let passCost = 4;

export const isSlow = () => passCost > 12;

const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function pump(): Promise<void> {
  if (running) return;
  running = true;
  while (queue.length > 0) {
    let best = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].rank < queue[best].rank) best = i;
    const task = queue[best];
    const gone = () => queue.indexOf(task) === -1 || queue.some((t) => t.rank < task.rank);
    try {
      const job = task.start();
      let shown = 0;
      let drawn = 0;
      while (!job.done && !gone()) {
        const count = Math.max(2, Math.min(24, Math.floor(24 / passCost / 2) * 2));
        const t = performance.now();
        job.step(count);
        passCost = passCost * 0.6 + ((performance.now() - t) / count) * 0.4;
        drawn += count;
        // The first few passes are too rough to look at.
        if (!task.quiet && drawn >= 8 && drawn >= shown * 2 && !job.done && !gone()) {
          task.show(job);
          shown = drawn;
        }
        await wait();
      }
      if (job.done && queue.indexOf(task) !== -1) {
        queue.splice(queue.indexOf(task), 1);
        task.show(job);
      }
    } catch (err) {
      const at = queue.indexOf(task);
      if (at !== -1) queue.splice(at, 1);
      task.fail(err);
    }
    await wait();
  }
  running = false;
}

/** Asks for a picture. Returns a function that takes the request back. */
export function draw(task: Task): () => void {
  queue.push(task);
  void pump();
  return () => {
    const at = queue.indexOf(task);
    if (at !== -1) queue.splice(at, 1);
  };
}

/** The finished picture on a canvas, at full quality. */
export function drawFinal(spec: SceneSpec, width: number, height: number, background: string | null, onProgress: (value: number) => void): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const r = studio();
    if (typeof r === 'string') {
      reject(new Error(r));
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('The panel ran out of memory for a picture this large. Choose a smaller size.'));
      return;
    }
    draw({
      rank: -1,
      quiet: true,
      start: () => {
        const job = r.start(spec, width, height, Math.max(width, height) > 2600 ? 72 : 112);
        return {
          get done() {
            return job.done;
          },
          get progress() {
            return job.progress;
          },
          step: (count) => {
            job.step(count);
            onProgress(job.progress);
          },
          paint: job.paint,
        };
      },
      show: (job) => {
        job.paint(ctx, background);
        resolve(canvas);
      },
      fail: reject,
    });
  });
}

export async function toPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return canvasToBytes(canvas, 'image/png');
}
