// Small jobs run one after another with a pause between them, so drawing fifty thumbnails never blocks the panel.
import { breathe } from './canvas';

const jobs: Array<() => void | Promise<void>> = [];
let running = false;

export async function enqueue(job: () => void | Promise<void>): Promise<void> {
  jobs.push(job);
  if (running) return;
  running = true;
  for (let next = jobs.shift(); next; next = jobs.shift()) {
    try {
      await next();
    } catch (_e) {
      // One thumbnail that cannot be drawn leaves its tile empty; the rest still appear.
    }
    await breathe();
  }
  running = false;
}
