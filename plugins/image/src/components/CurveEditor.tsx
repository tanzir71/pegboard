// A tone curve to drag: brightness in along the bottom, brightness out up the side, over how much of each tone the picture has.
import { useMemo, useRef, useState } from 'preact/hooks';
import { Segmented } from '@ofp/kit';
import { MAX_CURVE_POINTS, STRAIGHT, curveTable, formatCurve, parseCurve, type CurvePoint } from '../lib/curve';

const WIDTH = 312;
const HEIGHT = 132;
/** How close in px a press has to be to take hold of a point instead of adding one. */
const REACH = 12;

const toX = (v: number) => (v / 255) * WIDTH;
const toY = (v: number) => HEIGHT - (v / 255) * HEIGHT;
const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v)));

/** The shares of dark to light pixels as a filled outline, softened so single tones do not spike. */
function hill(counts: ArrayLike<number>): string {
  const smooth: number[] = [];
  for (let i = 0; i < 64; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += counts[i * 4 + k];
    smooth.push(Math.sqrt(sum));
  }
  const top = Math.max(1, ...smooth);
  return `M0 ${HEIGHT} ${smooth.map((v, i) => `L${((i / 63) * WIDTH).toFixed(1)} ${(HEIGHT - (v / top) * HEIGHT * 0.9).toFixed(1)}`).join(' ')} L${WIDTH} ${HEIGHT} Z`;
}

export function CurveEditor(props: { channels: ReadonlyArray<{ key: string; label: string }>; value: (key: string) => string; onInput: (key: string, value: string) => void; tones: ArrayLike<number> | null }) {
  const [channel, setChannel] = useState(props.channels[0].key);
  const [held, setHeld] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const text = props.value(channel);
  const points = parseCurve(text);
  const table = curveTable(points);
  const back = useMemo(() => (props.tones ? hill(props.tones) : ''), [props.tones]);

  const write = (next: CurvePoint[]) => props.onInput(channel, formatCurve(next));
  const remove = (index: number) => {
    if (points.length <= 2) return;
    write(points.filter((_p, i) => i !== index));
    setHeld(null);
  };
  /** Moves a point, held between its neighbours. */
  const move = (list: CurvePoint[], index: number, x: number, y: number) => {
    const low = index > 0 ? list[index - 1][0] + 1 : 0;
    const high = index < list.length - 1 ? list[index + 1][0] - 1 : 255;
    write(list.map((p, i) => (i === index ? [Math.min(high, Math.max(low, byte(x))), byte(y)] : p)));
  };
  const at = (e: PointerEvent): [number, number] => {
    const rect = (svg.current as SVGSVGElement).getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * 255, 255 - ((e.clientY - rect.top) / rect.height) * 255];
  };

  const press = (e: PointerEvent) => {
    const [x, y] = at(e);
    let index = -1;
    let least = REACH;
    points.forEach((p, i) => {
      const d = Math.sqrt(Math.pow(toX(p[0]) - toX(x), 2) + Math.pow(toY(p[1]) - toY(y), 2));
      if (d < least) [least, index] = [d, i];
    });
    if (index === -1) {
      if (points.length >= MAX_CURVE_POINTS) return;
      const next = points.concat([[byte(x), byte(y)]]).sort((a, b) => a[0] - b[0]);
      index = next.findIndex((p) => p[0] === byte(x));
      // A second point on the same spot along the bottom would be the same point twice.
      if (points.some((p) => p[0] === byte(x))) return;
      write(next);
    }
    setHeld(index);
    dragging.current = true;
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
  };

  return (
    <div class="image-curve">
      <Segmented value={channel} options={props.channels.map((c) => ({ value: c.key, label: c.label }))} onChange={(next) => [setChannel(next), setHeld(null)]} />
      <svg
        ref={svg}
        class={`image-curve-plot is-${channel}`}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        tabIndex={0}
        role="application"
        aria-label="Curve. Click to add a point, drag to move it, double-click to remove it."
        onPointerDown={press}
        onPointerMove={(e) => {
          if (!dragging.current || held === null) return;
          const [x, y] = at(e);
          move(points, held, x, y);
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onDblClick={() => held !== null && remove(held)}
        onKeyDown={(e) => {
          if (held === null || !points[held]) return;
          const step = e.shiftKey ? 10 : 1;
          const [x, y] = points[held];
          if (e.key === 'Delete' || e.key === 'Backspace') remove(held);
          else if (e.key === 'ArrowUp') move(points, held, x, y + step);
          else if (e.key === 'ArrowDown') move(points, held, x, y - step);
          else if (e.key === 'ArrowLeft') move(points, held, x - step, y);
          else if (e.key === 'ArrowRight') move(points, held, x + step, y);
          else return;
          e.preventDefault();
        }}
      >
        {back && <path class="image-curve-hill" d={back} />}
        <path class="image-curve-grid" d={[1, 2, 3].map((k) => `M${(WIDTH * k) / 4} 0V${HEIGHT}M0 ${(HEIGHT * k) / 4}H${WIDTH}`).join('')} />
        <path class="image-curve-line" d={`M${Array.from(table, (v, x) => `${toX(x).toFixed(1)} ${toY(v).toFixed(1)}`).join('L')}`} />
        {points.map(([x, y], i) => (
          <circle key={i} class={i === held ? 'image-curve-point is-selected' : 'image-curve-point'} cx={toX(x)} cy={toY(y)} r={4} />
        ))}
      </svg>
      <div class="image-curve-foot">
        <span>{held !== null && points[held] ? `${points[held][0]} becomes ${points[held][1]}` : 'Click the line to add a point'}</span>
        {held !== null && points.length > 2 && (
          <button type="button" class="k-link" onClick={() => remove(held)}>
            Remove point
          </button>
        )}
        {text !== STRAIGHT && (
          <button type="button" class="k-link" onClick={() => [props.onInput(channel, STRAIGHT), setHeld(null)]}>
            Straighten
          </button>
        )}
      </div>
    </div>
  );
}
