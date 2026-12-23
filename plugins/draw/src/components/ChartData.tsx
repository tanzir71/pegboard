// The Data tab: the table, a box to paste or drop another one, which column is what, and made-up numbers.
import { useState } from 'preact/hooks';
import { Button, Chip, DropZone, IconButton, Notice, NumberField, PropertyRow, SectionHeader, Select, TextArea, readBytes, useToast } from '@ofp/kit';
import { openTable, pluralize, textToRows, toCsv } from '@ofp/shared';
import { isSample, randomTable, sampleFor } from '../lib/charts/samples';
import { columnColors, dropColumn, editTable, replaceTable, setRole, type ChartState } from '../lib/charts/state';
import { MAX_COLUMNS, MAX_ROWS, columnName, isNumeric, textToTable, toTable, type Table } from '../lib/charts/table';
import { typeOf, type Slot } from '../lib/charts/types';
import { ChartTable } from './ChartTable';

const ACCEPT = '.csv,.tsv,.txt,.md,.json,.xlsx,.xlsm,text/csv,text/plain,application/json';

export function ChartData(props: { state: ChartState; onChange: (state: ChartState) => void }) {
  const { state, onChange } = props;
  const { table, roles } = state;
  const type = typeOf(state.type);
  const toast = useToast();
  // The text while the box is open: null while it is closed.
  const [text, setText] = useState<string | null>(null);
  /** The table that the last sample, file or fill took the place of, unless that was a sample too. */
  const [before, setBefore] = useState<ChartState | null>(null);
  const [problem, setProblem] = useState('');
  const [sheets, setSheets] = useState<Array<{ name: string; rows: string[][] }>>([]);
  const [sheet, setSheet] = useState(0);
  const [range, setRange] = useState({ from: 10, to: 100 });
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 9999) + 1);

  const swap = (next: ChartState) => {
    setBefore(isSample(table) ? null : state);
    onChange(next);
  };
  const take = (next: Table, name: string, lost: { rows: number; columns: number }) => {
    if (next.rows.length === 0) throw new Error('There are no rows in this table.');
    swap(replaceTable(state, next));
    const cut = [lost.rows > 0 ? pluralize(lost.rows, 'row') : '', lost.columns > 0 ? pluralize(lost.columns, 'column') : ''].filter((t) => t !== '').join(' and ');
    toast(cut ? `Read ${name}, without the last ${cut}: a chart holds ${MAX_ROWS} rows and ${MAX_COLUMNS} columns` : `Read ${pluralize(next.rows.length, 'row')} from ${name}`);
  };
  const over = (rows: string[][]) => ({ rows: Math.max(0, rows.length - MAX_ROWS - 1), columns: Math.max(0, rows.reduce((m, r) => Math.max(m, r.length), 0) - MAX_COLUMNS) });
  const open = (file: File) =>
    readBytes(file).then(
      (bytes) => {
        try {
          const found = openTable(file.name, bytes, textToRows).filter((s) => s.rows.length > 0);
          if (found.length === 0) throw new Error('There are no rows in this file.');
          take(toTable(found[0].rows), found.length > 1 ? found[0].name : file.name, over(found[0].rows));
          setSheets(found.length > 1 ? found : []);
          setSheet(0);
          setText(null);
        } catch (err) {
          toast((err as Error).message, true);
        }
      },
      (err: Error) => toast(err.message, true),
    );
  const type_ = (value: string) => {
    setText(value);
    try {
      onChange(replaceTable(state, value.trim() === '' ? { head: ['', ''], rows: [] } : textToTable(value)));
      setProblem('');
      setSheets([]);
    } catch (err) {
      setProblem((err as Error).message);
    }
  };

  const options = (slot: Slot) => {
    const list = table.head.map((_, j) => j).filter((j) => !slot.numeric || isNumeric(table, j) || (roles[slot.id] || []).indexOf(j) !== -1);
    return (slot.optional || list.length === 0 ? [{ value: '', label: list.length === 0 && !slot.optional ? 'No column of numbers' : 'None' }] : []).concat(list.map((j) => ({ value: String(j), label: columnName(table, j) })));
  };

  return (
    <div
      class="k-stack"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const file = e.dataTransfer && e.dataTransfer.files[0];
        if (!file) return;
        e.preventDefault();
        open(file);
      }}
    >
      <SectionHeader title={pluralize(table.rows.length, 'row')}>
        {before && (
          <IconButton
            icon="undo"
            size="s"
            label="Bring back the table from before"
            onClick={() => {
              onChange({ ...state, table: before.table, roles: before.type === state.type ? before.roles : replaceTable(state, before.table).roles });
              setBefore(null);
              setText(null);
            }}
          />
        )}
        <Button
          size="s"
          variant="quiet"
          title={`Sample data for ${type.label.toLowerCase()}`}
          onClick={() => {
            swap(replaceTable(state, sampleFor(state.type)));
            setText(null);
            setSheets([]);
          }}
        >
          Sample
        </Button>
        <Button
          size="s"
          variant="quiet"
          icon={text === null ? 'file-text' : 'table'}
          onClick={() => {
            setText(text === null ? toCsv([table.head].concat(table.rows)) : null);
            setProblem('');
          }}
        >
          {text === null ? 'Paste or import' : 'Table'}
        </Button>
      </SectionHeader>

      {sheets.length > 1 && (
        <Select
          label="Sheet"
          value={String(sheet)}
          options={sheets.map((s, i) => ({ value: String(i), label: s.name }))}
          onChange={(raw) => {
            const at = parseInt(raw, 10);
            try {
              take(toTable(sheets[at].rows), sheets[at].name, over(sheets[at].rows));
              setSheet(at);
            } catch (err) {
              toast((err as Error).message, true);
            }
          }}
        />
      )}

      {text !== null ? (
        <>
          <TextArea value={text} onInput={type_} rows={8} mono placeholder={'Month,Revenue,Costs\nJul,42,30\nAug,48,31'} />
          {problem && <Notice kind="warn">{problem}</Notice>}
          <DropZone accept={ACCEPT} title="Drop a CSV, Excel or JSON file" hint="Or paste cells, CSV, a Markdown table or JSON above." onFiles={(files) => open(files[0])} />
        </>
      ) : (
        <ChartTable
          table={table}
          colors={columnColors(state)}
          onEdit={(next) => onChange(editTable(state, next))}
          onReplace={(next) => swap(replaceTable(state, next))}
          onDropColumn={(j) => swap(dropColumn(state, j))}
        />
      )}

      <div class="draw-props">
        <SectionHeader title="Columns" />
        {type.slots.map((slot) =>
          slot.many ? (
            <PropertyRow key={slot.id} label={slot.label}>
              <div class="k-chips chart-chips">
                {table.head
                  .map((_, j) => j)
                  .filter((j) => isNumeric(table, j) || (roles[slot.id] || []).indexOf(j) !== -1)
                  .map((j) => {
                    const list = roles[slot.id] || [];
                    const on = list.indexOf(j) !== -1;
                    return (
                      <Chip key={j} selected={on} title={on ? 'Leave this column out' : 'Draw this column'} onClick={() => onChange(setRole(state, slot.id, on ? list.filter((k) => k !== j) : list.concat([j])))}>
                        <span class="k-clip">{columnName(table, j)}</span>
                      </Chip>
                    );
                  })}
              </div>
            </PropertyRow>
          ) : (
            <Select
              key={slot.id}
              label={slot.label}
              value={String((roles[slot.id] || [])[0] ?? '')}
              options={options(slot)}
              onChange={(raw) => onChange(setRole(state, slot.id, raw === '' ? [] : [parseInt(raw, 10)]))}
            />
          ),
        )}
      </div>

      <div class="draw-props">
        <PropertyRow label="Random from">
          <NumberField value={range.from} onInput={(from) => setRange({ ...range, from })} />
          <span class="k-muted">to</span>
          <NumberField value={range.to} onInput={(to) => setRange({ ...range, to })} />
          <Button
            size="s"
            icon="dice"
            title="Fill the columns of numbers. Labels stay."
            onClick={() => {
              const next = randomTable(table, state.type, roles, range.from, range.to, seed);
              setSeed(seed + 1);
              swap(table.rows.length > 0 ? { ...state, table: next } : replaceTable(state, next));
              setText(null);
            }}
          >
            Fill
          </Button>
        </PropertyRow>
      </div>
    </div>
  );
}
