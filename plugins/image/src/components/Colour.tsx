// The kit's ColorField, with a place to hold what is typed until it is a whole colour.
// The kit passes every keystroke on, and a half-typed hex would otherwise reach the stored settings.
import { useEffect, useState } from 'preact/hooks';
import { ColorField } from '@ofp/kit';

const whole = (raw: string): string | null => {
  const text = raw.trim();
  const hex = text.charAt(0) === '#' ? text.slice(1) : text;
  return /^[0-9a-fA-F]{6}$/.test(hex) ? `#${hex.toUpperCase()}` : null;
};

export function Colour(props: { label?: string; value: string; onInput: (hex: string) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  useEffect(() => setTyping(null), [props.value]);
  return (
    <ColorField
      label={props.label}
      value={typing === null ? props.value : typing}
      onInput={(raw) => {
        const hex = whole(raw);
        setTyping(hex ? null : raw);
        if (hex && hex !== props.value.toUpperCase()) props.onInput(hex);
      }}
    />
  );
}
