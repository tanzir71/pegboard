// One effect of the stack. Closed it is one line: grip, eye, name, its main slider. Open it shows every setting it has.
import { Icon, IconButton, Select, Slider } from '@ofp/kit';
import { BLEND_MODES, mixOf, numberOf, paramsOf, specOf, textOf, withMix, type BlendMode, type Filter, type ParamValue } from '../lib/filters';
import { Control } from './Control';
import { CurveEditor } from './CurveEditor';

export function EffectRow(props: {
  filter: Filter;
  open: boolean;
  lifted: boolean;
  tones: ArrayLike<number> | null;
  onToggle: () => void;
  /** `setting` names what moved, so a whole drag of one slider counts as one change. */
  onChange: (next: Filter, setting: string) => void;
  onRemove: () => void;
  onGrip: (e: PointerEvent) => void;
  onStep: (delta: number) => void;
}) {
  const { filter, open } = props;
  const spec = specOf(filter.kind);
  const params = paramsOf(filter);
  const curves = params.filter((p) => p.type === 'curve');
  const lead = params.filter((p) => p.type === 'range' && p.key !== 'seed')[0];
  const mix = mixOf(filter);
  const set = (key: string) => (value: ParamValue) => props.onChange({ ...filter, values: { ...filter.values, [key]: value } }, key);
  return (
    <div class={`image-filter${filter.on ? '' : ' is-off'}${open ? ' is-open' : ''}${props.lifted ? ' is-lifted' : ''}`} data-id={filter.id}>
      <div class="image-filter-head">
        <button
          type="button"
          class="image-filter-grip"
          aria-label={`Move ${spec.label}. Arrow keys work too`}
          title="Drag to change the order"
          onPointerDown={props.onGrip}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            props.onStep(e.key === 'ArrowUp' ? -1 : 1);
          }}
        >
          <Icon name="grip" size={12} />
        </button>
        <IconButton size="s" icon={filter.on ? 'eye' : 'eye-off'} label={filter.on ? `Turn ${spec.label} off` : `Turn ${spec.label} on`} onClick={() => props.onChange({ ...filter, on: !filter.on }, 'on')} />
        <button type="button" class="image-filter-name" aria-expanded={open} title={spec.label} onClick={props.onToggle}>
          {spec.label}
        </button>
        {!open && lead && lead.type === 'range' && (
          <span class="image-filter-lead" title={lead.label}>
            <Slider value={numberOf(filter, lead.key)} min={lead.min} max={lead.max} step={lead.step} suffix={lead.suffix} onInput={set(lead.key)} />
          </span>
        )}
        <IconButton size="s" icon={open ? 'chevron-up' : 'chevron-down'} label={open ? `Close ${spec.label}` : `All settings of ${spec.label}`} onClick={props.onToggle} />
        <IconButton size="s" icon="x" label={`Remove ${spec.label}`} onClick={props.onRemove} />
      </div>
      {open && (
        <div class="image-filter-more">
          {curves.length > 0 && <CurveEditor channels={curves} value={(key) => textOf(filter, key)} onInput={(key, value) => set(key)(value)} tones={props.tones} />}
          {params.map((param) => (
            <Control key={param.key} filter={filter} param={param} onChange={set(param.key)} />
          ))}
          <Select label="Blend" value={mix.blend} options={BLEND_MODES} onChange={(blend: BlendMode) => props.onChange(withMix(filter, { blend }), 'blend')} />
          <Slider label="Opacity" value={mix.opacity} min={0} max={100} suffix="%" onInput={(opacity) => props.onChange(withMix(filter, { opacity }), 'opacity')} />
        </div>
      )}
    </div>
  );
}
