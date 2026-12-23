// One layer among its neighbours, to scale: how far it is to the next layer or to the parent's edge on every side.
import { Stage } from '@ofp/kit';
import { num } from '@ofp/shared';
import { pageBox, type Box } from '../lib/inspect';
import type { SnapNode } from '../lib/snapshot';
import { unionBox, type AroundLine, type Neighbour } from './measure';

const WIDTH = 336;
export const AROUND_HEIGHT = 176;
const MARGIN = 14;
const MAX_SCALE = 4;

/** Where the drawing starts so its middle is in view, moved over when that would show space outside the parent while part of the parent is cut off. */
function centred(room: number, start: number, size: number, parentStart: number, parentSize: number, scale: number): number {
  const at = (room - size * scale) / 2;
  const before = at + (parentStart - start) * scale - MARGIN;
  const after = room - MARGIN * 2 - before - parentSize * scale;
  if (after > 0 && before < 0) return at + Math.min(after, -before);
  if (before > 0 && after < 0) return at - Math.min(before, -after);
  return at;
}

export function AroundStage(props: { node: SnapNode; parent: SnapNode | null; siblings: ReadonlyArray<Neighbour>; lines: ReadonlyArray<AroundLine> }) {
  const box = pageBox(props.node);
  // Only what the lines reach is shown: on a long page the layer would be a dot otherwise.
  let all: Box = box;
  for (const l of props.lines) all = unionBox(all, { x: l.x, y: l.y, width: l.axis === 'x' ? l.length : 0, height: l.axis === 'y' ? l.length : 0 });
  const scale = Math.min((WIDTH - MARGIN * 2) / Math.max(1, all.width), (AROUND_HEIGHT - MARGIN * 2) / Math.max(1, all.height), MAX_SCALE);
  const around = props.parent ? pageBox(props.parent) : all;
  const left = centred(WIDTH, all.x, all.width, around.x, around.width, scale);
  const top = centred(AROUND_HEIGHT, all.y, all.height, around.y, around.height, scale);
  const x = (v: number) => left + (v - all.x) * scale;
  const y = (v: number) => top + (v - all.y) * scale;
  // Cut at the edge of the drawing, so the name of a large neighbour stands in the part that shows.
  const place = (b: Box) => {
    const x1 = Math.max(-2, x(b.x));
    const y1 = Math.max(-2, y(b.y));
    return { left: `${x1}px`, top: `${y1}px`, width: `${Math.max(2, Math.min(WIDTH + 2, x(b.x + b.width)) - x1)}px`, height: `${Math.max(2, Math.min(AROUND_HEIGHT + 2, y(b.y + b.height)) - y1)}px` };
  };
  const shows = (b: Box) => x(b.x) < WIDTH && x(b.x + b.width) > 0 && y(b.y) < AROUND_HEIGHT && y(b.y + b.height) > 0;
  return (
    <Stage height={AROUND_HEIGHT}>
      <div class="handoff-measure">
        {props.parent && <span class="handoff-box is-parent" style={place(pageBox(props.parent))} />}
        {props.siblings.filter(shows).map((s) => (
          <span key={s.id} class="handoff-box is-quiet" title={s.name} style={place(s)}>
            <span>{s.name}</span>
          </span>
        ))}
        <span class="handoff-box is-active" title={props.node.name} style={place(box)}>
          <span>{props.node.name}</span>
        </span>
        {props.lines
          .filter((l) => l.length > 0)
          .map((l) => (
            <span key={l.side} class={`handoff-gap is-${l.axis}`} style={{ left: `${x(l.x)}px`, top: `${y(l.y)}px`, [l.axis === 'x' ? 'width' : 'height']: `${Math.max(1, l.length * scale)}px` }}>
              <b>{num(l.length, 2)}</b>
            </span>
          ))}
      </div>
    </Stage>
  );
}
