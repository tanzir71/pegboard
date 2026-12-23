// Variants, sandbox side: reads a component set's properties and builds the labelled sheet beside it.
// Which variant goes in which cell is decided by lib/variants.ts.
import { emit, pause, solidPaint } from '@ofp/sandbox';
import { hexToRgb, type RGB } from '@ofp/shared';
import { parseVariantName, planSheet, propsFromItems, sheetSizes, type VariantItem, type VariantProp, type VariantSet } from '../lib/variants';

/** On a component set: the id of its sheet. */
const SHEET_KEY = 'variantSheet';
/** On a sheet: the id of the component set it shows. */
const OWNER_KEY = 'sheetFor';
const MAX_CELLS = 4000;

export interface VariantsRead {
  /** 'none': nothing selected. 'unsupported': the selection is not a component set. */
  kind: 'none' | 'unsupported' | 'set';
  reason: string;
  set: VariantSet | null;
  /** A sheet built earlier for this set still exists and will be replaced. */
  hasSheet: boolean;
}

export interface VariantsBuildParams {
  /** Property that runs across, or null for a single column. */
  columns: string | null;
  /** Property that runs down, or null for a single row. */
  rows: string | null;
  /** Space around each variant inside its cell, in pixels. */
  padding: number;
  /** Font size of the axis labels, in pixels. */
  labelSize: number;
  theme: 'light' | 'dark';
}

export interface VariantsBuildResult {
  name: string;
  filled: number;
  empty: number;
  tables: number;
  /** Variants left out because they repeat a combination or lack a property. */
  unplaced: number;
  replaced: boolean;
}

interface Theme {
  background: RGB;
  text: RGB;
  muted: RGB;
  cell: RGB;
  line: RGB;
}

const rgb = (hex: string) => hexToRgb(hex) as RGB;
const THEMES: Record<'light' | 'dark', Theme> = {
  light: { background: rgb('#FFFFFF'), text: rgb('#12181F'), muted: rgb('#79818D'), cell: rgb('#F5F6F8'), line: rgb('#C4CAD3') },
  dark: { background: rgb('#12181F'), text: rgb('#F5F6F8'), muted: rgb('#8A929E'), cell: rgb('#1D252E'), line: rgb('#4A525E') },
};

