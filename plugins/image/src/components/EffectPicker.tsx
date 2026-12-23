// Every effect as a small picture of the person's own image, found by group or by typing.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Body, Button, Empty, SearchField } from '@ofp/kit';
import { FILTER_SPECS, GROUPS, applyStack, createFilter, type FilterGroup, type FilterKind, type ParamValue } from '../lib/filters';
import { matches } from '../lib/recipe';
import { paint } from './canvas';
import { PresetTile, Thumb } from './PresetPicker';

/** How large sizes in px are drawn on a thumbnail. True to scale, dots and lines would turn to plain grey, while waves and blurs would swallow it. */
const ZOOM: Partial<Record<FilterGroup, number>> = { Distort: 0.22, Blur: 0.2, Light: 0.2, Mosaic: 0.42, Texture: 0.4 };
/** Effects that start out gentle are drawn stronger here: at this size nobody could tell them apart otherwise. */
const DRAWN: Partial<Record<FilterKind, Record<string, ParamValue>>> = {
  brightness: { amount: 45 },
  contrast: { amount: 60 },
  saturation: { amount: 100 },
  hue: { degrees: 120 },
  exposure: { stops: 1.2 },
  temperature: { amount: 90 },
  gamma: { gamma: 2.2 },
  vignette: { amount: 90 },
};
const SHORT: Partial<Record<FilterKind, string>> = { tone: 'Shadows, lights', aberration: 'Colour fringe' };

export function EffectPicker(props: { image: ImageData; imageKey: string; onPick: (kind: FilterKind) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const [group, setGroup] = useState<FilterGroup | ''>('');
  const box = useRef<HTMLDivElement>(null);
  const query = text.trim();
  const found = FILTER_SPECS.filter((spec) => (query ? matches(query, spec) : !group || spec.group === group));
  const heads = GROUPS.filter((name) => found.some((spec) => spec.group === name));

  useEffect(() => {
    const input = box.current && box.current.querySelector('input');
    if (input) input.focus();
  }, []);

  return (
    <>
      <div
        ref={box}
        class="image-effects-bar"
        onKeyDown={(e) => {
          if (e.key === 'Escape') props.onClose();
        }}
      >
        <div class="image-effects-search">
          <SearchField value={text} placeholder={`Search ${FILTER_SPECS.length} effects`} onInput={setText} onEnter={() => found[0] && query && props.onPick(found[0].kind)} />
          <Button size="s" variant="quiet" onClick={props.onClose}>
            Cancel
          </Button>
        </div>
        <div class="image-presets-groups is-wrapped" role="tablist" aria-label="Kinds of effects">
          {(['', ...GROUPS] as Array<FilterGroup | ''>).map((name) => (
            <button key={name} type="button" role="tab" aria-selected={!query && name === group} class={!query && name === group ? 'is-selected' : undefined} onClick={() => [setGroup(name), setText('')]}>
              {name || 'All'}
            </button>
          ))}
        </div>
      </div>
      <Body>
        {found.length === 0 && (
          <Empty icon="search" title={`No effect is called “${query}”`}>
            <Button size="s" onClick={() => setText('')}>
              Show all effects
            </Button>
          </Empty>
        )}
        <div class="image-effects">
          {heads.map((name) => (
            <div key={name}>
              {(heads.length > 1 || query !== '') && <div class="image-presets-head">{name}</div>}
              <div class="image-presets-grid">
                {found
                  .filter((spec) => spec.group === name)
                  .map((spec) => (
                    <PresetTile key={spec.kind} label={SHORT[spec.kind] || spec.label} title={spec.label} onClick={() => props.onPick(spec.kind)}>
                      <Thumb
                        cache
                        watch={`effect ${spec.kind} ${props.imageKey}`}
                        draw={(canvas) => {
                          const { data, width, height } = props.image;
                          const created = createFilter(spec.kind, 1);
                          paint(canvas, applyStack(data, width, height, [{ ...created, values: { ...created.values, ...DRAWN[spec.kind] } }], ZOOM[spec.group] || 0.5), width, height);
                        }}
                      />
                    </PresetTile>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </Body>
    </>
  );
}
