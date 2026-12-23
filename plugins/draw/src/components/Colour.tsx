// The kit's ColorField, with one addition: half-typed hex stays in the box and only a whole colour is passed on,
// so a drawing never receives "#12". OptionalColour is the same field with a switch, for a background that can be clear.
import { ColorField } from '@ofp/kit';
import { useEffect, useState } from 'preact/hooks';
import { cleanHex } from '../lib/geometry';

export function Colour(props: { label?: string; value: string; onChange: (hex: string) => void }) {
  const [text, setText] = useState(props.value);
  // Follow changes from outside, but leave the box alone while what is typed already means the same colour.
  useEffect(() => {
    if (cleanHex(text, '') !== props.value) setText(props.value);
  }, [props.value]);
  return (
    <ColorField
      label={props.label}
      value={text}
      onInput={(raw) => {
        setText(raw);
        const hex = cleanHex(raw, '');
        if (hex) props.onChange(hex);
      }}
    />
  );
}

/** One line: the label, the colour while it is on or a word for clear, and the switch. */
export function OptionalColour(props: { label: string; value: string | null; off: string; onChange: (hex: string) => void; onToggle: (on: boolean) => void }) {
  const on = props.value !== null;
  return (
    <div class="k-prop draw-optional">
      <span class="k-label">{props.label}</span>
      <div class="k-prop-control">{props.value !== null ? <Colour value={props.value} onChange={props.onChange} /> : <span class="k-muted">{props.off}</span>}</div>
      <button type="button" role="switch" aria-checked={on} aria-label={props.label} class={on ? 'k-toggle is-on' : 'k-toggle'} onClick={() => props.onToggle(!on)} />
    </div>
  );
}
