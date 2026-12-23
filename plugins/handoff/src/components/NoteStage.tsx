// The frame being annotated, drawn with its numbered markers. The selected layer has an outline.
import { useEffect, useRef } from 'preact/hooks';
import { noteColour, placePins, type Place } from '../lib/noteSheet';
import { kindOf, rowKey, type NoteRow } from '../lib/notes';
import type { SnapNode } from '../lib/snapshot';
import { LayerSketch } from './LayerSketch';

const WIDTH = 334;
const HEIGHT = 232;
/** Room for the markers that stand half outside the frame. */
const PAD = 14;
const MAX_SCALE = 0.5;
const PIN = 18;

export function NoteStage(props: { drawing: SnapNode; rows: ReadonlyArray<NoteRow>; places: Record<string, Place>; outline: { x: number; y: number; width: number; height: number } | null; active: string; onPick: (row: NoteRow) => void }) {
  const { drawing, outline } = props;
  const window = useRef<HTMLDivElement>(null);
  const scale = Math.min(MAX_SCALE, (WIDTH - PAD * 2) / Math.max(1, drawing.width));
  const left = (WIDTH - drawing.width * scale) / 2;
  const height = drawing.height * scale + PAD * 2;
  const scaled: Record<string, Place> = {};
  for (const id of Object.keys(props.places)) scaled[id] = { x: props.places[id].x * scale, y: props.places[id].y * scale };
  const target = outline ? (outline.y + outline.height / 2) * scale : 0;
  // A tall frame scrolls to the layer that was just selected.
  useEffect(() => {
    if (window.current && outline) window.current.scrollTop = target + PAD - HEIGHT / 2;
  }, [target, drawing.id]);
  return (
    <div class="handoff-paper">
      <div ref={window} class="handoff-pinned" style={{ height: `${Math.min(HEIGHT, height)}px` }}>
        <div style={{ height: `${height}px` }}>
          <div style={{ position: 'absolute', left: `${left}px`, top: `${PAD}px`, width: `${drawing.width * scale}px`, height: `${drawing.height * scale}px` }}>
            <LayerSketch root={drawing} scale={scale} />
            {outline && <span class="handoff-target" style={{ left: `${outline.x * scale}px`, top: `${outline.y * scale}px`, width: `${outline.width * scale}px`, height: `${outline.height * scale}px` }} />}
            {placePins(props.rows, scaled, PIN + 2).map((pin) => (
              <button
                key={rowKey(pin.row)}
                type="button"
                class={rowKey(pin.row) === props.active ? 'handoff-pin is-selected' : 'handoff-pin'}
                title={`${kindOf(pin.row.kind).label}: ${pin.row.text}`}
                style={{ left: `${pin.x}px`, top: `${pin.y}px`, background: noteColour(pin.row) }}
                onClick={() => props.onPick(pin.row)}
              >
                {pin.row.number}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
