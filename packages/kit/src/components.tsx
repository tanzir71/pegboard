// The shared controls. Mirrors the Components page of the design file.
// The first half is the content-first set (rows, readouts, chips, tiles); the second half is plain form controls.
import { createContext, type ComponentChildren } from 'preact';
import { useContext, useId, useRef, useState } from 'preact/hooks';
import { ICONS, type IconName } from './icons';
import { useTypedNumber } from './number';

/** Class names joined, without the falsy ones. */
export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

/** A colour family from the Figma theme, used for tiles and badges. */
export type Tone = 'brand' | 'component' | 'success' | 'warning' | 'danger' | 'neutral';

export function Icon(props: { name: IconName; size?: number; class?: string }) {
  const size = props.size ?? 16;
  return (
    <svg
      class={cx('k-icon', props.class)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICONS[props.name] }}
    />
  );
}

// ---------------------------------------------------------------------------------------------
// Content: what a panel opens on
// ---------------------------------------------------------------------------------------------

/** A small picture of the thing a row is about: a layer export, an image, or an icon on a grey tile. */
export function Thumb(props: { src?: string; color?: string; icon?: IconName; size?: number; round?: boolean; contain?: boolean; bordered?: boolean; children?: ComponentChildren }) {
  const size = props.size ?? 28;
  const style: Record<string, string> = { width: `${size}px`, height: `${size}px` };
  if (props.src) style.backgroundImage = `url("${props.src}")`;
  if (props.color) style.backgroundColor = props.color;
  return (
    <span class={cx('k-thumb', props.src && 'is-picture', props.round && 'is-round', props.contain && 'is-contain', (props.bordered || props.color) && 'is-bordered')} style={style}>
      {props.icon && !props.src && <Icon name={props.icon} size={Math.round(size * 0.55)} />}
      {props.children}
    </span>
  );
}

export function Swatch(props: { color: string; size?: number; round?: boolean }) {
  const size = props.size ?? 16;
  return <span class={cx('k-swatch', props.round && 'is-round')} style={{ background: props.color, width: `${size}px`, height: `${size}px` }} />;
}

export function IconTile(props: { icon: IconName; tone?: Tone; size?: 'm' | 's' }) {
  return (
    <span class={cx('k-tile', props.size === 's' && 'is-s', props.tone && props.tone !== 'brand' && `is-${props.tone}`)}>
      <Icon name={props.icon} size={props.size === 's' ? 14 : 16} />
    </span>
  );
}

export type BadgeKind = 'pass' | 'fail' | 'warn' | 'info' | 'neutral' | 'component';

/** A result in words. Colour backs the word up, it never replaces it. */
export function Badge(props: { kind?: BadgeKind; children?: ComponentChildren }) {
  return <span class={cx('k-tag', props.kind && props.kind !== 'neutral' && `is-${props.kind}`)}>{props.children}</span>;
}

export interface RowProps {
  title: ComponentChildren;
  sub?: ComponentChildren;
  /** A Thumb, Swatch, IconTile or Icon shown before the text. */
  lead?: ComponentChildren;
  /** Values, badges or small buttons at the end of the row. */
  trail?: ComponentChildren;
  selected?: boolean;
  compact?: boolean;
  /** Adds a checkbox before the row. */
  checked?: boolean;
  onCheck?: (checked: boolean) => void;
  onClick?: () => void;
  hint?: string;
}

/** The content row: a picture of the thing, its name, one line about it, and its result. */
export function Row(props: RowProps) {
  const titleId = useId();
  const text = (
    <>
      {props.lead}
      <span class="k-crow-text">
        <span class="k-crow-title" id={titleId}>
          {props.title}
        </span>
        {props.sub !== undefined && props.sub !== '' && <span class="k-crow-sub">{props.sub}</span>}
      </span>
    </>
  );
  const box = props.onCheck && (
    <>
      <input type="checkbox" aria-labelledby={titleId} checked={props.checked === true} onChange={(e) => props.onCheck?.((e.currentTarget as HTMLInputElement).checked)} />
      <span class="k-box">
        <Icon name="check" size={12} />
      </span>
    </>
  );
  return (
    <div class={cx('k-crow', props.selected && 'is-selected', props.compact && 'is-compact', (props.onClick || props.onCheck) && 'is-clickable')} title={props.hint}>
      {props.onClick ? (
        <>
          {box && <label class="k-check">{box}</label>}
          <button type="button" class="k-crow-main" onClick={props.onClick}>
            {text}
          </button>
        </>
      ) : box ? (
        <label class="k-crow-main k-check">
          {box}
          {text}
        </label>
      ) : (
        <span class="k-crow-main">{text}</span>
      )}
      {props.trail !== undefined && <span class="k-crow-trail">{props.trail}</span>}
    </div>
  );
}

