// Palette contrast, sandbox side: reads colours from variables, styles or the selection, writes a new colour back,
// and draws the table on the canvas.
import { loadInter, INK, TINT, addFill, chip, drawingFor, placeBeside, stack, text } from '../sandbox/draw';
import { hexToRgb, rgbToHex, type RGB } from '@ofp/shared';
import { solidPaint } from '@ofp/sandbox';
import { LEVEL_HINT, LEVEL_TEXT, LEVELS, type Method, type PaletteColour, type PairLevel } from '../lib/palette';
import { breathe, isGenerated, newPace, walkScope } from './common.main';

export type PaletteSource = 'variables' | 'styles' | 'selection';

/** Where a new colour would be written. */
export interface WriteTarget {
  kind: 'variable' | 'style';
  id: string;
  /** Empty for a style. */
  mode: string;
  name: string;
  /** Other variables that take their value from this one, so they change with it. */
  shared: number;
}

export interface SourceColour extends PaletteColour {
  scopes: string[];
  /** Known from use, for colours read off layers. */
  used?: 'text' | 'back' | 'both';
  target: WriteTarget | null;
  /** Why it cannot be written, when `target` is null. */
  locked?: string;
  layers?: number;
}

export interface PaletteData {
  source: PaletteSource;
  collections: Array<{ id: string; name: string; count: number }>;
  collection: string;
  modes: Array<{ id: string; name: string }>;
  mode: string;
  colours: SourceColour[];
  /** Colours past the cap. */
  more: number;
  styles: number;
  selected: number;
}

/** Past this many colours a grid stops being readable, and slow. */
const CAP = 160;
const OWNER_KEY = 'pegboard.paletteFor';

const isAlias = (v: VariableValue): v is VariableAlias => typeof v === 'object' && v !== null && (v as VariableAlias).type === 'VARIABLE_ALIAS';

async function readVariables(collection: VariableCollection, modeId: string): Promise<SourceColour[]> {
  const all = await figma.variables.getLocalVariablesAsync('COLOR');
  const collections = new Map<string, VariableCollection | null>();
  const collectionOf = async (id: string) => {
    if (!collections.has(id)) collections.set(id, await figma.variables.getVariableCollectionByIdAsync(id).catch(() => null));
    return collections.get(id) || null;
  };
  collections.set(collection.id, collection);
  const modeName = (collection.modes.find((m) => m.modeId === modeId) || collection.modes[0]).name;
  const users = new Map<string, number>();
  for (const v of all) {
    const seen = new Set<string>();
    for (const key of Object.keys(v.valuesByMode)) {
      const value = v.valuesByMode[key];
      if (isAlias(value)) seen.add(value.id);
    }
    seen.forEach((id) => users.set(id, (users.get(id) || 0) + 1));
  }

  const out: SourceColour[] = [];
  for (const variable of all) {
    if (variable.variableCollectionId !== collection.id) continue;
    let at: Variable | null = variable;
    let mode = modeId;
    let value: VariableValue | undefined = variable.valuesByMode[modeId];
    const first = value !== undefined && isAlias(value) ? value.id : '';
    // Follow links to the variable that holds the colour. A linked collection answers with the mode of the same name.
    for (let hop = 0; value !== undefined && isAlias(value) && hop < 12; hop++) {
      at = await figma.variables.getVariableByIdAsync(value.id).catch(() => null);
      const home: VariableCollection | null = at ? await collectionOf(at.variableCollectionId) : null;
      if (!at || !home) {
        value = undefined;
        break;
      }
      const same: { modeId: string; name: string } | undefined = home.id === collection.id ? undefined : home.modes.find((m) => m.name.toLowerCase() === modeName.toLowerCase());
      mode = home.id === collection.id ? modeId : same ? same.modeId : home.defaultModeId;
      value = at.valuesByMode[mode];
    }
    if (!at || value === undefined || typeof value !== 'object' || isAlias(value) || !('r' in value)) continue;
    const colour: SourceColour = { id: variable.id, name: variable.name, hex: rgbToHex({ r: value.r, g: value.g, b: value.b }), alpha: 'a' in value ? value.a : 1, scopes: variable.scopes.slice(), target: null };
    if (at.remote) colour.locked = `${at.name} comes from a library`;
    else colour.target = { kind: 'variable', id: at.id, mode, name: at.name, shared: (users.get(at.id) || 0) - (first === at.id ? 1 : 0) };
    out.push(colour);
  }
  return out;
}

async function readStyles(): Promise<SourceColour[]> {
  const out: SourceColour[] = [];
  for (const style of await figma.getLocalPaintStylesAsync()) {
    const paint = style.paints.length === 1 ? style.paints[0] : null;
    if (!paint || paint.type !== 'SOLID') continue;
    const colour: SourceColour = { id: style.id, name: style.name, hex: rgbToHex(paint.color), alpha: paint.opacity === undefined ? 1 : paint.opacity, scopes: [], target: null };
    if (paint.boundVariables && paint.boundVariables.color) colour.locked = 'A variable sets this style. Change the variable';
    else colour.target = { kind: 'style', id: style.id, mode: '', name: style.name, shared: 0 };
    out.push(colour);
  }
  return out;
}

