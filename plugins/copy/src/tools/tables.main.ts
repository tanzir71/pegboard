// Tables, sandbox side: build an auto-layout table from rows of text, and read one back.
// Structure: Table (vertical) > Row (horizontal) > Cell (fixed width) > Text, with 1 px rule layers between rows and cells.
// Rows and cells are marked with plugin data so "Table to CSV" recognises a table this tool made, even after edits.
import { emit, pause, placeOnPage, solidPaint, walk } from '@ofp/sandbox';
import { checkTable, columnAlignments, columnWidths } from '../lib/tables';

const TABLE_KEY = 'pegboard-copy.table';
const ROW_KEY = 'pegboard-copy.row';
const CELL_KEY = 'pegboard-copy.cell';

// The table is the user's content on the canvas. These are plain defaults they can restyle.
const INK = { r: 0.071, g: 0.094, b: 0.122 };
const RULE = { r: 0.847, g: 0.867, b: 0.89 };
const HEAD = { r: 0.945, g: 0.953, b: 0.961 };
const ZEBRA = { r: 0.973, g: 0.976, b: 0.98 };
const WHITE = { r: 1, g: 1, b: 1 };

export interface TableOptions {
  rows: string[][];
  header: boolean;
  zebra: boolean;
  /** Space inside each cell, left and right. Top and bottom use two thirds of it. */
  padding: number;
  fontSize: number;
  /** The widest a column may get. Longer text wraps. */
  maxWidth: number;
}

export interface TableCreated {
  id: string;
  rows: number;
  columns: number;
  /** Columns that hit the width cap, so their text wraps. */
  capped: number;
}

export interface TableRead {
  name: string;
  rows: string[][];
  header: boolean;
}

/** A 1 px line between rows or cells. It stretches across its parent, so it follows when text wraps and a row grows. */
function addRule(parent: FrameNode): void {
  const line = figma.createRectangle();
  line.name = 'Rule';
  line.resize(1, 1);
  line.fills = [solidPaint(RULE)];
  parent.appendChild(line);
  line.layoutAlign = 'STRETCH';
  // Locked so a click on the table lands on a cell, not on a hairline.
  line.locked = true;
}

/** The table that holds this node, if this tool made one. */
function tableOf(node: SceneNode): FrameNode | null {
  let n: BaseNode | null = node;
  while (n && n.type !== 'PAGE' && n.type !== 'DOCUMENT') {
    if (n.type === 'FRAME' && n.getPluginData(TABLE_KEY) !== '') return n;
    n = n.parent;
  }
  return null;
}

