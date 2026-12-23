// The ready-made polygon backgrounds, drawn small in their own colours, group by group.
import { SectionHeader } from '@ofp/kit';
import { DEFAULT_POLYGONS, drawPolygons, polygonSvg, type PolygonOptions } from '../lib/polygons';
import { POLYGON_PRESETS, PRESET_GROUPS, type PolygonPreset } from '../lib/polygons/presets';
import { LazyPicture } from './LazyPicture';

/** A corner of the preset with cells and lines large enough to read at this size. */
function thumb(preset: PolygonPreset): string {
  const o: PolygonOptions = { ...DEFAULT_POLYGONS, ...preset.options };
  const small = { ...o, cell: o.cell * 0.85, lineWidth: Math.max(7, o.lineWidth * 1.6) };
  return polygonSvg(drawPolygons(small, 620, 480), small, 4);
}

export function PolygonGrid(props: { value: string; onPick: (preset: PolygonPreset) => void }) {
  return (
    <>
      {PRESET_GROUPS.map((g) => (
        <section key={g} class="pattern-group">
          <SectionHeader title={g} />
          <div class="pattern-grid poly-grid">
            {POLYGON_PRESETS.filter((p) => p.group === g).map((p) => (
              <button key={p.id} type="button" class={p.id === props.value ? 'pattern-thumb is-selected' : 'pattern-thumb'} title={p.label} aria-label={p.label} aria-pressed={p.id === props.value} onClick={() => props.onPick(p)}>
                <LazyPicture id={`polygon ${p.id}`} draw={() => thumb(p)} />
              </button>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
