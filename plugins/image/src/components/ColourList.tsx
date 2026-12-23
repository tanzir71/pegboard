// A handful of colours on one line: press one to change it, add another, or take the last pressed one out.
import { useState } from 'preact/hooks';
import { IconButton } from '@ofp/kit';

export function ColourList(props: { label: string; value: ReadonlyArray<string>; min?: number; max: number; onInput: (colours: string[]) => void }) {
  const { value } = props;
  const [picked, setPicked] = useState<number | null>(null);
  const last = picked !== null && picked < value.length ? picked : value.length - 1;
  return (
    <div class="k-prop image-colours">
      <span class="k-label">{props.label}</span>
      <span class="image-colours-list">
        {value.map((hex, i) => (
          <input
            key={i}
            class={i === picked ? 'k-colorinput is-selected' : 'k-colorinput'}
            type="color"
            aria-label={`Colour ${i + 1}, ${hex}`}
            title={hex}
            value={hex}
            onFocus={() => setPicked(i)}
            onInput={(e) => props.onInput(value.map((c, k) => (k === i ? (e.currentTarget as HTMLInputElement).value.toUpperCase() : c)))}
          />
        ))}
        <IconButton size="s" icon="plus" label="Add a colour" disabled={value.length >= props.max} onClick={() => [props.onInput(value.concat([value[value.length - 1]])), setPicked(value.length)]} />
        <IconButton size="s" icon="minus" label={`Remove ${value[last]}`} disabled={value.length <= (props.min ?? 2)} onClick={() => [props.onInput(value.filter((_c, i) => i !== last)), setPicked(null)]} />
      </span>
    </div>
  );
}
