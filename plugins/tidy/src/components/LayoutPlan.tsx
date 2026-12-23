// Drawings for Arrange: the grid the layers will get, to scale, and the small pictures on the layout tiles.
import type { ArrangeResult } from '../lib/arrange';

/** The layout drawn to fit a box, each layer as a rectangle numbered in the order it is placed. */
export function LayoutPlan(props: { result: ArrangeResult; width: number; height: number; limit?: number }) {
  const { result } = props;
  const scale = Math.min(props.width / Math.max(1, result.width), props.height / Math.max(1, result.height));
  const w = Math.max(1, Math.round(result.width * scale));
  const h = Math.max(1, Math.round(result.height * scale));
  const shown = result.placements.slice(0, props.limit ?? 400);
  return (
    // Half a pixel of offset keeps the one-pixel outlines sharp.
    <svg class="tidy-plan" width={w + 1} height={h + 1} viewBox={`-0.5 -0.5 ${w + 1} ${h + 1}`} role="img" aria-label={`${result.columns} columns and ${result.rows} rows`}>
      {shown.map((p, i) => {
        const x = Math.round((p.x - result.x) * scale);
        const y = Math.round((p.y - result.y) * scale);
        const rw = Math.max(2, Math.round(p.w * scale));
        const rh = Math.max(2, Math.round(p.h * scale));
        return (
          <g key={p.id}>
            <rect x={x} y={y} width={rw} height={rh} rx={1.5} />
            {rw >= 14 && rh >= 12 && (
              <text x={x + rw / 2} y={y + rh / 2}>
                {i + 1}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** A 24 by 16 picture made of small blocks, in the colour of the tile it sits on. */
export function LayoutGlyph(props: { blocks: ReadonlyArray<readonly [number, number, number, number]> }) {
  return (
    <svg class="tidy-glyph" width={24} height={16} viewBox="0 0 24 16" aria-hidden="true">
      {props.blocks.map(([x, y, w, h], i) => (
        <rect key={i} x={x} y={y} width={w} height={h} rx={1} />
      ))}
    </svg>
  );
}
