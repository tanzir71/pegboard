// What Specs will draw, on a small drawing of the frame: size lines, padding and gap bands, and the callout list.
import { Stage } from '@ofp/kit';
import type { SnapNode } from '../lib/snapshot';
import { readableOn, type ColourUse, type SpecPlan, type TextStyleUse } from '../lib/specs';
import { LABEL_HEIGHT, labelWidth, withoutOverlap, type PlacedLabel } from './labels';
import { LayerSketch } from './LayerSketch';

const WIDTH = 336;
const HEIGHT = 240;
/** Space between the frame and its size lines, in the drawing's own pixels. */
const OFFSET = 10;
const CALLOUT_WIDTH = 116;
const CALLOUT_ROWS = 5;

export interface SpecStageProps {
  root: SnapNode;
  plan: SpecPlan;
  size: boolean;
  colour: string;
  /** Null when callouts are switched off. */
  callouts: { textStyles: TextStyleUse[]; colours: ColourUse[] } | null;
}

export function SpecStage(props: SpecStageProps) {
  const { root, plan, colour } = props;
  const margin = { left: props.size ? 40 : 16, top: props.size ? 32 : 16, right: props.callouts ? CALLOUT_WIDTH + 20 : props.size ? 40 : 16, bottom: 16 };
  const scale = Math.min((WIDTH - margin.left - margin.right) / Math.max(1, root.width), (HEIGHT - margin.top - margin.bottom) / Math.max(1, root.height), 2);
  const width = root.width * scale;
  const height = root.height * scale;
  const left = margin.left + (WIDTH - margin.left - margin.right - width) / 2;
  const top = margin.top + (HEIGHT - margin.top - margin.bottom - height) / 2;

  const labels: PlacedLabel[] = [];
  if (props.size) {
    labels.push({ text: String(root.width), x: width / 2, y: -OFFSET - 8 }, { text: String(root.height), x: -OFFSET - 4 - labelWidth(String(root.height)) / 2, y: height / 2 });
  }
  for (const b of plan.bands) labels.push({ text: String(b.value), x: (b.x + b.width / 2) * scale, y: (b.y + b.height / 2) * scale });
  const ink = { background: colour, color: readableOn(colour) };
  const line = (x: number, y: number, w: number, h: number) => <span class="handoff-mark" style={{ left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, background: colour }} />;

  return (
    <Stage height={HEIGHT}>
      <div class="handoff-spec" style={{ left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` }}>
        {root.children.length === 0 && root.fills.length === 0 ? <span class="handoff-bare" /> : <LayerSketch root={root} scale={scale} />}
        {plan.bands.map((b, i) => (
          <span
            key={i}
            class="handoff-mark"
            style={{ left: `${b.x * scale}px`, top: `${b.y * scale}px`, width: `${b.width * scale}px`, height: `${b.height * scale}px`, background: colour, opacity: b.kind === 'padding' ? '0.18' : '0.34' }}
          />
        ))}
        {props.size && (
          <>
            {line(0, -OFFSET, width, 1)}
            {line(0, -OFFSET - 3, 1, 7)}
            {line(width - 1, -OFFSET - 3, 1, 7)}
            {line(-OFFSET, 0, 1, height)}
            {line(-OFFSET - 3, 0, 7, 1)}
            {line(-OFFSET - 3, height - 1, 7, 1)}
          </>
        )}
        {withoutOverlap(labels).map((l, i) => (
          <span key={i} class="handoff-mark handoff-num" style={{ left: `${l.x}px`, top: `${l.y - LABEL_HEIGHT / 2}px`, ...ink }}>
            {l.text}
          </span>
        ))}
      </div>
      {props.callouts && (
        <div class="handoff-callouts" style={{ top: `${top}px`, width: `${CALLOUT_WIDTH}px` }}>
          {props.callouts.textStyles.slice(0, CALLOUT_ROWS).map((t) => (
            <span key={`${t.name}${t.spec}`}>{t.name ? `${t.name} · ${t.spec}` : t.spec}</span>
          ))}
          {props.callouts.colours.slice(0, CALLOUT_ROWS).map((c) => (
            <span key={`${c.hex}${c.name}`}>
              <i style={{ background: c.hex }} />
              {c.hex}
              {c.name ? ` · ${c.name}` : ''}
            </span>
          ))}
          {props.callouts.textStyles.length > CALLOUT_ROWS || props.callouts.colours.length > CALLOUT_ROWS ? <span class="k-muted">and more</span> : null}
        </div>
      )}
    </Stage>
  );
}
