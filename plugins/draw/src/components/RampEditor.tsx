// The colours of a gradient as a row of swatches: pick one to change it, add one between two, or take one out.
import { useState } from 'preact/hooks';
import { IconButton } from '@ofp/kit';
import { hexOf, labOf, rampAt } from '../lib/polygons/colour';
import { Colour } from './Colour';

export function RampEditor(props: { colors: ReadonlyArray<string>; min: number; max: number; onChange: (colors: string[]) => void }) {
  const [chosen, setChosen] = useState(0);
  const at = Math.min(chosen, props.colors.length - 1);
  const add = () => {
    // After the chosen one, half way to the next; the last one gets a neighbour before it.
    const before = Math.min(at, props.colors.length - 2);
    const mixed = hexOf(rampAt([labOf(props.colors[before]), labOf(props.colors[before + 1])], 0.5));
    props.onChange(props.colors.slice(0, before + 1).concat(mixed, props.colors.slice(before + 1)));
    setChosen(before + 1);
  };
  return (
    <div class="ramp-edit">
      <div class="ramp-stops">
        {props.colors.map((c, i) => (
          <button key={i} type="button" class={i === at ? 'is-selected' : undefined} style={{ background: c }} title={c} aria-label={`Colour ${i + 1}, ${c}`} aria-pressed={i === at} onClick={() => setChosen(i)} />
        ))}
      </div>
      <Colour value={props.colors[at]} onChange={(hex) => props.onChange(props.colors.map((c, i) => (i === at ? hex : c)))} />
      <IconButton icon="plus" size="s" label="Add a colour" disabled={props.colors.length >= props.max} onClick={add} />
      <IconButton icon="minus" size="s" label="Remove this colour" disabled={props.colors.length <= props.min} onClick={() => props.onChange(props.colors.filter((_, i) => i !== at))} />
    </div>
  );
}
