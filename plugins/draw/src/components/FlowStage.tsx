// The flows stage: the layers with their names, and the connectors as they will be drawn, label included.
// The boxes and lines come from the shared preview; names go on top as elements, so a layer name is never read as markup.
import { Stage } from '@ofp/kit';
import { flowLinks, flowPlan, flowPlanSvg, flowPreview, fluidSvg, type FlowPreviewLink, type FlowPreviewStyle } from '../lib/previews';
import type { ConnectMode, Route } from '../lib/routing';
import type { Rect } from '../lib/geometry';
import type { DashChoice, FlowStyle } from '../lib/flowStyle';

export type FlowDash = DashChoice;
export type FlowPicture = FlowStyle;

/** A connector on the stage. */
export interface FlowStageLink {
  from: number;
  to: number;
  style: FlowStyle;
  faint?: boolean;
}

const WIDTH = 312;
/** Below this a box is too small to hold a word. */
const MIN_BOX = { w: 24, h: 12 };

function previewStyle(style: FlowStyle): FlowPreviewStyle {
  const { label: _label, ...line } = style;
  return { ...line, dashed: style.dash !== 'solid' };
}

export function flowSvg(layers: ReadonlyArray<Rect>, mode: ConnectMode, style: FlowPicture, width: number, height: number): string {
  return flowPreview(layers, mode, previewStyle(style), width, height);
}

/** The connectors that connecting these layers would draw. */
export function stageLinks(count: number, mode: ConnectMode, style: FlowStyle): FlowStageLink[] {
  return flowLinks(count, mode, previewStyle(style)).map(({ from, to }) => ({ from, to, style }));
}

/** How wide a label can be where it sits, so it does not cover the layers beside it. */
function labelRoom(r: Route, boxes: ReadonlyArray<Rect>): number {
  let room = 80;
  for (const b of boxes) {
    if (r.mid.y + 7 < b.y || r.mid.y - 7 > b.y + b.h) continue;
    const gap = r.mid.x < b.x ? b.x - r.mid.x : r.mid.x > b.x + b.w ? r.mid.x - (b.x + b.w) : 0;
    room = Math.min(room, gap * 2 - 4);
  }
  return room;
}

export function FlowStage(props: { layers: ReadonlyArray<Rect & { id: string; name: string }>; links: ReadonlyArray<FlowStageLink>; others?: ReadonlyArray<Rect>; height: number }) {
  const height = props.height - 24;
  const links: FlowPreviewLink[] = props.links.map((l) => ({ from: l.from, to: l.to, faint: l.faint, style: previewStyle(l.style) }));
  const plan = flowPlan(props.layers, links, props.others ?? [], WIDTH, height);
  return (
    <Stage svg={fluidSvg(flowPlanSvg(plan, links, WIDTH, height), height)} height={props.height}>
      <svg class="draw-over draw-flowover" height={height} viewBox={`0 0 ${WIDTH} ${height}`}>
        {plan.boxes.map((b, i) =>
          b.w >= MIN_BOX.w && b.h >= MIN_BOX.h ? (
            <foreignObject key={props.layers[i].id} x={b.x} y={b.y} width={b.w} height={b.h}>
              <div class="draw-boxname">
                <span>{props.layers[i].name}</span>
              </div>
            </foreignObject>
          ) : null,
        )}
        {plan.routes.map((r, i) => {
          const { style, faint, from, to } = props.links[i];
          const label = style.label.trim();
          const room = labelRoom(r, plan.boxes);
          if (label === '' || faint || room < 16) return null;
          return (
            <foreignObject key={`${from}-${to}`} x={r.mid.x - room / 2} y={r.mid.y - 7} width={room} height={14}>
              <div class="draw-flowlabel">
                <span style={{ color: style.color }}>{label}</span>
              </div>
            </foreignObject>
          );
        })}
      </svg>
    </Stage>
  );
}