export const tablesHandlers = {
  'tables.create': async (p: TableOptions): Promise<TableCreated> => {
    const check = checkTable(p.rows);
    if (check.problem) throw new Error(check.problem);
    const padX = Math.max(0, Math.round(p.padding));
    const padY = Math.max(0, Math.round((p.padding * 2) / 3));
    const fontSize = Math.max(6, Math.round(p.fontSize));
    const regular: FontName = { family: 'Inter', style: 'Regular' };
    const medium: FontName = { family: 'Inter', style: 'Medium' };
    await figma.loadFontAsync(regular);
    if (p.header) await figma.loadFontAsync(medium);

    const aligns = columnAlignments(p.rows, p.header);
    const table = figma.createFrame();
    table.name = 'Table';
    table.layoutMode = 'VERTICAL';
    table.primaryAxisSizingMode = 'AUTO';
    table.counterAxisSizingMode = 'AUTO';
    table.itemSpacing = 0;
    table.fills = [solidPaint(WHITE)];
    table.strokes = [solidPaint(RULE)];
    table.strokeWeight = 1;
    table.strokeAlign = 'OUTSIDE';
    table.clipsContent = false;
    table.setPluginData(TABLE_KEY, JSON.stringify({ version: 1, header: p.header }));

    // First pass: build everything with text at its natural width, and measure it.
    const cells: FrameNode[][] = [];
    const texts: TextNode[][] = [];
    const measured: number[][] = [];
    for (let r = 0; r < check.rows; r++) {
      const isHead = p.header && r === 0;
      if (r > 0) addRule(table);
      const row = figma.createFrame();
      row.name = isHead ? 'Header' : `Row ${p.header ? r : r + 1}`;
      row.layoutMode = 'HORIZONTAL';
      row.primaryAxisSizingMode = 'AUTO';
      row.counterAxisSizingMode = 'AUTO';
      row.itemSpacing = 0;
      const body = p.header ? r - 1 : r;
      row.fills = isHead ? [solidPaint(HEAD)] : p.zebra && body % 2 === 1 ? [solidPaint(ZEBRA)] : [];
      row.setPluginData(ROW_KEY, '1');
      table.appendChild(row);

      cells.push([]);
      texts.push([]);
      measured.push([]);
      for (let c = 0; c < check.columns; c++) {
        if (c > 0) addRule(row);
        const cell = figma.createFrame();
        cell.name = `Cell ${c + 1}`;
        cell.layoutMode = 'HORIZONTAL';
        cell.primaryAxisSizingMode = 'AUTO';
        cell.counterAxisSizingMode = 'AUTO';
        cell.paddingLeft = padX;
        cell.paddingRight = padX;
        cell.paddingTop = padY;
        cell.paddingBottom = padY;
        cell.primaryAxisAlignItems = aligns[c] === 'right' ? 'MAX' : 'MIN';
        cell.fills = [];
        cell.setPluginData(CELL_KEY, '1');

        const text = figma.createText();
        text.fontName = isHead ? medium : regular;
        text.fontSize = fontSize;
        text.fills = [solidPaint(INK)];
        text.characters = p.rows[r][c] || '';
        text.textAlignHorizontal = aligns[c] === 'right' ? 'RIGHT' : 'LEFT';
        cell.appendChild(text);
        row.appendChild(cell);

        cells[r].push(cell);
        texts[r].push(text);
        measured[r].push(text.width);
      }
      if (r % 10 === 9) {
        emit('tables.progress', { done: r + 1, total: check.rows * 2 });
        await pause();
      }
    }

    // Second pass: give every column one width. Text fills its cell and wraps when the column hit the cap.
    const widths = columnWidths(measured, padX, Math.max(48, Math.round(p.maxWidth)));
    let capped = 0;
    for (let c = 0; c < check.columns; c++) {
      let widest = 0;
      for (let r = 0; r < check.rows; r++) widest = Math.max(widest, measured[r][c]);
      if (widest + padX * 2 > widths[c] + 0.5) capped++;
    }
    for (let r = 0; r < check.rows; r++) {
      for (let c = 0; c < check.columns; c++) {
        const cell = cells[r][c];
        const text = texts[r][c];
        cell.primaryAxisSizingMode = 'FIXED';
        cell.resize(widths[c], cell.height);
        text.textAutoResize = 'HEIGHT';
        text.layoutGrow = 1;
      }
      if (r % 10 === 9) {
        emit('tables.progress', { done: check.rows + r + 1, total: check.rows * 2 });
        await pause();
      }
    }

    placeOnPage(table);
    figma.currentPage.selection = [table];
    figma.commitUndo();
    return { id: table.id, rows: check.rows, columns: check.columns, capped };
  },

  /** The selected table as rows of text, or null when the selection is not a table made by this tool. */
  'tables.read': async (): Promise<TableRead | null> => {
    const selection = figma.currentPage.selection;
    if (selection.length !== 1) return null;
    const table = tableOf(selection[0]);
    if (!table) return null;
    let header = false;
    try {
      header = JSON.parse(table.getPluginData(TABLE_KEY)).header === true;
    } catch (_e) {
      header = false;
    }
    const rows: string[][] = [];
    for (const row of table.children) {
      if (row.getPluginData(ROW_KEY) === '' || !('children' in row)) continue;
      const out: string[] = [];
      for (const cell of row.children) {
        if (cell.getPluginData(CELL_KEY) === '') continue;
        let value = '';
        for (const n of walk([cell])) {
          if (n.type === 'TEXT') {
            value = n.characters;
            break;
          }
        }
        out.push(value);
      }
      rows.push(out);
    }
    return { name: table.name, rows, header };
  },
};