function selectedSet(): { set: ComponentSetNode | null; kind: VariantsRead['kind']; reason: string } {
  const node = figma.currentPage.selection[0];
  if (!node) return { set: null, kind: 'none', reason: '' };
  if (node.type === 'COMPONENT_SET') return { set: node, kind: 'set', reason: '' };
  if (node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET') return { set: node.parent as ComponentSetNode, kind: 'set', reason: '' };
  return { set: null, kind: 'unsupported', reason: node.type === 'COMPONENT' ? 'This component has no variants. Select a component set.' : 'Select a component set, or one of its variants.' };
}

/** The set as plain data. Sets with conflicting variants refuse to describe themselves, so names are parsed instead. */
function readSet(set: ComponentSetNode): VariantSet {
  const items: VariantItem[] = [];
  for (const child of set.children) {
    if (child.type !== 'COMPONENT') continue;
    let props: Record<string, string> | null = null;
    try {
      props = child.variantProperties;
    } catch (_e) {
      props = null;
    }
    items.push({ id: child.id, name: child.name, props: props || parseVariantName(child.name), width: child.width, height: child.height });
  }
  let props: VariantProp[] = [];
  try {
    const defs = set.componentPropertyDefinitions;
    for (const name of Object.keys(defs)) {
      const def = defs[name];
      if (def.type === 'VARIANT') props.push({ name, values: (def.variantOptions || []).slice() });
    }
  } catch (_e) {
    props = [];
  }
  if (props.length === 0) props = propsFromItems(items);
  return { id: set.id, name: set.name, props, items };
}

async function linkedSheet(set: ComponentSetNode): Promise<SceneNode | null> {
  const id = set.getPluginData(SHEET_KEY);
  if (!id) return null;
  const node = await figma.getNodeByIdAsync(id);
  if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') return null;
  return (node as SceneNode).getPluginData(OWNER_KEY) === set.id ? (node as SceneNode) : null;
}

async function loadFont(style: string): Promise<FontName> {
  const tries: FontName[] = [
    { family: 'Inter', style },
    { family: 'Inter', style: 'Regular' },
    { family: 'Roboto', style: 'Regular' },
  ];
  for (const font of tries) {
    try {
      await figma.loadFontAsync(font);
      return font;
    } catch (_e) {
      // Try the next one.
    }
  }
  throw new Error('Could not load Inter to write the labels. Check that the font is available, then try again.');
}

export const variantsHandlers = {
  /** The selected component set, its properties and variants. Called on open and on every selection change. */
  'variants.read': async (): Promise<VariantsRead> => {
    const picked = selectedSet();
    if (!picked.set) return { kind: picked.kind, reason: picked.reason, set: null, hasSheet: false };
    return { kind: 'set', reason: '', set: readSet(picked.set), hasSheet: (await linkedSheet(picked.set)) !== null };
  },

  /** Build the sheet beside the set. Emits `variants.progress` with { done, total } while instances are placed. */
  'variants.build': async (params: VariantsBuildParams): Promise<VariantsBuildResult> => {
    const picked = selectedSet();
    const set = picked.set;
    if (!set) throw new Error(picked.reason || 'Select a component set.');
    const data = readSet(set);
    if (data.items.length === 0) throw new Error('This component set has no variants.');
    const known = (name: string | null) => (name !== null && data.props.some((p) => p.name === name) ? name : null);
    const plan = planSheet(data, known(params.columns), known(params.rows));
    const cells = plan.groups.length * plan.rows.length * plan.columns.length;
    if (cells > MAX_CELLS) throw new Error(`This layout has ${cells} cells. Choose axes with fewer values, or split the set.`);

    const padding = Math.min(200, Math.max(0, Math.round(params.padding)));
    const labelSize = Math.min(32, Math.max(8, Math.round(params.labelSize)));
    const theme = THEMES[params.theme === 'dark' ? 'dark' : 'light'];
    const regular = await loadFont('Regular');
    const medium = await loadFont('Medium');
    const sizes = sheetSizes(plan, data.items, padding);
    const components = new Map<string, ComponentNode>();
    for (const child of set.children) if (child.type === 'COMPONENT') components.set(child.id, child);

    const text = (characters: string, size: number, font: FontName, fill: RGB): TextNode => {
      const t = figma.createText();
      t.fontName = font;
      t.fontSize = size;
      t.characters = characters;
      t.fills = [solidPaint(fill)];
      return t;
    };
    const stack = (name: string, direction: 'HORIZONTAL' | 'VERTICAL', gap: number): FrameNode => {
      const f = figma.createFrame();
      f.name = name;
      f.layoutMode = direction;
      f.primaryAxisSizingMode = 'AUTO';
      f.counterAxisSizingMode = 'AUTO';
      f.itemSpacing = gap;
      f.fills = [];
      f.clipsContent = false;
      return f;
    };
    /** A fixed-size box with its content placed by auto-layout. */
    const cell = (name: string, width: number, height: number, alignX: 'MIN' | 'CENTER', child: SceneNode | null): FrameNode => {
      const f = figma.createFrame();
      f.name = name;
      f.layoutMode = 'HORIZONTAL';
      f.primaryAxisSizingMode = 'FIXED';
      f.counterAxisSizingMode = 'FIXED';
      f.primaryAxisAlignItems = alignX;
      f.counterAxisAlignItems = 'CENTER';
      f.fills = [];
      f.clipsContent = false;
      f.resize(Math.max(1, width), Math.max(1, height));
      if (child) f.appendChild(child);
      return f;
    };

    const GAP = 8;
    const old = await linkedSheet(set);
    const sheet = stack(`${set.name} variants`, 'VERTICAL', 40);
    // Labels made for measuring sit on the page until a table takes them. Tracked so a failure leaves nothing behind.
    const loose: SceneNode[] = [];
    try {
      // Beside the set, or where the previous sheet was if the person has moved it.
      if (old && old.parent === figma.currentPage) {
        sheet.x = old.x;
        sheet.y = old.y;
      } else {
        sheet.x = Math.round(set.absoluteTransform[0][2] + set.width + 80);
        sheet.y = Math.round(set.absoluteTransform[1][2]);
      }
      sheet.paddingTop = sheet.paddingBottom = sheet.paddingLeft = sheet.paddingRight = 48;
      sheet.fills = [solidPaint(theme.background)];
      const header = stack('Title', 'VERTICAL', 4);
      header.appendChild(text(set.name, labelSize + 8, medium, theme.text));
      const axes = [plan.columnProp ? `${plan.columnProp} across` : '', plan.rowProp ? `${plan.rowProp} down` : ''].filter((s) => s !== '').join(', ');
      if (axes) header.appendChild(text(axes, labelSize, regular, theme.muted));
      sheet.appendChild(header);

      // Labels are measured first: every table shares one label column and one set of column widths.
      const labelHeight = Math.round(labelSize * 2);
      const showColumnLabels = plan.columnProp !== null;
      const showRowLabels = plan.rowProp !== null;
      const columnLabels = showColumnLabels ? plan.columns.map((value) => text(value, labelSize, medium, theme.muted)) : [];
      const rowLabels = showRowLabels ? plan.rows.map((value) => text(value, labelSize, medium, theme.muted)) : [];
      for (const label of columnLabels.concat(rowLabels)) loose.push(label);
      const widths = sizes.columnWidths.map((w, c) => (showColumnLabels ? Math.max(w, Math.ceil(columnLabels[c].width) + 16) : w));
      let rowLabelWidth = 0;
      for (const label of rowLabels) rowLabelWidth = Math.max(rowLabelWidth, Math.ceil(label.width) + 16);

      let done = 0;
      let placed = 0;
      for (let g = 0; g < plan.groups.length; g++) {
        const group = plan.groups[g];
        const block = stack(group.heading || 'Table', 'VERTICAL', 12);
        if (group.heading) block.appendChild(text(group.heading, labelSize + 2, medium, theme.text));
        const table = stack('Table', 'VERTICAL', GAP);
        if (showColumnLabels) {
          const head = stack('Columns', 'HORIZONTAL', GAP);
          if (showRowLabels) head.appendChild(cell('Corner', rowLabelWidth, labelHeight, 'MIN', null));
          // The first table uses the measured labels; later tables get copies.
          plan.columns.forEach((value, c) => head.appendChild(cell(value, widths[c], labelHeight, 'CENTER', g === 0 ? columnLabels[c] : columnLabels[c].clone())));
          table.appendChild(head);
        }
        for (let r = 0; r < plan.rows.length; r++) {
          const height = sizes.rowHeights[g][r];
          const line = stack(plan.rows[r] || 'Row', 'HORIZONTAL', GAP);
          if (showRowLabels) line.appendChild(cell(plan.rows[r], rowLabelWidth, height, 'MIN', g === 0 ? rowLabels[r] : rowLabels[r].clone()));
          for (let c = 0; c < plan.columns.length; c++) {
            const id = group.cells[r][c];
            const component = id === null ? undefined : components.get(id);
            let box: FrameNode;
            if (component) {
              box = cell(component.name, widths[c], height, 'CENTER', component.createInstance());
              box.fills = [solidPaint(theme.cell)];
              placed++;
            } else {
              // No such combination: an outlined, empty cell that says so.
              box = cell('Empty', widths[c], height, 'CENTER', text('none', labelSize, regular, theme.muted));
              box.strokes = [solidPaint(theme.line)];
              box.strokeWeight = 1;
              box.strokeAlign = 'INSIDE';
              box.dashPattern = [4, 4];
            }
            line.appendChild(box);
            done++;
            if (done % 20 === 0) {
              emit('variants.progress', { done, total: cells });
              await pause();
            }
          }
          table.appendChild(line);
        }
        block.appendChild(table);
        sheet.appendChild(block);
      }
      sheet.setPluginData(OWNER_KEY, set.id);
      if (old) old.remove();
      set.setPluginData(SHEET_KEY, sheet.id);
      emit('variants.progress', { done: cells, total: cells });
      figma.viewport.scrollAndZoomIntoView([set, sheet]);
      figma.commitUndo();
      return { name: set.name, filled: placed, empty: cells - placed, tables: plan.groups.length, unplaced: plan.unplaced, replaced: old !== null };
    } catch (err) {
      for (const node of loose) if (!node.removed && node.parent === figma.currentPage) node.remove();
      if (!sheet.removed) sheet.remove();
      throw err;
    }
  },
};
