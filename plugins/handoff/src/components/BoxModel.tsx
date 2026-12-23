// The box model of a layer: border, padding and what is left for the content, each side with its number.
import type { ComponentChildren } from 'preact';
import { Stage } from '@ofp/kit';
import { num } from '@ofp/shared';
import { cornersEqual, hasStroke, type SnapNode, type SnapSides } from '../lib/snapshot';
import { AROUND_HEIGHT } from './AroundStage';

const NONE: SnapSides = { top: 0, right: 0, bottom: 0, left: 0 };
const n = (v: number) => num(v, 2);

function Ring(props: { name: string; kind: 'border' | 'padding'; sides: SnapSides; children?: ComponentChildren }) {
  const { top, right, bottom, left } = props.sides;
  return (
    <div class={`handoff-ring is-${props.kind}`}>
      <span class="is-top">
        <i>{props.name}</i>
        {n(top)}
      </span>
      <span>{n(left)}</span>
      {props.children}
      <span>{n(right)}</span>
      <span class="is-bottom">{n(bottom)}</span>
    </div>
  );
}

export function BoxModel(props: { node: SnapNode }) {
  const { node } = props;
  const lay = node.layout;
  const pad = lay.mode === 'none' ? NONE : lay.padding;
  const line = node.stroke && hasStroke(node) ? node.stroke : null;
  // Figma draws a stroke over the padding unless it was told to make room for it.
  const taken = line && line.inLayout ? line.weights : NONE;
  const width = Math.max(0, node.width - pad.left - pad.right - taken.left - taken.right);
  const height = Math.max(0, node.height - pad.top - pad.bottom - taken.top - taken.bottom);
  const r = node.radius;
  const gap = lay.mode === 'none' || node.children.length < 2 ? '' : lay.justify === 'between' ? 'Gap auto' : `Gap ${n(lay.gap)}`;
  const content = (
    <div class="handoff-core">
      <b>
        {n(width)} × {n(height)}
      </b>
      {gap && <span>{gap}</span>}
    </div>
  );
  return (
    <Stage height={AROUND_HEIGHT}>
      <div class="handoff-model">
        <Ring name={line && !line.inLayout ? `Border, ${line.align}` : 'Border'} kind="border" sides={line ? line.weights : NONE}>
          <Ring name="Padding" kind="padding" sides={pad}>
            {content}
          </Ring>
        </Ring>
        <span class="handoff-model-foot">
          {n(node.width)} × {n(node.height)}
          {r.tl > 0 || !cornersEqual(r) ? `, radius ${cornersEqual(r) ? n(r.tl) : [r.tl, r.tr, r.br, r.bl].map(n).join(' ')}` : ''}
        </span>
      </div>
    </Stage>
  );
}
