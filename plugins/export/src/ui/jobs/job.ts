// What every export job takes and gives back. A job is a tool's export without its panel, so a saved export can run
// it with the settings it kept.
import type { FileEntry } from '@ofp/kit';
import type { LayerInfo } from '../../lib/types';

/** Progress and stopping. useTask() has this shape. */
export interface Steps {
  /** Sets the count. A Stop pressed earlier in the same task still holds. */
  start(total: number, label?: string): void;
  step(done: number, label: string): void;
  stopped(): boolean;
}

export interface JobInput<O> {
  layers: ReadonlyArray<LayerInfo>;
  options: O;
  /** Name of the Figma file. */
  fileName: string;
  /** Which run of a saved export this is. 1 for a plain export. */
  run: number;
  steps: Steps;
}

export interface JobResult {
  /** Empty when the job was stopped or nothing could be exported. */
  files: FileEntry[];
  /** Frames asked for and frames that made it. */
  expected: number;
  made: number;
  /** "Name: what went wrong", one a frame. */
  failed: string[];
  /** Things worth knowing about the result, in words. */
  notes: string[];
}

/** Gives every file a path of its own: "Report.pdf", "Report-2.pdf". Case is ignored, as Windows and macOS do. */
export function pathGiver(): (path: string) => string {
  const used = new Set<string>();
  /** The number to try first, so thousands of files with one name do not each count from 2. */
  const next = new Map<string, number>();
  return (path) => {
    const key = path.toLowerCase();
    const dot = path.lastIndexOf('.');
    let free = path;
    for (let n = next.get(key) || 2; used.has(free.toLowerCase()); n++) {
      free = `${path.slice(0, dot)}-${n}${path.slice(dot)}`;
      next.set(key, n + 1);
    }
    used.add(free.toLowerCase());
    return free;
  };
}

export const sizeOf = (files: ReadonlyArray<FileEntry>): number => files.reduce((sum, f) => sum + (typeof f.data === 'string' ? f.data.length : f.data.length), 0);
