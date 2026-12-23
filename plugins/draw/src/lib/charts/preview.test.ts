import { describe, expect, it } from 'vitest';
import { layoutChart } from './layout';
import { previewScene } from './preview';
import type { Scene } from './scene';
import { optionsOf, setOptions, startState, type ChartState } from './state';
import { CHART_TYPES } from './types';

const ROOM = { w: 312, h: 184 };
const full = (s: ChartState): Scene => layoutChart({ type: s.type, table: s.table, roles: s.roles, options: optionsOf(s) });
const cuts = (s: Scene): number => s.groups.reduce((n, g) => n + g.marks.filter((m) => m.kind === 'text' && /\u2026$/.test(m.text)).length, 0);

describe('the preview', () => {
  it('never cuts a label that the canvas shows whole', () => {
    for (const t of CHART_TYPES) {
      const s = startState(t.id);
      expect(cuts(previewScene(s, full(s), ROOM)), t.id).toBeLessThanOrEqual(cuts(full(s)));
    }
  });
  it('lays a large chart out smaller, in the same proportions', () => {
    const s = startState('column');
    const p = previewScene(s, full(s), ROOM);
    expect(p.width).toBeLessThan(480);
    expect(p.width / p.height).toBeCloseTo(1.5, 1);
  });
  it('shows a chart that already fits as it is', () => {
    const s = setOptions(startState('column'), { width: 240, height: 160 });
    const f = full(s);
    expect(previewScene(s, f, ROOM)).toBe(f);
  });
});