/** The solid colours in use on the selected layers: text fills as text, every other fill as background. */
async function readSelection(roots: ReadonlyArray<SceneNode>): Promise<SourceColour[]> {
  const found = new Map<string, SourceColour>();
  const pace = newPace();
  for (const node of walkScope(roots, pace)) {
    await breathe(pace);
    if (isGenerated(node) || !node.visible) {
      pace.skip = true;
      continue;
    }
    if (!('fills' in node)) continue;
    const lists = node.fills !== figma.mixed ? [node.fills] : node.type === 'TEXT' ? node.getStyledTextSegments(['fills']).map((s) => s.fills) : [];
    for (const fills of lists) {
      for (const paint of fills) {
        if (paint.type !== 'SOLID' || paint.visible === false) continue;
        const alpha = paint.opacity === undefined ? 1 : paint.opacity;
        if (alpha < 0.05) continue;
        const hex = rgbToHex(paint.color);
        const id = `${hex}/${Math.round(alpha * 100)}`;
        const use = node.type === 'TEXT' ? 'text' : 'back';
        // One loose use is enough for Lint to have something to bind.
        const follows = (paint.boundVariables && paint.boundVariables.color) || (typeof node.fillStyleId === 'string' && node.fillStyleId);
        const loose = 'Read off layers. Lint can bind them to variables';
        const known = found.get(id);
        if (known) {
          known.layers = (known.layers || 0) + 1;
          if (known.used !== use) known.used = 'both';
          if (!follows) known.locked = loose;
        } else found.set(id, { id, name: node.name, hex, alpha, scopes: [], used: use, target: null, locked: follows ? 'Follows a variable or a style. Change it there' : loose, layers: 1 });
      }
    }
  }
  return Array.from(found.values()).sort((a, b) => (b.layers || 0) - (a.layers || 0));
}

export interface TableCell {
  score: string;
  level: PairLevel;
  /** The two colours as seen, see-through ones already laid over what is below. */
  fg: string;
  bg: string;
  same: boolean;
}

const LEVEL_INK: Record<PairLevel, [RGB, RGB]> = { best: [INK.green, TINT.green], good: [INK.green, TINT.green], large: [INK.amber, TINT.amber], fail: [INK.red, TINT.red] };
const rgb = (hex: string): RGB => hexToRgb(hex) || INK.paper;

function label(colour: PaletteColour, width: number): FrameNode {
  const node = stack(colour.name, 'VERTICAL', { width });
  addFill(node, text(colour.name, 12, INK.text, 'Medium'));
  addFill(node, text(colour.alpha < 1 ? `${colour.hex} ${Math.round(colour.alpha * 100)}%` : colour.hex, 11, INK.quiet));
  return node;
}