/** The one number a panel is about, set large, with a plain caption. Children sit to the right. */
export function Readout(props: { value: ComponentChildren; caption?: ComponentChildren; tone?: 'danger' | 'success'; children?: ComponentChildren }) {
  return (
    <div class="k-readout">
      <div class="k-readout-main">
        <span class={cx('k-readout-value', props.tone && `is-${props.tone}`)}>{props.value}</span>
        {props.caption !== undefined && <span class="k-muted">{props.caption}</span>}
      </div>
      {props.children}
    </div>
  );
}

/** A thin bar split into parts, for "3 fail, 2 large only, 7 pass". */
export function Meter(props: { parts: ReadonlyArray<{ value: number; kind: 'pass' | 'fail' | 'warn' | 'info' | 'rest'; label?: string }> }) {
  return (
    <div class="k-meter" role="img" aria-label={props.parts.map((p) => `${p.value} ${p.label ?? p.kind}`).join(', ')}>
      {props.parts
        .filter((p) => p.value > 0)
        .map((p, i) => (
          <span key={i} class={p.kind === 'rest' ? '' : `is-${p.kind}`} style={{ flex: `${p.value} 1 0` }} title={p.label ? `${p.value} ${p.label}` : undefined} />
        ))}
    </div>
  );
}

/** Two to four figures side by side on one grey card. */
export function Stats(props: { items: ReadonlyArray<{ figure: ComponentChildren; label: string }> }) {
  return (
    <div class="k-stats">
      {props.items.map((item) => (
        <div class="k-stat" key={item.label}>
          <span class="k-figure">{item.figure}</span>
          <span class="k-stat-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

export interface ChipOption<T extends string = string> {
  value: T;
  label: string;
  count?: number;
}

/** Filter chips over a result list. Put the count in the chip. */
export function Chips<T extends string>(props: { value: T; options: ReadonlyArray<ChipOption<T>>; onChange: (value: T) => void }) {
  return (
    <div class="k-chips" role="radiogroup">
      {props.options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === props.value} class={cx('k-chip', o.value === props.value && 'is-selected')} onClick={() => props.onChange(o.value)}>
          {o.label}
          {o.count !== undefined && ` ${o.count}`}
        </button>
      ))}
    </div>
  );
}

/** A single chip, for presets and insertable tokens. */
export function Chip(props: { selected?: boolean; title?: string; onClick?: () => void; children?: ComponentChildren }) {
  return (
    <button type="button" class={cx('k-chip', props.selected && 'is-selected')} title={props.title} onClick={props.onClick}>
      {props.children}
    </button>
  );
}

export interface TileOption<T extends string = string> {
  value: T;
  label: string;
  icon?: IconName;
  /** A small drawing instead of an icon. */
  preview?: ComponentChildren;
}

/** A visual choice between kinds of thing (chart types, devices, patterns). Use instead of a select. */
export function TilePicker<T extends string>(props: { value: T; options: ReadonlyArray<TileOption<T>>; onChange: (value: T) => void; columns?: number }) {
  return (
    <div class="k-tiles" role="radiogroup" style={{ '--cols': String(props.columns ?? Math.min(4, props.options.length)) }}>
      {props.options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === props.value} class={cx('k-tilebtn', o.value === props.value && 'is-selected')} onClick={() => props.onChange(o.value)}>
          {o.preview ?? (o.icon && <Icon name={o.icon} size={18} />)}
          <span class="k-clip" style="max-width:100%">
            {o.label}
          </span>
        </button>
      ))}
    </div>
  );
}

/** A grid of square cells, for icons, avatars and swatches. Put Cell elements inside. */
export function Cells(props: { columns?: number; children?: ComponentChildren }) {
  return (
    <div class="k-cells" style={{ '--cols': String(props.columns ?? 6) }}>
      {props.children}
    </div>
  );
}

