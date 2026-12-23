// The chart as the panel shows it. A large chart shrunk into the panel has labels of 5 or 6px, so it is laid out a
// little smaller in the same proportions, but only as far as that still says everything the real chart says.
import { layoutChart } from './layout';
import type { Scene } from './scene';
import type { ChartState } from './state';
import { optionsOf } from './state';

/** How far text may shrink in the panel, from the easiest to read to the last resort before the real layout. */
const SCALES = [0.72, 0.66, 0.61];

/** What a reader would miss: labels cut short, and names of marks. Axis labels may thin out, so only their cuts count. */
function words(scene: Scene): { cut: number; names: string[] } {
  let cut = 0;
  const names: string[] = [];
  for (const g of scene.groups)
    for (const m of g.marks) {
      if (m.kind !== 'text') continue;
      if (m.text.charAt(m.text.length - 1) === '\u2026') cut++;
      else if (g.name !== 'Axis labels' && /[^\d\s.,%$€£+\u2212<-]/.test(m.text)) names.push(m.text);
    }
  return { cut, names };
}

/** Lay a chart out for a box of `room`. `full` is the same chart at its real size, which the canvas gets. */
export function previewScene(state: ChartState, full: Scene, room: { w: number; h: number }): Scene {
  const o = optionsOf(state);
  const fit = Math.min(1, room.w / o.width, room.h / o.height);
  const want = words(full);
  for (const scale of SCALES) {
    // Larger text can shrink further and still be read.
    const by = fit / Math.min(scale, (scale * 11) / Math.max(1, o.textSize));
    if (by >= 1) return full;
    const size = { width: Math.max(80, Math.round(o.width * by)), height: Math.max(60, Math.round(o.height * by)) };
    const small = layoutChart({ type: state.type, table: state.table, roles: state.roles, options: { ...o, ...size } });
    const got = words(small);
    if (got.cut <= want.cut && want.names.every((n) => got.names.indexOf(n) !== -1)) return small;
  }
  return full;
}
