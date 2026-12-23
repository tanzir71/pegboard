// The sheet Variants will build, in miniature: the same tables and labels, with the variants themselves drawn in.
import { withValues } from '../lib/drawing';
import type { SnapNode, SnapVariable } from '../lib/snapshot';
import { inMode } from '../lib/specSheet';
import { SHEET_COLOURS, cellTheme, cellValues, type SheetPlan, type SheetTheme, type VariantItem, type VariantSet } from '../lib/variants';
import { LayerSketch } from './LayerSketch';

const HEIGHT = 244;
/** Inside width of the panel less the padding of the sheet. */
const WIDTH = 310;
const LABELS = 56;
const MAX_COLUMNS = 8;
/** Cells drawn. The canvas gets them all. */
const MAX_CELLS = 160;

export interface Drawings {
  nodes: Map<string, SnapNode>;
  variables: ReadonlyArray<SnapVariable>;
}

/** The drawing of a variant with a cell's values set on it, as far as a drawing can show them. */
function dressed(set: VariantSet, drawing: SnapNode, values: Record<string, string>, variables: ReadonlyArray<SnapVariable>): SnapNode {
  const shown: Record<string, string | boolean> = {};
  const modes: string[] = [];
  for (const p of set.props) {
    const value = values[p.name];
    if (value === undefined) continue;
    if (p.kind === 'mode') modes.push((p.modes || [])[p.values.indexOf(value)]);
    else if (p.kind === 'boolean') shown[p.name] = value === p.values[0];
    else if (p.kind === 'text') shown[p.name] = value;
  }
  const plain = withValues(drawing, shown);
  return modes.length > 0 ? inMode(plain, variables, modes) : plain;
}

export function SheetStage(props: { set: VariantSet; plan: SheetPlan; drawings: Drawings; theme: SheetTheme; labels: 'value' | 'name'; gap: number; padding: number }) {
  const { set, plan } = props;
  const byId = new Map(set.items.map((item): [string, VariantItem] => [item.id, item]));
  const widest = set.items.reduce((max, item) => Math.max(max, item.width), 1);
  const tallest = set.items.reduce((max, item) => Math.max(max, item.height), 1);
  const columns = plan.columns.slice(0, MAX_COLUMNS);
  const room = (WIDTH - (plan.rowProp ? LABELS : 0)) / columns.length;
  // Spacing is drawn at the scale of the variants, but never so large that they vanish.
  const scale = Math.min(1, (room - 4) / (widest + props.padding * 2 + props.gap), 120 / (tallest + props.padding * 2));
  const real = Math.max(scale, Math.min(1, (room * 0.6) / widest, 70 / tallest));
  const gap = Math.max(2, Math.min(room * 0.15, props.gap * scale));
  const pad = Math.max(2, Math.min(room * 0.2, props.padding * scale));
  const ground = SHEET_COLOURS[props.theme];
  const named = (prop: string | null, value: string) => (props.labels === 'name' ? `${prop}: ${value}` : value);
  let left = MAX_CELLS;
  const rowsShown = Math.max(1, Math.floor(MAX_CELLS / columns.length));
  const hidden: string[] = [];
  const more = (n: number, one: string, many: string) => {
    if (n > 0) hidden.push(`${n} more ${n === 1 ? one : many}`);
  };
  more(plan.columns.length - columns.length, 'column', 'columns');
  const groups = plan.groups.filter(() => {
    const show = left > 0;
    left -= Math.min(rowsShown, plan.rows.length) * columns.length;
    return show;
  });
  more(plan.rows.length - rowsShown, 'row', 'rows');
  more(plan.groups.length - groups.length, 'table', 'tables');

  return (
    <div class="handoff-paper">
      <div style={{ maxHeight: `${HEIGHT}px`, background: ground.background }}>
        <div class="handoff-sheet" style={{ '--sheet-text': ground.text, '--sheet-muted': ground.muted, '--sheet-line': ground.line }}>
          {groups.map((group, g) => (
            <div key={`${g}${group.heading}`} class="handoff-table" style={{ gap: `${gap}px`, gridTemplateColumns: `${plan.rowProp ? `${LABELS - gap}px ` : ''}repeat(${columns.length}, minmax(0, 1fr))` }}>
              {group.heading !== '' && <span class="handoff-table-title">{group.heading}</span>}
              {plan.columnProp && plan.rowProp && <span />}
              {plan.columnProp &&
                columns.map((c) => (
                  <span key={c} class="handoff-axis" title={`${plan.columnProp}: ${c}`}>
                    {named(plan.columnProp, c)}
                  </span>
                ))}
              {group.cells.slice(0, rowsShown).map((row, r) => [
                plan.rowProp && (
                  <span key={`r${r}`} class="handoff-axis is-row" title={`${plan.rowProp}: ${plan.rows[r]}`}>
                    {named(plan.rowProp, plan.rows[r])}
                  </span>
                ),
                ...row.slice(0, columns.length).map((id, c) => {
                  const item = id === null ? undefined : byId.get(id);
                  const height = `${Math.round(tallest * real + pad * 2)}px`;
                  if (!item) return <span key={`${r}-${c}`} class="handoff-cell is-empty" title="No such variant" style={{ height }} />;
                  const values = cellValues(set, plan, group, r, c);
                  const plain = props.drawings.nodes.get(item.id);
                  const drawing = plain && dressed(set, plain, values, props.drawings.variables);
                  return (
                    <span key={`${r}-${c}`} class="handoff-cell" title={item.name} style={{ height, background: SHEET_COLOURS[cellTheme(set, values, props.theme)].cell }}>
                      <span class={drawing ? 'handoff-copy' : 'handoff-copy is-block'} style={{ width: `${(drawing || item).width * real}px`, height: `${(drawing || item).height * real}px` }}>
                        {drawing && <LayerSketch root={drawing} scale={real} limit={80} />}
                      </span>
                    </span>
                  );
                }),
              ])}
            </div>
          ))}
          {hidden.length > 0 && <span class="handoff-axis">And {hidden.join(', ')}</span>}
        </div>
      </div>
    </div>
  );
}
