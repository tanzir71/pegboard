// Typing into a number box. Clamping on every key makes some numbers impossible to type: with a minimum of 120, the
// "8" of "800" would turn into 120 at once. So the typed text stays as it is until the box is left, and only numbers
// already in range are passed on while typing.
import { useState } from 'preact/hooks';

/** The number typed text stands for, held inside the range. null when it is not a number. */
export function settleNumber(text: string, min = -Infinity, max = Infinity): number | null {
  const n = parseFloat(text);
  return isNaN(n) ? null : Math.min(max, Math.max(min, n));
}

export interface TypedNumber {
  /** What the box shows. */
  text: string;
  /** Call with the text on every key. */
  type: (raw: string) => void;
  /** Call when the box is left, or on Enter. */
  leave: () => void;
}

export function useTypedNumber(props: { value: number; min?: number; max?: number; onInput: (value: number) => void }): TypedNumber {
  // What is being typed, or null while the box simply shows the value.
  const [text, setText] = useState<string | null>(null);
  return {
    text: text ?? String(props.value),
    type: (raw) => {
      setText(raw);
      const n = parseFloat(raw);
      if (!isNaN(n) && settleNumber(raw, props.min, props.max) === n) props.onInput(n);
    },
    leave: () => {
      if (text === null) return;
      const n = settleNumber(text, props.min, props.max);
      setText(null);
      if (n !== null && n !== props.value) props.onInput(n);
    },
  };
}
