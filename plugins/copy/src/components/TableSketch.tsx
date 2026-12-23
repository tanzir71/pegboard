// A small drawing of the table that will be built: its header, shading, alignment and padding, with the first rows and columns.
// Put it straight inside a Stage: it centres itself there and scales down to fit.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Align } from '../lib/tables';

const MAX_ROWS = 6;
const MAX_COLUMNS = 5;
/** The drawing uses 11 px text. Padding is scaled by the same amount, so the proportions are those of the real table. */
const DRAWN_TEXT = 11;
const MARGIN = 12;

export function TableSketch(props: { rows: ReadonlyArray<ReadonlyArray<string>>; aligns: ReadonlyArray<Align>; header: boolean; zebra: boolean; padding: number; fontSize: number }) {
  const { rows, aligns } = props;
  const columns = rows.length > 0 ? rows[0].length : 0;
  // One row or column is given up to say how many are not drawn.
  const shownRows = rows.length > MAX_ROWS ? MAX_ROWS - 1 : rows.length;
  const shownColumns = columns > MAX_COLUMNS ? MAX_COLUMNS - 1 : columns;
  const moreRows = rows.length - shownRows;
  const moreColumns = columns - shownColumns;
  const scale = DRAWN_TEXT / Math.max(1, props.fontSize);
  const padX = Math.min(20, Math.round(props.padding * scale));
  const padY = Math.min(8, Math.round((props.padding * scale * 2) / 3));
  const table = useRef<HTMLTableElement>(null);
  const [fit, setFit] = useState(1);
  // Shrink the drawing until the whole table shows. offsetWidth is the size before the transform, so this settles at once.
  useLayoutEffect(() => {
    const el = table.current;
    const stage = el?.parentElement;
    if (!el || !stage) return;
    setFit(Math.min(1, (stage.clientWidth - MARGIN * 2) / el.offsetWidth, (stage.clientHeight - MARGIN * 2) / el.offsetHeight));
  });
  return (
    <table ref={table} class="copy-table" style={{ '--cell-x': `${padX}px`, '--cell-y': `${padY}px`, transform: `translate(-50%, -50%) scale(${fit})` }}>
      <tbody>
        {rows.slice(0, shownRows).map((row, r) => {
          const head = props.header && r === 0;
          const body = props.header ? r - 1 : r;
          return (
            <tr key={r} class={head ? 'is-head' : props.zebra && body % 2 === 1 ? 'is-shaded' : ''}>
              {row.slice(0, shownColumns).map((cell, c) => (
                <td key={c} class={aligns[c] === 'right' ? 'is-right' : ''}>
                  {cell || '\u00a0'}
                </td>
              ))}
              {moreColumns > 0 && <td class="k-muted">{r === 0 ? `${moreColumns} more` : ''}</td>}
            </tr>
          );
        })}
        {moreRows > 0 && (
          <tr>
            <td colSpan={shownColumns + (moreColumns > 0 ? 1 : 0)} class="k-muted">
              {moreRows} more {moreRows === 1 ? 'row' : 'rows'}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