export function Cell(props: { selected?: boolean; title?: string; onClick?: () => void; children?: ComponentChildren }) {
  return (
    <button type="button" class={cx('k-cell', props.selected && 'is-selected')} title={props.title} aria-label={props.title} aria-pressed={props.selected === true} onClick={props.onClick}>
      {props.children}
    </button>
  );
}

/** The live preview area for a tool that makes something. */
export function Stage(props: { height?: number; checker?: boolean; background?: string; tag?: string; svg?: string; children?: ComponentChildren }) {
  return (
    <div class={cx('k-preview', props.checker && 'is-checker')} style={{ height: `${props.height ?? 168}px`, background: props.background }}>
      {props.svg !== undefined && <div class="k-preview-svg" dangerouslySetInnerHTML={{ __html: props.svg }} />}
      {props.children}
      {props.tag && <span class="k-preview-tag">{props.tag}</span>}
    </div>
  );
}

export function Card(props: { outline?: boolean; row?: boolean; children?: ComponentChildren }) {
  return <div class={cx('k-card', props.outline && 'is-outline', props.row && 'is-row')}>{props.children}</div>;
}

/** What the settings row around a control says, so a control without a label of its own still has a name. */
const RowLabel = createContext('');
const useName = (label: string | undefined, hint?: string): string | undefined => {
  const row = useContext(RowLabel);
  return label ? undefined : hint || row || undefined;
};

/** One setting on one line: label, control, value. */
export function PropertyRow(props: { label: string; value?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class="k-prop">
      <span class="k-label" title={props.label}>
        {props.label}
      </span>
      <div class="k-prop-control">
        <RowLabel.Provider value={props.label}>{props.children}</RowLabel.Provider>
      </div>
      {props.value !== undefined && <span class="k-prop-value">{props.value}</span>}
    </div>
  );
}

export function Kbd(props: { children?: ComponentChildren }) {
  return <kbd class="k-kbd">{props.children}</kbd>;
}

// ---------------------------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------------------------

export interface ButtonProps {
  /** primary is the one main action. ghost and secondary are the outlined button. quiet has no border. */
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger' | 'ghost' | 'ink';
  size?: 'm' | 's';
  icon?: IconName;
  block?: boolean;
  disabled?: boolean;
  title?: string;
  onClick?: () => void;
  children?: ComponentChildren;
}

export function Button(props: ButtonProps) {
  const variant = props.variant ?? 'secondary';
  const cls = variant === 'ghost' || variant === 'ink' ? 'secondary' : variant;
  return (
    <button type="button" class={cx('k-btn', `is-${cls}`, props.size === 's' && 'is-s', props.block && 'is-block')} disabled={props.disabled} title={props.title} onClick={props.onClick}>
      {props.icon && <Icon name={props.icon} size={14} />}
      {props.children}
    </button>
  );
}

export function IconButton(props: { icon: IconName; label: string; size?: 'm' | 's'; active?: boolean; disabled?: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      class={cx('k-iconbtn', props.size === 's' && 'is-s', props.active && 'is-active')}
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.active}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon name={props.icon} size={props.size === 's' ? 14 : 16} />
    </button>
  );
}

/** Older name for Badge. gold reads as info, plum as component, outline and ink as neutral. */
export function Tag(props: { variant?: 'gold' | 'outline' | 'ink' | 'plum' | BadgeKind; children?: ComponentChildren }) {
  const v = props.variant ?? 'outline';
  return <span class={cx('k-tag', v !== 'outline' && v !== 'ink' && v !== 'neutral' && `is-${v}`)}>{props.children}</span>;
}

export interface FieldProps {
  label?: string;
  value: string;
  onInput: (value: string) => void;
  onEnter?: () => void;
  /** The box lost focus. */
  onLeave?: () => void;
  placeholder?: string;
  suffix?: string;
  icon?: IconName;
  type?: 'text' | 'number' | 'password' | 'url' | 'search';
  mono?: boolean;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** Put the label above the box instead of beside it. */
  stacked?: boolean;
}

