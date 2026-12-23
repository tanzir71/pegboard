// The colours of a chart: a tested set, steps of one colour, or the person's own from layers, styles and variables.
import { useState } from 'preact/hooks';
import { Button, IconButton, Notice, Segmented, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { choiceColors, PALETTE_SETS, toLch, type ChartTheme, type ColorLink, type PaletteChoice } from '../lib/charts/color';
import { Colour } from './Colour';
import type { ColorSet } from '../tools/charts.main';

const KINDS: ReadonlyArray<Option<PaletteChoice['kind']>> = [
  { value: 'set', label: 'Sets' },
  { value: 'one', label: 'One colour' },
  { value: 'own', label: 'Your own' },
];
const MOST = 8;

export function PaletteStrip(props: { colors: ReadonlyArray<string> }) {
  return (
    <span class="chart-strip">
      {props.colors.slice(0, MOST).map((c, i) => (
        <i key={i} style={{ background: c }} />
      ))}
    </span>
  );
}

/** Up to eight colours of a folder that work as a palette: greys and near-whites go last, because series need a hue. */
function fromSet(set: ColorSet): PaletteChoice {
  const hues = set.colors.filter((c) => {
    const k = toLch(c.hex);
    return k.c > 0.04 && k.l < 0.93 && k.l > 0.2;
  });
  const list = (hues.length > 1 ? hues : set.colors).slice(0, MOST);
  const links: Record<string, ColorLink> = {};
  for (const c of list) links[c.hex] = { kind: set.from, id: c.id };
  return { kind: 'own', name: set.name, colors: list.map((c) => c.hex), links };
}

export function ChartPalette(props: { value: PaletteChoice; theme: ChartTheme; onChange: (value: PaletteChoice) => void }) {
  const { value, theme } = props;
  const toast = useToast();
  const [sets, setSets] = useState<ColorSet[] | null>(null);
  const [picked, setPicked] = useState(0);
  const own = value.kind === 'own' ? value : null;
  const at = own ? Math.min(picked, own.colors.length - 1) : 0;

  const setOwn = (colors: string[]) => own && props.onChange({ ...own, colors });
  const kind = (next: PaletteChoice['kind']) => {
    if (next === value.kind) return;
    const now = choiceColors(value, theme);
    if (next === 'set') props.onChange({ kind: 'set', id: PALETTE_SETS[0].id });
    else if (next === 'one') props.onChange({ kind: 'one', color: now[0] });
    else props.onChange({ kind: 'own', name: 'Your colours', colors: now.slice(0, 5) });
  };
  const fromSelection = () => {
    client.call('charts.palette').then(
      (colors) => {
        props.onChange({ kind: 'own', name: 'From selection', colors: colors.slice(0, MOST) });
        toast(colors.length > MOST ? `Using the first ${MOST} of ${colors.length} colours` : `Using ${pluralize(colors.length, 'colour')} from the selection`);
      },
      (err: Error) => toast(err.message, true),
    );
  };
  const fromFile = () => {
    client.call('charts.colors').then(
      (list) => {
        setSets(list);
        if (list.length === 0) toast('This file has no colour styles or variables of its own.', true);
      },
      (err: Error) => toast(err.message, true),
    );
  };

  return (
    <>
      <Segmented value={value.kind} options={KINDS} onChange={kind} />
      {value.kind === 'set' && (
        <div class="chart-sets" role="radiogroup" aria-label="Colour set">
          {PALETTE_SETS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={value.id === p.id} class={value.id === p.id ? 'is-selected' : undefined} onClick={() => props.onChange({ kind: 'set', id: p.id })}>
              <PaletteStrip colors={p[theme]} />
              <span>{p.label}</span>
            </button>
          ))}
        </div>
      )}
      {value.kind === 'one' && (
        <div class="chart-pick">
          <Colour value={value.color} onChange={(color) => props.onChange({ kind: 'one', color })} />
          <PaletteStrip colors={choiceColors(value, theme)} />
        </div>
      )}
      {own && (
        <>
          <div class="chart-own">
            {own.colors.map((c, i) => (
              <button key={i} type="button" class={i === at ? 'is-selected' : undefined} style={{ background: c }} aria-label={`Colour ${i + 1}, ${c}`} title={c} onClick={() => setPicked(i)} />
            ))}
            {own.colors.length < MOST && (
              <IconButton
                icon="plus"
                size="s"
                label="Add a colour"
                onClick={() => {
                  setOwn(own.colors.concat([PALETTE_SETS[0][theme][own.colors.length % MOST]]));
                  setPicked(own.colors.length);
                }}
              />
            )}
          </div>
          <div class="chart-pick">
            <Colour key={at} value={own.colors[at]} onChange={(hex) => setOwn(own.colors.map((c, i) => (i === at ? hex : c)))} />
            <IconButton icon="arrow-left" size="s" label="Move earlier" disabled={at === 0} onClick={() => {
              const next = own.colors.slice();
              next.splice(at - 1, 0, next.splice(at, 1)[0]);
              setOwn(next);
              setPicked(at - 1);
            }} />
            <IconButton icon="trash" size="s" label="Remove colour" disabled={own.colors.length < 2} onClick={() => setOwn(own.colors.filter((_, i) => i !== at))} />
          </div>
          <div class="k-line">
            <Button size="s" icon="pipette" onClick={fromSelection}>
              From selection
            </Button>
            <Button size="s" icon="swatches" onClick={fromFile}>
              Styles and variables
            </Button>
          </div>
          {sets && sets.length > 0 && (
            <div class="chart-folders">
              {sets.slice(0, 40).map((set) => (
                <button key={set.from + set.name} type="button" class={own.name === set.name ? 'is-selected' : undefined} onClick={() => props.onChange(fromSet(set))}>
                  <PaletteStrip colors={(fromSet(set) as { colors: string[] }).colors} />
                  <span class="k-clip">{set.name}</span>
                  <span class="k-muted">{set.from === 'style' ? 'Styles' : 'Variables'}</span>
                </button>
              ))}
              {sets.length > 40 && <Notice>{`Showing 40 of ${sets.length} folders.`}</Notice>}
            </div>
          )}
        </>
      )}
    </>
  );
}
