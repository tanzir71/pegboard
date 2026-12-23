// The flows stage: the selected layers with their names, and the connectors as they will be drawn, label included.
// The boxes and lines come from the shared preview; names go on top as elements, so a layer name is never read as markup.
import { Stage } from '@ofp/kit';
import { flowPreview, fitRects, fluidSvg, type FlowPreviewStyle } from '../lib/previews';
import { pairs, route } from '../lib/routing';
import type { Rect } from '../lib/geometry';

export type FlowDash = 'solid' | 'dashed' | 'dotted';

export interface FlowPicture extends Omit<FlowPreviewStyle, 'dashed'> {
  dash: FlowDash;
  label: string;
}

const WIDTH = 312;
/** Below this a box is too small to hold a word. */
const MIN_BOX = { w: 24, h: 12 };

/** The shared preview knows solid and dashed. Dotted is the same drawing with a shorter dash. */
export function flowSvg(layers: ReadonlyArray<Rect>, mode: 'chain' | 'hub', style: FlowPicture, width: number, height: number): string {
  const { dash, label: _label, ...line } = style;
  const svg = flowPreview(layers, mode, { ...line, dashed: dash !== 'solid' }, width, height);
  return dash === 'dotted' ? svg.replace(/stroke-dasharray="[^"]*"/g, 'stroke-dasharray="2 4"') : svg;
}

export function FlowStage(props: { layers: ReadonlyArray<Rect & { id: string; name: string }>; mode: 'chain' | 'hub'; style: FlowPicture; height: number }) {
  const height = props.height - 24;
  const boxes = fitRects(props.layers, WIDTH, height);
  const label = props.style.label.trim();
  return (
    <Stage svg={fluidSvg(flowSvg(props.layers, props.mode, props.style, WIDTH, height), height)} height={props.height}>
      <svg class="draw-over" height={height} viewBox={`0 0 ${WIDTH} ${height}`}>
        {boxes.map((b, i) =>
          b.w >= MIN_BOX.w && b.h >= MIN_BOX.h ? (
            <foreignObject key={props.layers[i].id} x={b.x} y={b.y} width={b.w} height={b.h}>
              <div class="draw-boxname">
                <span>{props.layers[i].name}</span>
              </div>
            </foreignObject>
          ) : null,
        )}
        {label !== '' &&
          pairs(boxes.length, props.mode).map(([i, j]) => {
            const { mid, points } = route(boxes[i], boxes[j], props.style.style);
            const dx = Math.abs(points[points.length - 1].x - points[0].x);
            const dy = Math.abs(points[points.length - 1].y - points[0].y);
            // Between two boxes side by side the label only has the gap to sit in, so it is cut there, not laid over a name.
            const room = dx > dy ? Math.min(80, dx - 6) : 80;
            if (room < 16) return null;
            return (
              <foreignObject key={`${i}-${j}`} x={mid.x - room / 2} y={mid.y - 7} width={room} height={14}>
                <div class="draw-flowlabel">
                  <span style={{ color: props.style.color }}>{label}</span>
                </div>
              </foreignObject>
            );
          })}
      </svg>
    </Stage>
  );
}