export function Field(props: FieldProps) {
  const name = useName(props.label);
  return (
    <label class={cx('k-field', props.stacked && 'is-stacked')}>
      {props.label && <span class="k-label">{props.label}</span>}
      <span class={cx('k-input', props.mono && 'is-mono', props.disabled && 'is-disabled')}>
        {props.icon && <Icon name={props.icon} size={12} />}
        <input
          type={(props.type ?? 'text') as 'text'}
          aria-label={name}
          value={props.value}
          placeholder={props.placeholder}
          min={props.min}
          max={props.max}
          step={props.step}
          disabled={props.disabled}
          spellcheck={false}
          onInput={(e) => props.onInput((e.currentTarget as HTMLInputElement).value)}
          onBlur={props.onLeave}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && props.onEnter) props.onEnter();
          }}
        />
        {props.suffix && <span class="k-suffix">{props.suffix}</span>}
      </span>
    </label>
  );
}

export function SearchField(props: { value: string; onInput: (value: string) => void; onEnter?: () => void; placeholder?: string }) {
  return <Field icon="search" type="search" value={props.value} placeholder={props.placeholder ?? 'Search'} onInput={props.onInput} onEnter={props.onEnter} />;
}

export interface NumberFieldProps {
  label?: string;
  value: number;
  onInput: (value: number) => void;
  suffix?: string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}

/** A number box that keeps the last valid value when the text is not a number. */
/** A number box. It lets you type freely and holds the number to the range when you leave it. */
export function NumberField(props: NumberFieldProps) {
  const typed = useTypedNumber(props);
  return (
    <Field
      label={props.label}
      type="number"
      value={typed.text}
      suffix={props.suffix}
      min={props.min}
      max={props.max}
      step={props.step}
      disabled={props.disabled}
      onInput={typed.type}
      onEnter={typed.leave}
      onLeave={typed.leave}
    />
  );
}

/** A colour swatch that opens the system picker, with the hex beside it. */
export function ColorField(props: { label?: string; value: string; onInput: (hex: string) => void }) {
  const valid = /^#[0-9a-f]{6}$/i.test(props.value);
  const name = useName(props.label) ?? props.label ?? 'Colour';
  return (
    <div class="k-field">
      {props.label && <span class="k-label">{props.label}</span>}
      <input class="k-colorinput" type="color" aria-label={name} value={valid ? props.value : '#000000'} onInput={(e) => props.onInput((e.currentTarget as HTMLInputElement).value.toUpperCase())} />
      <span class="k-input is-mono">
        <input type="text" value={props.value} spellcheck={false} aria-label={`${name} hex`} onInput={(e) => props.onInput((e.currentTarget as HTMLInputElement).value)} />
      </span>
    </div>
  );
}

export interface Option<T extends string = string> {
  value: T;
  label: string;
}

/** hint names an unlabelled select for screen readers and the tooltip. placeholder shows while value is ''. */
export function Select<T extends string>(props: { label?: string; hint?: string; placeholder?: string; value: T; options: ReadonlyArray<Option<T>>; onChange: (value: T) => void; disabled?: boolean }) {
  const name = useName(props.label, props.hint);
  return (
    <label class="k-field" title={props.hint}>
      {props.label && <span class="k-label">{props.label}</span>}
      <span class={cx('k-input', props.disabled && 'is-disabled')}>
        <select value={props.value} disabled={props.disabled} aria-label={name} onChange={(e) => props.onChange((e.currentTarget as HTMLSelectElement).value as T)}>
          {props.placeholder !== undefined && (
            <option value="" disabled hidden>
              {props.placeholder}
            </option>
          )}
          {props.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" size={12} />
      </span>
    </label>
  );
}

export function TextArea(props: { label?: string; value: string; onInput: (value: string) => void; placeholder?: string; rows?: number; mono?: boolean }) {
  const name = useName(props.label);
  return (
    <label class="k-field is-stacked">
      {props.label && <span class="k-label">{props.label}</span>}
      <textarea
        class={cx('k-textarea', props.mono && 'is-mono')}
        aria-label={name}
        rows={props.rows ?? 4}
        value={props.value}
        placeholder={props.placeholder}
        spellcheck={false}
        onInput={(e) => props.onInput((e.currentTarget as HTMLTextAreaElement).value)}
      />
    </label>
  );
}

/** A checkbox with its text. Without text beside it, `label` says what it ticks. */
export function Checkbox(props: { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; label?: string; children?: ComponentChildren }) {
  return (
    <label class={cx('k-check', props.disabled && 'is-disabled')}>
      <input type="checkbox" aria-label={props.label} checked={props.checked} disabled={props.disabled} onChange={(e) => props.onChange((e.currentTarget as HTMLInputElement).checked)} />
      <span class="k-box">
        <Icon name="check" size={12} />
      </span>
      <span class="k-grow">{props.children}</span>
    </label>
  );
}

export function Toggle(props: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <div class="k-prop">
      <span class="k-grow">{props.label}</span>
      <button type="button" role="switch" aria-checked={props.checked} aria-label={props.label} class={cx('k-toggle', props.checked && 'is-on')} onClick={() => props.onChange(!props.checked)} />
    </div>
  );
}

