// The sheet Variants will build, in miniature: labelled rows and columns, one block per variant at its relative size.
import { Stage } from '@ofp/kit';
import type { SheetPlan, VariantItem } from '../lib/variants';

const HEIGHT = 244;
const PAD = 12;
const LINE = 16;
const GAP = 3;
const MAX_COLUMNS = 8;
const MIN_CELL = 12;
const MAX_CELL = 34;

/** How many tables and rows fit in a height, and how tall a cell can be. */
function fit(plan: SheetPlan, room: number): { groups: number; rows: number; cell: number } {
  const headings = plan.groups.some((g) => g.heading !== '');
  const head = (headings ? LINE : 0) + (plan.columnProp ? LINE : 0);
  let groups = Math.max(1, Math.min(plan.groups.length, 3));
  const cellFor = (n: number, rows: number) => (room - (n - 1) * 8 - n * head) / (n * rows) - GAP;
  while (groups > 1 && cellFor(groups, plan.rows.length) < MIN_CELL) groups--;
  let rows = plan.rows.length;
  while (rows > 1 && cellFor(groups, rows) < MIN_CELL) rows--;
  return { groups, rows, cell: Math.min(MAX_CELL, Math.max(MIN_CELL, cellFor(groups, rows))) };
}

export function SheetStage(props: { plan: SheetPlan; items: ReadonlyArray<VariantItem> }) {
  const { plan } = props;
  const room = HEIGHT - PAD * 2;
  const whole = fit(plan, room);
  const cut = whole.groups < plan.groups.length || whole.rows < plan.rows.length || plan.columns.length > MAX_COLUMNS;
  // When something is left out, a line at the bottom says what.
  const { groups, rows, cell } = cut ? fit(plan, room - LINE - 5) : whole;
  const byId = new Map(props.items.map((item): [string, VariantItem] => [item.id, item]));
  const widest = props.items.reduce((max, item) => Math.max(max, item.width), 1);
  const tallest = props.items.reduce((max, item) => Math.max(max, item.height), 1);
  const columns = plan.columns.slice(0, MAX_COLUMNS);
  const template = `${plan.rowProp ? 'minmax(0, 52px) ' : ''}repeat(${columns.length}, minmax(0, 1fr))`;
  const hidden: string[] = [];
  if (plan.groups.length > groups) hidden.push(`${plan.groups.length - groups} more ${plan.groups.length - groups === 1 ? 'table' : 'tables'}`);
  if (plan.rows.length > rows) hidden.push(`${plan.rows.length - rows} more ${plan.rows.length - rows === 1 ? 'row' : 'rows'}`);
  if (plan.columns.length > columns.length) hidden.push(`${plan.columns.length - columns.length} more ${plan.columns.length - columns.length === 1 ? 'column' : 'columns'}`);

  return (
    <Stage height={HEIGHT}>
      <div class="handoff-sheet">
        {plan.groups.slice(0, groups).map((group) => (
          <div key={group.heading} class="handoff-table" style={{ gridTemplateColumns: template }}>
            {group.heading !== '' && <span class="handoff-table-title">{group.heading}</span>}
            {plan.columnProp && plan.rowProp && <span />}
            {plan.columnProp &&
              columns.map((c) => (
                <span key={c} class="handoff-axis" title={`${plan.columnProp}: ${c}`}>
                  {c}
                </span>
              ))}
            {group.cells.slice(0, rows).map((row, r) => [
              plan.rowProp && (
                <span key={`r${r}`} class="handoff-axis is-row" title={`${plan.rowProp}: ${plan.rows[r]}`}>
                  {plan.rows[r]}
                </span>
              ),
              ...row.slice(0, columns.length).map((id, c) => {
                const item = id === null ? undefined : byId.get(id);
                return (
                  <span key={`${r}-${c}`} class={item ? 'handoff-cell' : 'handoff-cell is-empty'} title={item ? item.name : 'No such variant'} style={{ height: `${cell}px` }}>
                    {item && <i style={{ width: `${Math.max(8, (item.width / widest) * 78)}%`, height: `${Math.max(16, (item.height / tallest) * 66)}%` }} />}
                  </span>
                );
              }),
            ])}
          </div>
        ))}
        {hidden.length > 0 && <span class="handoff-axis">And {hidden.join(', ')}</span>}
      </div>
    </Stage>
  );
}
