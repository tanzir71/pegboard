// The two selected layers as boxes, to scale, with the distances between them. Click a box to read that layer.
import { Stage } from '@ofp/kit';
import { num } from '@ofp/shared';
import { pageBox } from '../lib/inspect';
import type { SnapNode } from '../lib/snapshot';
import { measureLines, unionBox } from './measure';

const WIDTH = 336;
const HEIGHT = 168;
const MARGIN = 20;
/** Small layers are drawn larger, up to this. */
const MAX_SCALE = 4;

export function DistanceStage(props: { nodes: [SnapNode, SnapNode]; active: number; onPick: (index: number) => void }) {
  const boxes = props.nodes.map(pageBox);
  const all = unionBox(boxes[0], boxes[1]);
  const scale = Math.min((WIDTH - MARGIN * 2) / Math.max(1, all.width), (HEIGHT - MARGIN * 2) / Math.max(1, all.height), MAX_SCALE);
  const left = (WIDTH - all.width * scale) / 2;
  const top = (HEIGHT - all.height * scale) / 2;
  const x = (v: number) => left + (v - all.x) * scale;
  const y = (v: number) => top + (v - all.y) * scale;
  // The larger box goes underneath, so a layer inside another stays visible and clickable.
  const order = boxes[0].width * boxes[0].height >= boxes[1].width * boxes[1].height ? [0, 1] : [1, 0];
  return (
    <Stage height={HEIGHT}>
      <div class="handoff-measure">
        {order.map((i) => (
          <button
            key={i}
            type="button"
            class={i === props.active ? 'handoff-box is-active' : 'handoff-box'}
            aria-pressed={i === props.active}
            title={`Show the values of ${props.nodes[i].name}`}
            style={{ left: `${x(boxes[i].x)}px`, top: `${y(boxes[i].y)}px`, width: `${Math.max(3, boxes[i].width * scale)}px`, height: `${Math.max(3, boxes[i].height * scale)}px` }}
            onClick={() => props.onPick(i)}
          >
            <span>{props.nodes[i].name}</span>
          </button>
        ))}
        {measureLines(boxes[0], boxes[1]).map((l, i) => (
          <span key={i} class={`handoff-gap is-${l.axis}`} style={{ left: `${x(l.x)}px`, top: `${y(l.y)}px`, [l.axis === 'x' ? 'width' : 'height']: `${Math.max(1, l.length * scale)}px` }}>
            <b>{num(l.length, 2)}</b>
          </span>
        ))}
      </div>
    </Stage>
  );
}