export function Segmented<T extends string>(props: { label?: string; value: T; options: ReadonlyArray<Option<T>>; onChange: (value: T) => void }) {
  const name = useName(props.label) ?? props.label;
  return (
    <div class="k-field">
      {props.label && <span class="k-label">{props.label}</span>}
      <div class="k-seg" role="radiogroup" aria-label={name}>
        {props.options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={o.value === props.value} class={cx(o.value === props.value && 'is-selected')} onClick={() => props.onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Tabs<T extends string>(props: { value: T; tabs: ReadonlyArray<Option<T>>; onChange: (value: T) => void }) {
  return (
    <div class="k-tabs" role="tablist">
      {props.tabs.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={t.value === props.value} class={cx('k-tab', t.value === props.value && 'is-active')} onClick={() => props.onChange(t.value)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Label, slider and value on one line. */
export function Slider(props: { label?: string; value: number; min: number; max: number; step?: number; suffix?: string; onInput: (value: number) => void }) {
  const name = useName(props.label);
  const span = props.max - props.min;
  const pct = span > 0 ? Math.min(100, Math.max(0, ((props.value - props.min) / span) * 100)) : 0;
  return (
    <label class="k-prop">
      {props.label && <span class="k-label">{props.label}</span>}
      <span class="k-prop-control">
        <input
          class="k-range"
          type="range"
          aria-label={name}
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          value={props.value}
          style={{ '--p': `${pct}%` }}
          onInput={(e) => props.onInput(parseFloat((e.currentTarget as HTMLInputElement).value))}
        />
      </span>
      <span class="k-prop-value">
        {props.value}
        {props.suffix ?? ''}
      </span>
    </label>
  );
}

export function SectionHeader(props: { title: string; meta?: string | number; inset?: boolean; children?: ComponentChildren }) {
  return (
    <div class={cx('k-section', props.inset && 'is-inset')}>
      <span class="k-kicker">{props.title}</span>
      <span class="k-line">
        {props.meta !== undefined && <span class="k-data">{props.meta}</span>}
        {props.children}
      </span>
    </div>
  );
}

export function ToolRow(props: { icon: IconName; title: string; description: string; tone?: Tone; onClick: () => void }) {
  return (
    <button type="button" class="k-toolrow" onClick={props.onClick}>
      <IconTile icon={props.icon} tone={props.tone} />
      <span class="k-crow-text">
        <span class="k-crow-title">{props.title}</span>
        <span class="k-crow-sub">{props.description}</span>
      </span>
      <Icon name="chevron-right" size={16} class="k-arrow" />
    </button>
  );
}

export type RowKind = 'error' | 'warn' | 'pass' | 'info' | 'none';

const STATUS_ICON: Record<Exclude<RowKind, 'none'>, IconName> = { error: 'circle-x', warn: 'alert', pass: 'circle-check', info: 'info' };

/** A one-line row with a status mark. For rows about a layer, a file or a colour, use Row. */
export function ListRow(props: { kind?: RowKind; label: string; sub?: string; meta?: string; title?: string; selected?: boolean; onClick?: () => void; children?: ComponentChildren }) {
  const inner = (
    <>
      {props.kind && props.kind !== 'none' && <Icon name={STATUS_ICON[props.kind]} size={14} class={`k-status is-${props.kind}`} />}
      <span class="k-crow-text">
        <span class="k-clip">{props.label}</span>
        {props.sub && <span class="k-crow-sub">{props.sub}</span>}
      </span>
      {props.meta && (
        <span class="k-data k-clip" style="max-width:55%">
          {props.meta}
        </span>
      )}
      {props.children}
    </>
  );
  return props.onClick ? (
    <button type="button" class={cx('k-row', props.selected && 'is-selected')} title={props.title} onClick={props.onClick}>
      {inner}
    </button>
  ) : (
    <div class={cx('k-row', props.selected && 'is-selected')} title={props.title}>
      {inner}
    </div>
  );
}

export function SwatchRow(props: { color: string; name: string; value?: string; onClick?: () => void }) {
  const inner = (
    <>
      <span class="k-swatch" style={{ background: props.color }} />
      <span class="k-grow k-clip k-labeltext">{props.name}</span>
      {props.value && <span class="k-data">{props.value}</span>}
    </>
  );
  return props.onClick ? (
    <button type="button" class="k-row" onClick={props.onClick}>
      {inner}
    </button>
  ) : (
    <div class="k-row">{inner}</div>
  );
}

export function StatTile(props: { kicker: string; figure: string; label?: string }) {
  return (
    <div class="k-stat">
      <span class="k-figure">{props.figure}</span>
      <span class="k-stat-label">
        {props.kicker}
        {props.label ? ` · ${props.label}` : ''}
      </span>
    </div>
  );
}

export function Progress(props: { value?: number }) {
  if (props.value === undefined) {
    return (
      <div class="k-progress is-busy" role="progressbar" aria-label="Working">
        <div />
      </div>
    );
  }
  const pct = Math.round(Math.min(1, Math.max(0, props.value)) * 100);
  return (
    <div class="k-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Notice(props: { kind?: 'info' | 'warn'; children?: ComponentChildren }) {
  return (
    <div class={cx('k-notice', props.kind === 'warn' && 'is-warn')}>
      <Icon name={props.kind === 'warn' ? 'alert' : 'info'} size={14} />
      <span class="k-grow">{props.children}</span>
    </div>
  );
}

const CODE_PAIR = /^(\s*)((?:--|[$@.])?[\w-]+|"[^"]+"|'[^']+')(\s*:\s)(.*)$/;
const CODE_COMMENT = /^\s*(\/\/|\/\*|\*|<!--)/;

/** Code the person will copy. Property names and comments are tinted; pass plain to switch that off. */
export function CodeBlock(props: { code: string; plain?: boolean }) {
  if (props.plain) return <pre class="k-code">{props.code}</pre>;
  const lines = props.code.split('\n');
  return (
    <pre class="k-code">
      {lines.map((line, i) => {
        const end = i < lines.length - 1 ? '\n' : '';
        if (CODE_COMMENT.test(line) || line.indexOf('… ') === 0) {
          return (
            <span key={i} class="k-code-comment">
              {line}
              {end}
            </span>
          );
        }
        const m = CODE_PAIR.exec(line);
        if (!m) return line + end;
        return (
          <span key={i}>
            {m[1]}
            <span class="k-code-key">{m[2]}</span>
            {m[3]}
            {m[4]}
            {end}
          </span>
        );
      })}
    </pre>
  );
}

/** What a panel shows when it has nothing to work on. Say what to select, in one line. */
export function Empty(props: { title: string; hint?: string; icon?: IconName; children?: ComponentChildren }) {
  return (
    <div class="k-empty">
      {props.icon && <IconTile icon={props.icon} tone="neutral" />}
      <span class="k-heading">{props.title}</span>
      {props.hint && <span>{props.hint}</span>}
      {props.children}
    </div>
  );
}

/** The bar at the bottom. meta says what will be acted on; the one primary button carries the count. */
export function Footer(props: { meta?: string; children?: ComponentChildren }) {
  return (
    <div class="k-footer">
      <span class="k-footer-meta" title={props.meta}>
        {props.meta ?? ''}
      </span>
      {props.children}
    </div>
  );
}

/** A scrolling body. flush drops the padding so rows can run edge to edge. */
export function Body(props: { flush?: boolean; children?: ComponentChildren }) {
  return <div class="k-body">{props.flush ? props.children : <div class="k-pad">{props.children}</div>}</div>;
}

export function DropZone(props: { accept: string; multiple?: boolean; title: string; hint?: string; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      class={cx('k-drop', over && 'is-over')}
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') input.current?.click();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (files.length > 0) props.onFiles(props.multiple ? files : files.slice(0, 1));
      }}
    >
      <span class="k-labeltext">{props.title}</span>
      {props.hint && <span class="k-muted">{props.hint}</span>}
      <input
        ref={input}
        type="file"
        accept={props.accept}
        multiple={props.multiple}
        onChange={(e) => {
          const el = e.currentTarget as HTMLInputElement;
          const files = Array.from(el.files ?? []);
          el.value = '';
          if (files.length > 0) props.onFiles(files);
        }}
      />
    </div>
  );
}
