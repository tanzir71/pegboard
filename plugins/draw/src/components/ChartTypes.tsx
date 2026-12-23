// The chart types as small drawings, group by group. The kit's tiles, with the full name on hover and for screen readers
// where only a short one fits on the tile.
import { SectionHeader } from '@ofp/kit';
import { CHART_TYPES, GROUPS, type ChartId } from '../lib/charts/types';
import { ChartGlyph } from './chartGlyphs';

export function ChartTypes(props: { value: ChartId; onPick: (type: ChartId) => void }) {
  return (
    <>
      {GROUPS.map((g) => (
        <div key={g.id} class="chart-group">
          <SectionHeader title={g.label} />
          <div class="k-tiles" role="radiogroup" aria-label={g.label} style={{ '--cols': '4' }}>
            {CHART_TYPES.filter((t) => t.group === g.id).map((t) => (
              <button key={t.id} type="button" role="radio" title={t.label} aria-label={t.label} aria-checked={t.id === props.value} class={t.id === props.value ? 'k-tilebtn is-selected' : 'k-tilebtn'} onClick={() => props.onPick(t.id)}>
                <ChartGlyph type={t.id} />
                <span class="k-clip">{t.short || t.label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
