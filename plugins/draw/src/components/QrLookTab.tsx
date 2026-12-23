// How a QR code looks: the shape of its modules, its eyes, colours, margin and size.
import { NumberField, PropertyRow, Segmented, Slider, TilePicker, type Option, type TileOption } from '@ofp/kit';
import type { ComponentChildren } from 'preact';
import type { EyeBall, EyeFrame, Level, ModuleShape, QrStyle } from '../lib/qr';
import type { LogoStyle } from '../lib/qrCover';
import { Colour, OptionalColour } from './Colour';
import { EyeGlyph, ModuleGlyph } from './qrGlyphs';

/** How the code looks. Remembered between sessions. */
export interface QrLook {
  level: Level;
  style: QrStyle;
  /** The background colour to go back to when the background is switched on again. */
  lastBg: string;
  logo?: LogoStyle;
}

const SHAPES: ReadonlyArray<TileOption<ModuleShape>> = (
  [
    ['square', 'Square'],
    ['rounded', 'Rounded'],
    ['tile', 'Tiles'],
    ['dot', 'Dots'],
    ['diamond', 'Diamonds'],
    ['cross', 'Crosses'],
    ['column', 'Columns'],
    ['row', 'Rows'],
  ] as Array<[ModuleShape, string]>
).map(([value, label]) => ({ value, label, preview: <ModuleGlyph shape={value} /> }));
const FRAMES: Array<[EyeFrame, string]> = [
  ['modules', 'Same as the modules'],
  ['square', 'Square'],
  ['rounded', 'Rounded'],
  ['circle', 'Circle'],
  ['leaf', 'Leaf'],
  ['shield', 'Shield'],
];
const BALLS: Array<[EyeBall, string]> = [
  ['modules', 'Same as the modules'],
  ['square', 'Square'],
  ['rounded', 'Rounded'],
  ['circle', 'Circle'],
  ['diamond', 'Diamond'],
  ['leaf', 'Leaf'],
];
export const LEVELS: ReadonlyArray<Option<Level>> = [
  { value: 'L', label: '7%' },
  { value: 'M', label: '15%' },
  { value: 'Q', label: '25%' },
  { value: 'H', label: '30%' },
];
/** Shapes that leave gaps between modules. */
export const APART: ModuleShape[] = ['tile', 'dot', 'cross', 'column', 'row'];

function GlyphRow<T extends string>(props: { label: string; value: T; options: ReadonlyArray<[T, string]>; draw: (value: T) => ComponentChildren; onChange: (value: T) => void }) {
  return (
    <div class="k-field">
      <span class="k-label">{props.label}</span>
      <div class="k-seg draw-glyphseg" role="radiogroup" aria-label={props.label}>
        {props.options.map(([value, name]) => (
          <button key={value} type="button" role="radio" aria-checked={value === props.value} aria-label={name} title={name} class={value === props.value ? 'is-selected' : ''} onClick={() => props.onChange(value)}>
            {props.draw(value)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function QrLookTab(props: { look: QrLook; hasLogo: boolean; onChange: (look: QrLook) => void }) {
  const { look } = props;
  const s = look.style;
  const style = (next: Partial<QrStyle>) => props.onChange({ ...look, style: { ...s, ...next } });
  // With square modules the first choice draws the same as a square eye, so only one of the two is offered.
  const same = s.shape === 'square';
  const options = <T extends string>(all: Array<[T, string]>) => (same ? all.slice(1) : all);
  const frame = same && (s.eyeFrame ?? 'modules') === 'modules' ? 'square' : (s.eyeFrame ?? 'modules');
  const ball = same && (s.eyeBall ?? 'modules') === 'modules' ? 'square' : (s.eyeBall ?? 'modules');
  return (
    <>
      <TilePicker
        value={s.shape}
        options={SHAPES}
        columns={4}
        // A shape with gaps breaks up the eyes a scanner looks for, so it starts out with solid ones.
        onChange={(shape) => style({ shape, ...(APART.indexOf(shape) !== -1 && s.eyeFrame === undefined && s.eyeBall === undefined ? { eyeFrame: 'square' as const, eyeBall: 'square' as const } : {}) })}
      />
      <div class="draw-props">
        <GlyphRow label="Eye frame" value={frame} options={options(FRAMES)} draw={(value) => <EyeGlyph frame={value} modules={s.shape} />} onChange={(eyeFrame) => style({ eyeFrame })} />
        <GlyphRow label="Eye centre" value={ball} options={options(BALLS)} draw={(value) => <EyeGlyph ball={value} modules={s.shape} />} onChange={(eyeBall) => style({ eyeBall })} />
        <Colour label="Colour" value={s.fg} onChange={(fg) => style({ fg })} />
        <OptionalColour label="Eye colour" value={s.eyeColor ?? null} off="Same as the code" onChange={(eyeColor) => style({ eyeColor })} onToggle={(on) => style({ eyeColor: on ? s.fg : null })} />
        <OptionalColour
          label="Background"
          value={s.bg}
          off="Clear"
          onChange={(value) => props.onChange({ ...look, lastBg: value, style: { ...s, bg: value } })}
          onToggle={(on) => style({ bg: on ? look.lastBg : null })}
        />
        <Slider label="Margin" value={s.quiet} min={0} max={10} suffix=" modules" onInput={(quiet) => style({ quiet: Math.round(quiet) })} />
        <PropertyRow label="Size">
          <NumberField value={s.size} min={32} max={4096} suffix="px" onInput={(size) => style({ size })} />
        </PropertyRow>
        {props.hasLogo ? (
          <PropertyRow label="Recovery">
            <span class="k-muted">30%, to make up for the logo</span>
          </PropertyRow>
        ) : (
          <Segmented label="Recovery" value={look.level} options={LEVELS} onChange={(level) => props.onChange({ ...look, level })} />
        )}
      </div>
      <span class="k-muted">Recovery is how much of the code can be covered or worn and still scan. More makes a denser code.</span>
    </>
  );
}
