// One setting of an effect as the right kind of control.
import { IconButton, PropertyRow, Segmented, Select, Slider } from '@ofp/kit';
import { numberOf, textOf, type Filter, type ParamSpec, type ParamValue } from '../lib/filters';
import { Colour } from './Colour';
import { ColourList } from './ColourList';

/** Shorter names for settings whose own label does not fit beside its control. */
const SHORT: Record<string, string> = { 'Levels per channel': 'Levels', 'From brighter than': 'Brighter than' };

export function Control(props: { filter: Filter; param: ParamSpec; onChange: (value: ParamValue) => void }) {
  const { filter, param } = props;
  const label = SHORT[param.label] || param.label;
  if (param.type === 'range') {
    const value = numberOf(filter, param.key);
    if (param.key === 'seed') {
      return (
        <PropertyRow label={label} value={<IconButton size="s" icon="dice" label="Another arrangement" onClick={() => props.onChange((value + 1 + Math.floor(Math.random() * 997)) % 1000)} />}>
          <span class="k-data">{value}</span>
        </PropertyRow>
      );
    }
    return <Slider label={label} value={value} min={param.min} max={param.max} step={param.step} suffix={param.suffix} onInput={props.onChange} />;
  }
  if (param.type === 'colour') return <Colour label={label} value={textOf(filter, param.key)} onInput={props.onChange} />;
  if (param.type === 'colours') return <ColourList label={label} value={textOf(filter, param.key).split(',')} max={param.max} onInput={(list) => props.onChange(list.join(','))} />;
  if (param.type === 'curve') return null;
  if (param.options.length <= 2 || (param.options.length === 3 && param.options.every((o) => o.label.length <= 8))) return <Segmented label={label} value={textOf(filter, param.key)} options={param.options} onChange={props.onChange} />;
  return <Select label={label} value={textOf(filter, param.key)} options={param.options} onChange={props.onChange} />;
}
