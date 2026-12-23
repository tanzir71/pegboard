// Variants, sandbox side: reads a component set's properties, builds the labelled sheet beside it, and makes the
// variants that are missing. Which variant goes in which cell is decided by lib/variants.ts.
import { emit, loadFonts, pause, solidPaint } from '@ofp/sandbox';
import { hexToRgb, type RGB } from '@ofp/shared';
import type { SnapNode, SnapVariable } from '../lib/snapshot';
import { SHEET_COLOURS, cellTheme, cellValues, isVariantProp, missingVariants, parseSetup, parseVariantName, planSheet, propsFromItems, sheetSizes, type SheetSetup, type SheetTheme, type VariantItem, type VariantProp, type VariantSet } from '../lib/variants';
import { placeBeside } from './doc.main';
import { findIn } from './find.main';
import { propertyName, snapshotNode } from './snapshot.main';
import { VariableReader, boundIds } from './variables.main';

/** On a component set: the id of its sheet. */
const SHEET_KEY = 'variantSheet';
/** On a sheet: the id of the component set it shows. */
const OWNER_KEY = 'sheetFor';
/** On a sheet: which property ran where, to start from next time. */
const SETUP_KEY = 'sheetSetup';
const MAX_CELLS = 4000;
/** Properties besides the variants. Nested instances can bring a great many. */
const MAX_EXTRAS = 40;
/** Pictures for the panel: how many, and how many layers of each. */
const MAX_DRAWN = 100;
const DRAWN_LAYERS = 80;
/** Variants made in one go, and the space between them. */
const MAX_MADE = 200;
const VARIANT_GAP = 20;

export interface VariantsRead {
  /** 'none': nothing selected. 'unsupported': the selection is not a component set. */
  kind: 'none' | 'unsupported' | 'set';
  reason: string;
  set: VariantSet | null;
  /** A sheet built earlier for this set still exists and will be replaced. */
  hasSheet: boolean;
  /** How that sheet was laid out. */
  setup?: SheetSetup | null;
}

export interface VariantsBuildParams {
  /** Property that runs across, or null for a single column. */
  columns: string | null;
  /** Property that runs down, or null for a single row. */
  rows: string | null;
  /** Properties that get a table per value. Left out: every variant property that is not an axis. */
  groups?: string[];
  /** The texts to show for a text property, by its name. */
  texts?: Record<string, string[]>;
  /** Space between cells, in pixels. */
  gap?: number;
  /** 'name' writes "State: Hover" on an axis, 'value' only "Hover". */
  labels?: 'value' | 'name';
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
  /** Values a copy would not take, such as a text on a locked property. */
  refused?: number;
}

interface Theme {
  background: RGB;
  text: RGB;
  muted: RGB;
  cell: RGB;
  line: RGB;
}

const rgb = (hex: string) => hexToRgb(hex) as RGB;
const colours = (theme: SheetTheme): Theme => {
  const c = SHEET_COLOURS[theme];
  return { background: rgb(c.background), text: rgb(c.text), muted: rgb(c.muted), cell: rgb(c.cell), line: rgb(c.line) };
};
const THEMES: Record<SheetTheme, Theme> = { light: colours('light'), dark: colours('dark') };

type Owner = ComponentSetNode | ComponentNode;

function selectedSet(): { set: Owner | null; kind: VariantsRead['kind']; reason: string } {
  const node = figma.currentPage.selection[0];
  if (!node) return { set: null, kind: 'none', reason: '' };
  if (node.type === 'COMPONENT_SET') return { set: node, kind: 'set', reason: '' };
  if (node.type === 'COMPONENT') return { set: node.parent && node.parent.type === 'COMPONENT_SET' ? node.parent : node, kind: 'set', reason: '' };
  return { set: null, kind: 'unsupported', reason: 'Select a component set, or one of its variants.' };
}

const ON = 'On';
const OFF = 'Off';
const SWITCH = [ON, OFF];
const componentsOf = (set: Owner): ComponentNode[] => (set.type === 'COMPONENT' ? [set] : set.children.filter((c): c is ComponentNode => c.type === 'COMPONENT'));

