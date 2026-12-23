// The numbers behind a chart as a small spreadsheet: type in a cell, move with Enter and the arrow keys, or paste a
// block of cells from another table straight into it.
import { useRef, useState } from 'preact/hooks';
import { Button, IconButton } from '@ofp/kit';
import { MAX_COLUMNS, MAX_ROWS, addColumn, addRow, columnCells, isNumeric, pasteCells, pastedCells, removeRow, setCell, setHead, swapTable, toTable, type Table } from '../lib/charts/table';

/** Columns beside the first that fit the panel. The arrows bring on the rest. */
const WIDE = 4;
/** Rows drawn at first, and added each time more are asked for. */
const TALL = 60;

const ends = (t: Table, column: number): boolean => isNumeric(t, column) || (column > 0 && columnCells(t, column).every((c) => c.trim() === ''));

export function ChartTable(props: {
  table: Table;
  /** Colour of the series that a column draws, by column. */
  colors: Record<number, string>;
  /** The same table with changes. */
  onEdit: (table: Table) => void;
  /** Another table altogether. */
  onReplace: (table: Table) => void;
  onDropColumn: (column: number) => void;
}) {
  const { table } = props;
  const root = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState(0);
  const [shown, setShown] = useState(TALL);
  const rest = table.head.length - 1;
  const start = Math.max(0, Math.min(from, rest - WIDE));
  const columns = [0].concat(table.head.slice(1 + start, 1 + start + WIDE).map((_, j) => 1 + start + j)).filter((j) => j < table.head.length);
  const flush = columns.map((j) => ends(table, j));
  const named = table.head.some((h) => h.trim() !== '');

  const go = (row: number, column: number) => {
    // The row may only appear with the next render.
    requestAnimationFrame(() => {
      const cell = root.current && root.current.querySelector<HTMLInputElement>(`[data-cell="${row}:${column}"]`);
      if (!cell) return;
      cell.focus();
      cell.select();
    });
  };
  const onKey = (row: number, column: number) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (e.key === 'Enter' && row === table.rows.length - 1 && row + 1 < MAX_ROWS) {
        setShown(Math.max(shown, row + 2));
        props.onEdit(addRow(table));
      }
      go(row + 1, column);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      go(row - 1, column);
    }
  };
  const onPaste = (row: number, column: number) => (e: ClipboardEvent) => {
    const cells = pastedCells(e.clipboardData ? e.clipboardData.getData('text/plain') : '');
    if (!cells) return;
    e.preventDefault();
    // Pasted at the top left corner, a table takes the place of this one.
    if (row === -1 && column === 0 && cells.length > 1) props.onReplace(toTable(cells.map((r) => r.slice(0, MAX_COLUMNS))));
    else props.onEdit(pasteCells(table, row, column, cells));
  };
  const cell = (row: number, column: number, at: number, text: string, onInput: (v: string) => void) => (
    <input
      type="text"
      data-cell={`${row}:${column}`}
      class={flush[at] ? 'is-number' : undefined}
      value={text}
      placeholder={row === -1 ? (column === 0 ? 'Labels' : 'Name') : undefined}
      title={text.length > 8 ? text : undefined}
      spellcheck={false}
      aria-label={row === -1 ? `Heading of column ${column + 1}` : `Row ${row + 1}, ${table.head[column] || `column ${column + 1}`}`}
      onInput={(e) => onInput((e.currentTarget as HTMLInputElement).value)}
      onKeyDown={onKey(row, column)}
      onPaste={onPaste(row, column)}
    />
  );
  const swapHead = () => props.onReplace(named ? toTable([table.head].concat(table.rows), false) : { head: table.rows[0], rows: table.rows.slice(1) });

  return (
    <>
      <div ref={root} class="chart-table" style={{ '--n': String(columns.length - 1) }}>
        <div class="chart-row is-head">
          {columns.map((j, at) => (
            <span key={j} class="chart-head" style={props.colors[j] ? { '--c': props.colors[j] } : undefined}>
              {cell(-1, j, at, table.head[j], (v) => props.onEdit(setHead(table, j, v)))}
              {table.head.length > 1 && <IconButton icon="x" size="s" label={`Remove ${table.head[j].trim() || `column ${j + 1}`}`} onClick={() => props.onDropColumn(j)} />}
            </span>
          ))}
          <span />
        </div>
        {table.rows.slice(0, shown).map((r, i) => (
          <div key={i} class="chart-row">
            {columns.map((j, at) => (
              <span key={j}>{cell(i, j, at, r[j], (v) => props.onEdit(setCell(table, i, j, v)))}</span>
            ))}
            <IconButton icon="x" size="s" label={`Remove row ${i + 1}`} onClick={() => props.onEdit(removeRow(table, i))} />
          </div>
        ))}
      </div>
      <div class="chart-tools">
        <Button
          size="s"
          variant="quiet"
          icon="plus"
          disabled={table.rows.length >= MAX_ROWS}
          onClick={() => {
            setShown(Math.max(shown, table.rows.length + 1));
            props.onEdit(addRow(table));
            go(table.rows.length, 0);
          }}
        >
          Row
        </Button>
        <Button
          size="s"
          variant="quiet"
          icon="plus"
          disabled={table.head.length >= MAX_COLUMNS}
          onClick={() => {
            setFrom(table.head.length);
            props.onEdit(addColumn(table));
            go(-1, table.head.length);
          }}
        >
          Column
        </Button>
        {table.rows.length > shown && (
          <Button size="s" variant="quiet" onClick={() => setShown(shown + TALL)}>
            {`Show more of ${table.rows.length} rows`}
          </Button>
        )}
        <span class="k-grow" />
        {rest > WIDE && (
          <>
            <IconButton icon="chevron-left" size="s" label="Earlier columns" disabled={start === 0} onClick={() => setFrom(Math.max(0, start - WIDE))} />
            <span class="k-data">{`${start + 2}–${start + 1 + WIDE} of ${table.head.length}`}</span>
            <IconButton icon="chevron-right" size="s" label="Later columns" disabled={start + WIDE >= rest} onClick={() => setFrom(start + WIDE)} />
          </>
        )}
        <IconButton icon="heading" size="s" active={named} disabled={!named && table.rows.length < 2} label={named ? 'Make the headings a row of data' : 'Use the first row as headings'} onClick={swapHead} />
        <IconButton icon="arrow-left-right" size="s" disabled={table.rows.length === 0 || table.rows.length >= MAX_COLUMNS} label="Swap rows and columns" onClick={() => props.onReplace(swapTable(table))} />
      </div>
    </>
  );
}
