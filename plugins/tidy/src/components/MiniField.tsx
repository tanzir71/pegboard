// A number box with its label inside the box, so several settings fit on one line.
import { Icon, useTypedNumber, type IconName } from '@ofp/kit';

export interface MiniFieldProps {
  /** A short word shown inside the box, before the number. */
  prefix?: string;
  /** An icon instead of the word. */
  icon?: IconName;
  /** What the number is, for the tooltip and screen readers. */
  hint: string;
  value: number;
  onInput: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  /** Width in pixels. */
  width?: number;
  disabled?: boolean;
}

/** Types like the kit's NumberField: the range is applied when the box is left. */
export function MiniField(props: MiniFieldProps) {
  const typed = useTypedNumber(props);
  return (
    <label class={props.disabled ? 'k-input tidy-mini is-disabled' : 'k-input tidy-mini'} title={props.hint} style={{ width: `${props.width ?? 80}px` }}>
      {props.icon ? <Icon name={props.icon} size={12} /> : props.prefix ? <span class="k-suffix">{props.prefix}</span> : null}
      <input
        type="number"
        aria-label={props.hint}
        value={typed.text}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        disabled={props.disabled}
        onInput={(e) => typed.type((e.currentTarget as HTMLInputElement).value)}
        onBlur={typed.leave}
        onKeyDown={(e) => {
          if (e.key === 'Enter') typed.leave();
        }}
      />
      {props.suffix && <span class="k-suffix">{props.suffix}</span>}
    </label>
  );
}