/** Switches, texts, properties of exposed instances and variable modes: what a copy can show beyond its variant. */
async function readExtras(set: Owner, main: ComponentNode): Promise<VariantProp[]> {
  const out: VariantProp[] = [];
  const add = (prop: VariantProp) => {
    let name = prop.name;
    for (let n = 2; out.some((p) => p.name === name); n++) name = `${prop.name} ${n}`;
    if (out.length < MAX_EXTRAS) out.push({ ...prop, name });
  };
  let defs: ComponentPropertyDefinitions = {};
  try {
    defs = set.componentPropertyDefinitions;
  } catch (_e) {
    // Conflicting variants. The names still give the variants themselves.
  }
  for (const raw of Object.keys(defs)) {
    const def = defs[raw];
    if (def.type === 'BOOLEAN') add({ name: propertyName(raw), kind: 'boolean', raw, values: SWITCH.slice(), initial: def.defaultValue === true ? ON : OFF });
    else if (def.type === 'TEXT') add({ name: propertyName(raw), kind: 'text', raw, values: [String(def.defaultValue)], initial: String(def.defaultValue) });
  }
  const twins: Record<string, number> = {};
  for (const nested of findIn(main, { types: ['INSTANCE'] })) {
    if (nested.type !== 'INSTANCE' || !nested.isExposedInstance) continue;
    // Two buttons in a dialog are often both called Button.
    const nth = twins[nested.name] || 0;
    twins[nested.name] = nth + 1;
    const source = await nested.getMainComponentAsync();
    const owner = source && source.parent && source.parent.type === 'COMPONENT_SET' ? source.parent : source;
    let options: ComponentPropertyDefinitions = {};
    try {
      if (owner) options = owner.componentPropertyDefinitions;
    } catch (_e) {
      continue;
    }
    const now = nested.componentProperties;
    for (const raw of Object.keys(now)) {
      const name = `${nested.name}${nth > 0 ? ` ${nth + 1}` : ''}: ${propertyName(raw)}`;
      const value = now[raw].value;
      if (now[raw].type === 'VARIANT') add({ name, kind: 'nested', raw, within: nested.name, nth, values: ((options[raw] && options[raw].variantOptions) || [String(value)]).slice(), initial: String(value) });
      else if (now[raw].type === 'BOOLEAN') add({ name, kind: 'nested', raw, within: nested.name, nth, toggles: true, values: SWITCH.slice(), initial: value === true ? ON : OFF });
      else if (now[raw].type === 'TEXT') add({ name, kind: 'nested', raw, within: nested.name, nth, values: [String(value)], initial: String(value) });
    }
  }
  const reader = new VariableReader();
  for (const collection of await reader.collectionsBehind(boundIds(main))) {
    if (collection.modes.length < 2) continue;
    const now = main.resolvedVariableModes[collection.id];
    const mode = collection.modes.filter((m) => m.modeId === now)[0] || collection.modes[0];
    add({ name: `${collection.name} mode`, kind: 'mode', raw: collection.id, values: collection.modes.map((m) => m.name), modes: collection.modes.map((m) => m.modeId), initial: mode.name });
  }
  return out;
}

/** The set as plain data. Sets with conflicting variants refuse to describe themselves, so names are parsed instead. */
async function readSet(set: Owner): Promise<VariantSet> {
  const items: VariantItem[] = [];
  const children = componentsOf(set);
  for (const child of children) {
    let props: Record<string, string> | null = null;
    try {
      props = child.variantProperties;
    } catch (_e) {
      props = null;
    }
    items.push({ id: child.id, name: child.name, props: props || (set.type === 'COMPONENT' ? {} : parseVariantName(child.name)), width: child.width, height: child.height });
  }
  let main = children[0];
  let props: VariantProp[] = [];
  if (set.type === 'COMPONENT_SET') {
    try {
      main = set.defaultVariant || main;
      const defs = set.componentPropertyDefinitions;
      for (const name of Object.keys(defs)) {
        const def = defs[name];
        if (def.type === 'VARIANT') props.push({ name, values: (def.variantOptions || []).slice(), initial: String(def.defaultValue) });
      }
    } catch (_e) {
      props = [];
    }
    if (props.length === 0) props = propsFromItems(items);
  }
  if (main) props = props.concat(await readExtras(set, main));
  return { id: set.id, name: set.name, props, items };
}

/** Sets everything a cell asks for on its copy. Returns how many values it would not take. */
async function setValues(instance: InstanceNode, props: ReadonlyArray<VariantProp>, values: Record<string, string>, reader: VariableReader): Promise<number> {
  let refused = 0;
  for (const prop of props) {
    const value = values[prop.name];
    if (value === undefined || prop.raw === undefined) continue;
    try {
      if (prop.kind === 'mode') {
        const collection = await reader.collection(prop.raw);
        const mode = (prop.modes || [])[prop.values.indexOf(value)];
        if (!collection || !mode) refused++;
        else instance.setExplicitVariableModeForCollection(collection, mode);
        continue;
      }
      const target = prop.kind === 'nested' ? instance.exposedInstances.filter((n) => n.name === prop.within)[prop.nth || 0] : instance;
      if (!target) refused++;
      else target.setProperties({ [prop.raw]: prop.kind === 'boolean' || prop.toggles ? value === ON : value });
    } catch (_e) {
      refused++;
    }
  }
  return refused;
}

