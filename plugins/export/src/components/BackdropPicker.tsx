// What goes behind screens or around a design: its own colours, a blur of it, any colour, or a layer of the file.
import { Button, ColorField, Icon, cx, useToast, type IconName } from '@ofp/kit';
import { hexToRgb, luminance, type SelectionInfo } from '@ofp/shared';
import { useMemo } from 'preact/hooks';
import { client } from '../client';
import type { Edges } from '../lib/edges';
import { context, newCanvas } from '../ui/canvas';
import type { Room } from '../ui/resizeart';
import { blurred, type Backdrop } from '../ui/shotart';

function Dot(props: { label: string; on: boolean; style?: Record<string, string>; icon?: IconName; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" class={cx('export-swatch', props.on && 'is-selected')} title={props.label} aria-label={props.label} aria-pressed={props.on} style={props.style} disabled={props.disabled} onClick={props.onClick}>
      {props.icon && <Icon name={props.icon} size={14} />}
    </button>
  );
}

export interface BackdropPickerProps<B extends Room> {
  value: B;
  colors: ReadonlyArray<string>;
  /** The one that is blurred. */
  picture: HTMLCanvasElement | undefined;
  /** Given where the edges of a design can be carried on. Its two colours are shown on the button. */
  edges?: Edges;
  onChange: (next: B | Backdrop) => void;
  /** Asks for a layer of the file. */
  onPick: () => void;
}

export function BackdropPicker<B extends Room>(props: BackdropPickerProps<B>) {
  const { colors, picture, edges, onChange } = props;
  const value = props.value as Room;
  const haze = useMemo(() => {
    if (!picture) return undefined;
    const small = newCanvas(26, 26);
    context(small).drawImage(blurred(picture, 1), 0, 0, 26, 26);
    return { backgroundImage: `url(${small.toDataURL()})` };
  }, [picture]);
  const rim = edges ? [edges.top || edges.left || 'transparent', edges.bottom || edges.right || 'transparent'] : [];
  // The icon lies on the design's colours, not on the panel's.
  const ink = edges && hexToRgb(rim[0]);
  // One less colour where the edge has a button too, so the row stays as long.
  const shown = edges ? colors.slice(0, 6) : colors;
  return (
    <>
      <div class="export-swatches">
        {edges && <Dot label="Carry the edges of the design on" icon="maximize" on={value.kind === 'edges'} style={{ background: `linear-gradient(${rim[0]} 50%, ${rim[1]} 50%)`, ...(ink ? { color: luminance(ink) > 0.3 ? 'rgba(0, 0, 0, 0.7)' : 'white' } : {}) }} onClick={() => onChange({ kind: 'edges' } as B)} />}
        {shown.map((hex, i) => (
          <Dot key={i} label={`${hex}, from your ${edges ? 'design' : 'screens'}`} on={value.kind === 'auto' && value.index === i} style={{ background: hex }} onClick={() => onChange({ kind: 'auto', index: i })} />
        ))}
        <Dot label={edges ? 'The design, blurred' : 'The first screen, blurred'} on={value.kind === 'blur'} style={haze} onClick={() => onChange({ kind: 'blur' })} />
        <Dot label="Your own colour" icon="pipette" on={value.kind === 'color'} style={value.kind === 'color' ? { background: value.hex } : undefined} onClick={() => onChange({ kind: 'color', hex: colors[Math.min(1, colors.length - 1)] })} />
        <Dot label={value.kind === 'layer' ? `${value.name}. Click to pick another layer.` : 'A photo or layer of this file'} icon="image" on={value.kind === 'layer'} onClick={props.onPick} />
      </div>
      {value.kind === 'color' && <ColorField label="Colour" value={value.hex} onInput={(hex) => onChange({ kind: 'color', hex })} />}
    </>
  );
}

/** Asks for a layer on the canvas while the frames being exported stay as they are. */
export function LayerPicker(props: { selection: SelectionInfo; onPick: (layer: Extract<Backdrop, { kind: 'layer' }>) => void; onCancel: () => void }) {
  const { selection } = props;
  const toast = useToast();
  const use = async () => {
    try {
      const { layers } = await client.call('frames.list', { scope: { kind: 'selection' }, bounds: 'box' });
      if (layers.length === 0) throw new Error('Select a photo, a shape or a frame first.');
      props.onPick({ kind: 'layer', id: layers[0].id, name: layers[0].name });
    } catch (err) {
      toast((err as Error).message, true);
    }
  };
  return (
    <div class="export-dock is-sheet">
      <span>
        Select the photo or layer to put behind. {selection.count > 0 && <span class="k-muted">Selected: {selection.names[0]}</span>}
      </span>
      <div class="export-actions">
        <Button onClick={props.onCancel}>Cancel</Button>
        <Button variant="primary" disabled={selection.count === 0} onClick={use}>
          Use it
        </Button>
      </div>
    </div>
  );
}