export const paletteHandlers = {
  /** Colours from one source. Asking for a collection or mode that is gone gives the first one there is. */
  'palette.read': async (p: { source: PaletteSource; collection?: string; mode?: string }): Promise<PaletteData> => {
    const [collections, variables, styles] = await Promise.all([figma.variables.getLocalVariableCollectionsAsync(), figma.variables.getLocalVariablesAsync('COLOR'), readStyles()]);
    const list = collections.map((c) => ({ id: c.id, name: c.name, count: variables.filter((v) => v.variableCollectionId === c.id).length })).filter((c) => c.count > 0);
    const base = { collections: list, collection: '', modes: [] as Array<{ id: string; name: string }>, mode: '', styles: styles.length, selected: figma.currentPage.selection.length };
    const done = (source: PaletteSource, colours: SourceColour[], more: Partial<PaletteData> = {}): PaletteData => ({ ...base, source, ...more, colours: colours.slice(0, CAP), more: Math.max(0, colours.length - CAP) });
    if (p.source === 'styles') return done('styles', styles);
    if (p.source === 'selection') return done('selection', await readSelection(figma.currentPage.selection));
    // A collection of links is what designs use, so it is the better first choice than the raw palette it points to.
    const linked = (id: string) => variables.some((v) => v.variableCollectionId === id && Object.keys(v.valuesByMode).some((m) => isAlias(v.valuesByMode[m])));
    const pick = list.find((c) => c.id === p.collection) || list.find((c) => linked(c.id)) || list[0];
    const collection = pick ? collections.find((c) => c.id === pick.id) : undefined;
    if (!collection) return done('variables', []);
    const modes = collection.modes.map((m) => ({ id: m.modeId, name: m.name }));
    const mode = modes.some((m) => m.id === p.mode) ? (p.mode as string) : collection.defaultModeId;
    return done('variables', await readVariables(collection, mode), { collection: collection.id, modes, mode });
  },

  /** Write a colour into a variable's mode or a style. Its opacity stays. */
  'palette.apply': async (p: { target: WriteTarget; hex: string }): Promise<{ name: string }> => {
    const next = hexToRgb(p.hex);
    if (!next) throw new Error('That is not a colour.');
    if (p.target.kind === 'variable') {
      const variable = await figma.variables.getVariableByIdAsync(p.target.id);
      if (!variable || variable.remote) throw new Error('That variable is gone or belongs to a library. Refresh the list.');
      const old = variable.valuesByMode[p.target.mode];
      if (old === undefined || typeof old !== 'object' || isAlias(old) || !('r' in old)) throw new Error('That variable no longer holds a colour in this mode. Refresh the list.');
      variable.setValueForMode(p.target.mode, { r: next.r, g: next.g, b: next.b, a: 'a' in old ? old.a : 1 });
      figma.commitUndo();
      return { name: variable.name };
    }
    const style = (await figma.getLocalPaintStylesAsync()).find((s) => s.id === p.target.id);
    const paint = style && style.paints.length === 1 ? style.paints[0] : null;
    if (!style || !paint || paint.type !== 'SOLID') throw new Error('That style is gone or no longer one solid colour. Refresh the list.');
    style.paints = [{ ...paint, color: { r: next.r, g: next.g, b: next.b } }];
    figma.commitUndo();
    return { name: style.name };
  },

  /** Draw the grid as a table. Drawing the same source again updates the table that is there. */
  'palette.place': async (p: { key: string; title: string; sub: string; method: Method; texts: PaletteColour[]; backs: PaletteColour[]; cells: TableCell[][]; note: string }): Promise<{ pairs: number; updated: boolean }> => {
    if (p.texts.length === 0 || p.backs.length === 0) throw new Error('There is no grid to draw.');
    await loadInter();
    const { frame: sheet, isNew } = drawingFor(OWNER_KEY, p.key, p.title, 'palette');
    sheet.layoutMode = 'VERTICAL';
    sheet.layoutSizingHorizontal = 'HUG';
    sheet.layoutSizingVertical = 'HUG';
    sheet.paddingTop = sheet.paddingBottom = sheet.paddingLeft = sheet.paddingRight = 40;
    sheet.itemSpacing = 24;
    sheet.cornerRadius = 16;
    sheet.fills = [solidPaint(INK.paper)];

    const head = stack('Title', 'VERTICAL', { gap: 4 });
    head.appendChild(text(p.title, 24, INK.text, 'Semi Bold'));
    head.appendChild(text(p.sub, 13, INK.quiet));
    sheet.appendChild(head);

    const table = stack('Table', 'VERTICAL', { gap: 8 });
    sheet.appendChild(table);
    const LEFT = 200;
    const CELL = 104;
    const top = stack('Backgrounds', 'HORIZONTAL', { gap: 8 });
    top.appendChild(label({ id: '', name: 'Text', hex: 'on background', alpha: 1 }, LEFT));
    for (const b of p.backs) top.appendChild(label(b, CELL));
    table.appendChild(top);

    const pace = newPace();
    let pairs = 0;
    for (let r = 0; r < p.texts.length; r++) {
      const row = stack(p.texts[r].name, 'HORIZONTAL', { gap: 8, centre: true });
      row.appendChild(label(p.texts[r], LEFT));
      for (let c = 0; c < p.backs.length; c++) {
        const it = p.cells[r][c];
        const box = stack(`${p.texts[r].name} on ${p.backs[c].name}`, 'VERTICAL', { gap: 4, width: CELL });
        const sample = stack('Sample', 'HORIZONTAL', { pad: [8, 10], fill: rgb(it.bg), radius: 6 });
        sample.strokes = [solidPaint(INK.line)];
        sample.strokeWeight = 1;
        addFill(box, sample);
        sample.appendChild(text(it.same ? 'Same' : it.score, 15, rgb(it.fg), 'Semi Bold'));
        if (!it.same) {
          const [ink, ground] = LEVEL_INK[it.level];
          box.appendChild(chip(LEVEL_TEXT[p.method][it.level], 11, ink, ground));
          pairs++;
        }
        row.appendChild(box);
      }
      table.appendChild(row);
      // A row is up to a hundred layers. Let Figma draw between them.
      pace.done += 300;
      pace.part = (r + 1) / p.texts.length;
      await breathe(pace);
    }

    const legend = stack('Levels', 'VERTICAL', { gap: 6 });
    for (const level of LEVELS) {
      const line = stack(LEVEL_TEXT[p.method][level], 'HORIZONTAL', { gap: 8, centre: true });
      const [ink, ground] = LEVEL_INK[level];
      line.appendChild(chip(LEVEL_TEXT[p.method][level], 11, ink, ground));
      line.appendChild(text(LEVEL_HINT[p.method][level], 12, INK.quiet));
      legend.appendChild(line);
    }
    if (p.note) legend.appendChild(text(p.note, 12, INK.quiet));
    sheet.appendChild(legend);

    if (isNew) placeBeside(sheet, null, 120);
    figma.currentPage.selection = [sheet];
    figma.viewport.scrollAndZoomIntoView([sheet]);
    figma.commitUndo();
    return { pairs, updated: !isNew };
  },
};