/** Changing a text on a copy needs the fonts it is set in. */
async function loadTextFonts(component: ComponentNode): Promise<void> {
  for (const text of findIn(component, { types: ['TEXT'] })) await loadFonts(text as TextNode);
}

async function linkedSheet(set: Owner): Promise<SceneNode | null> {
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
    const data = await readSet(picked.set);
    if (picked.set.type === 'COMPONENT' && data.props.length === 0) return { kind: 'unsupported', reason: 'This component has no variants and no properties. Select a component set.', set: null, hasSheet: false };
    const sheet = await linkedSheet(picked.set);
    return { kind: 'set', reason: '', set: data, hasSheet: sheet !== null, setup: sheet ? parseSetup(sheet.getPluginData(SETUP_KEY)) : null };
  },

  /** The variants as drawings for the panel, as many as it can show. */
  'variants.draw': async (params: { ids: string[] }): Promise<{ drawings: SnapNode[]; variables: SnapVariable[] }> => {
    const drawings: SnapNode[] = [];
    const variables: SnapVariable[] = [];
    for (const id of params.ids.slice(0, MAX_DRAWN)) {
      const node = await figma.getNodeByIdAsync(id);
      if (!node || node.removed || node.type !== 'COMPONENT') continue;
      const shot = await snapshotNode(node, { maxLayers: DRAWN_LAYERS });
      for (const v of shot.variables || []) if (!variables.some((x) => x.name === v.name)) variables.push(v);
      drawings.push(shot.root);
      if (drawings.length % 10 === 0) await pause();
    }
    return { drawings, variables };
  },

  /** Build the sheet beside the set. Emits `variants.progress` with { done, total } while instances are placed. */
  'variants.build': async (params: VariantsBuildParams): Promise<VariantsBuildResult> => {
    const picked = selectedSet();
    const set = picked.set;
    if (!set) throw new Error(picked.reason || 'Select a component set.');
    const data = await readSet(set);
    if (data.items.length === 0) throw new Error('This component set has no variants.');
    const texts = params.texts || {};
    for (const prop of data.props) if (texts[prop.name] && texts[prop.name].length > 0 && !isVariantProp(prop)) prop.values = texts[prop.name].slice();
    const known = (name: string | null) => (name !== null && data.props.some((p) => p.name === name) ? name : null);
    const plan = planSheet(data, known(params.columns), known(params.rows), params.groups);
    const cells = plan.groups.length * plan.rows.length * plan.columns.length;
    if (cells > MAX_CELLS) throw new Error(`This layout has ${cells} cells. Choose axes with fewer values, or split the set.`);

    const padding = Math.min(200, Math.max(0, Math.round(params.padding)));
    const labelSize = Math.min(32, Math.max(8, Math.round(params.labelSize)));
    const theme = THEMES[params.theme === 'dark' ? 'dark' : 'light'];
    const regular = await loadFont('Regular');
    const medium = await loadFont('Medium');
    const components = new Map<string, ComponentNode>();
    for (const child of componentsOf(set)) components.set(child.id, child);
    const reader = new VariableReader();
    const extras = data.props.filter((p) => !isVariantProp(p));
    const named = (prop: string | null, value: string) => (params.labels === 'name' && prop ? `${prop}: ${value}` : value);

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

    const GAP = params.gap === undefined ? 8 : Math.min(200, Math.max(0, Math.round(params.gap)));
    const old = await linkedSheet(set);
    const sheet = stack(`${set.name} variants`, 'VERTICAL', 40);
    // Labels made for measuring sit on the page until a table takes them. Tracked so a failure leaves nothing behind.
    const loose: SceneNode[] = [];
    let refused = 0;
    try {
      // The copies come first: a longer text or another mode changes their size, and the tracks follow the real sizes.
      const copies = new Map<string, InstanceNode>();
      const placedItems: VariantItem[] = [];
      const real = plan.groups.map((group) => ({ ...group, cells: group.cells.map((r) => r.slice()) }));
      const fonts: string[] = [];
      let made = 0;
      for (let g = 0; g < plan.groups.length; g++) {
        for (let r = 0; r < plan.rows.length; r++) {
          for (let c = 0; c < plan.columns.length; c++) {
            const id = plan.groups[g].cells[r][c];
            const component = id === null ? undefined : components.get(id);
            if (!component) continue;
            const copy = component.createInstance();
            loose.push(copy);
            const values = cellValues(data, plan, plan.groups[g], r, c);
            if (Object.keys(values).length > 0) {
              if (fonts.indexOf(component.id) === -1 && extras.some((p) => values[p.name] !== undefined && (p.kind === 'text' || p.kind === 'nested'))) {
                fonts.push(component.id);
                await loadTextFonts(component);
              }
              refused += await setValues(copy, extras, values, reader);
            }
            const key = `${g} ${r} ${c}`;
            copies.set(key, copy);
            real[g].cells[r][c] = key;
            placedItems.push({ id: key, name: component.name, props: {}, width: copy.width, height: copy.height });
            if (++made % 50 === 0) {
              emit('variants.progress', { done: made / 2, total: cells });
              await pause();
            }
          }
        }
      }
      const sizes = sheetSizes({ ...plan, groups: real }, placedItems, padding);
      // Beside the set, or where the previous sheet was if the person has moved it.
      const kept = old !== null && !!old.parent && 'insertChild' in old.parent;
      if (kept && old && old.parent) {
        (old.parent as FrameNode).insertChild((old.parent as FrameNode).children.indexOf(old), sheet);
        sheet.x = old.x;
        sheet.y = old.y;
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
      const columnLabels = showColumnLabels ? plan.columns.map((value) => text(named(plan.columnProp, value), labelSize, medium, theme.muted)) : [];
      const rowLabels = showRowLabels ? plan.rows.map((value) => text(named(plan.rowProp, value), labelSize, medium, theme.muted)) : [];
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
            const copy = copies.get(`${g} ${r} ${c}`);
            let box: FrameNode;
            if (id !== null && copy) {
              box = cell(copy.name, widths[c], height, 'CENTER', copy);
              box.fills = [solidPaint(THEMES[cellTheme(data, cellValues(data, plan, group, r, c), params.theme)].cell)];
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
              emit('variants.progress', { done: (cells + done) / 2, total: cells });
              await pause();
            }
          }
          table.appendChild(line);
        }
        block.appendChild(table);
        sheet.appendChild(block);
      }
      if (!kept) {
        const spot = placeBeside(set, sheet.width, sheet.height, [sheet]);
        sheet.x = spot.x;
        sheet.y = spot.y;
      }
      sheet.setPluginData(OWNER_KEY, set.id);
      const setup: SheetSetup = { columns: plan.columnProp, rows: plan.rowProp, groups: params.groups || null, texts };
      sheet.setPluginData(SETUP_KEY, JSON.stringify(setup));
      if (old) old.remove();
      set.setPluginData(SHEET_KEY, sheet.id);
      emit('variants.progress', { done: cells, total: cells });
      figma.viewport.scrollAndZoomIntoView([set, sheet]);
      figma.commitUndo();
      return { name: set.name, filled: placed, empty: cells - placed, tables: plan.groups.length, unplaced: plan.unplaced, replaced: old !== null, refused };
    } catch (err) {
      for (const node of loose) if (!node.removed && node.parent === figma.currentPage) node.remove();
      if (!sheet.removed) sheet.remove();
      throw err;
    }
  },

  /** Make the missing variants with these names, each a copy of the variant closest to it. */
  'variants.generate': async (params: { names: string[] }): Promise<{ made: number; left: number }> => {
    const picked = selectedSet();
    const set = picked.set;
    if (!set || set.type !== 'COMPONENT_SET') throw new Error('Select a component set to add variants to.');
    const missing = missingVariants(await readSet(set));
    const wanted = (missing || []).filter((m) => params.names.indexOf(m.name) !== -1);
    if (wanted.length === 0) throw new Error('These variants exist already. Select the set again to see what is missing.');
    const todo = wanted.slice(0, MAX_MADE);
    const made: ComponentNode[] = [];
    const children = componentsOf(set);
    const left = Math.min(...children.map((c) => c.x));
    const right = Math.max(...children.map((c) => c.x + c.width));
    const free = set.layoutMode === 'NONE';
    let x = left;
    let y = Math.max(...children.map((c) => c.y + c.height)) + VARIANT_GAP;
    let tallest = 0;
    try {
      for (const variant of todo) {
        const source = await figma.getNodeByIdAsync(variant.from);
        if (!source || source.type !== 'COMPONENT') continue;
        const copy = source.clone();
        made.push(copy);
        copy.name = variant.name;
        set.appendChild(copy);
        if (free) {
          // Under what is there, in lines as wide as the set.
          if (x > left && x + copy.width > right) {
            x = left;
            y += tallest + VARIANT_GAP;
            tallest = 0;
          }
          copy.x = x;
          copy.y = y;
          x += copy.width + VARIANT_GAP;
          tallest = Math.max(tallest, copy.height);
        }
        if (made.length % 20 === 0) {
          emit('variants.progress', { done: made.length, total: todo.length });
          await pause();
        }
      }
      if (free) set.resizeWithoutConstraints(Math.max(set.width, x - VARIANT_GAP + left), Math.max(set.height, y + tallest + left));
    } catch (err) {
      for (const copy of made) if (!copy.removed) copy.remove();
      throw err;
    }
    figma.commitUndo();
    return { made: made.length, left: wanted.length - made.length };
  },
};
