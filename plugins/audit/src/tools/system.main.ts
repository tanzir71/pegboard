// Reads the design system out of the file: variables of the chosen collections, library variables and local styles,
// each with the value it has where a layer sits. Used by Lint.
import { num, type RGBA } from '@ofp/shared';
import type { ColourToken, EffectSpec, EffectToken, NumberToken, SystemChoice, TypeToken } from '../lib/system';

/** Values of a library variable are only known once it is imported, one request each, so one scan stops at this many. */
const LIBRARY_CAP = 600;

export interface CollectionInfo {
  id: string;
  name: string;
  colours: number;
  numbers: number;
  modes: string[];
}

export interface LibraryInfo {
  key: string;
  name: string;
  library: string;
}

/** What there is to choose from. `libraryNote` says why the libraries could not be listed. */
export interface SystemSources {
  collections: CollectionInfo[];
  libraries: LibraryInfo[];
  libraryNote: string;
}

/** The values one layer sees: they depend on the modes that are set around it. */
export interface Table {
  /** Tells tables apart in a cache key. */
  id: number;
  colours: ColourToken[];
  numbers: NumberToken[];
}

export interface System {
  /** Tokens as they resolve for this layer. */
  tableFor: (node: SceneNode) => Promise<Table>;
  /** Whether a bound variable belongs to the chosen collections. Always true when every collection counts. */
  covers: (variableId: string) => Promise<boolean>;
  variable: (ref: string) => Variable | null;
  types: TypeToken[];
  effects: EffectToken[];
  styles: number;
  variables: { colours: number; numbers: number };
  notes: string[];
}

const NO_MODES: Record<string, string> = {};

const isAlias = (v: VariableValue): v is VariableAlias => typeof v === 'object' && v !== null && (v as VariableAlias).type === 'VARIABLE_ALIAS';

export function lineHeightText(lh: LineHeight): string {
  return lh.unit === 'AUTO' ? 'AUTO' : `${num(lh.value, 2)}${lh.unit === 'PIXELS' ? 'px' : '%'}`;
}
export const letterSpacingText = (ls: LetterSpacing): string => `${num(ls.value, 2)}${ls.unit === 'PIXELS' ? 'px' : '%'}`;

/** The parts of an effect that make two of them look alike. Fields a kind of effect does not have count as 0. */
export function effectSpecs(effects: ReadonlyArray<Effect>): EffectSpec[] {
  return effects
    .filter((e) => e.visible)
    .map((e) => {
      const bag = e as unknown as { radius?: number; spread?: number; offset?: { x: number; y: number }; color?: RGBA };
      return { type: e.type, radius: bag.radius || 0, spread: bag.spread || 0, x: bag.offset ? bag.offset.x : 0, y: bag.offset ? bag.offset.y : 0, color: bag.color ? { r: bag.color.r, g: bag.color.g, b: bag.color.b, a: bag.color.a } : null };
    });
}

/** Library variables that can stand in for a value, imported in small groups. */
async function readLibraries(keys: ReadonlyArray<string>, notes: string[]): Promise<Variable[]> {
  const out: Variable[] = [];
  let failed = 0;
  let over = 0;
  for (const key of keys) {
    let listed: LibraryVariable[];
    try {
      listed = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(key);
    } catch (_e) {
      failed++;
      continue;
    }
    const useful = listed.filter((v) => v.resolvedType === 'COLOR' || v.resolvedType === 'FLOAT');
    const room = Math.max(0, LIBRARY_CAP - out.length);
    over += Math.max(0, useful.length - room);
    const take = useful.slice(0, room);
    for (let i = 0; i < take.length; i += 25) {
      const batch = await Promise.all(take.slice(i, i + 25).map((v) => figma.variables.importVariableByKeyAsync(v.key).catch(() => null)));
      for (const v of batch) if (v) out.push(v);
    }
  }
  if (failed > 0) notes.push(failed === 1 ? 'One library collection could not be read.' : `${failed} library collections could not be read.`);
  if (over > 0) notes.push(`${over} library variables left out: a scan reads ${LIBRARY_CAP} at most.`);
  return out;
}

export async function loadSystem(choice: SystemChoice): Promise<System> {
  const notes: string[] = [];
  const [local, collections, paintStyles, textStyles, effectStyles, imported] = await Promise.all([
    figma.variables.getLocalVariablesAsync(),
    figma.variables.getLocalVariableCollectionsAsync(),
    figma.getLocalPaintStylesAsync(),
    figma.getLocalTextStylesAsync(),
    figma.getLocalEffectStylesAsync(),
    readLibraries(choice.libraries, notes),
  ]);

  const known = new Map<string, Variable | null>();
  for (const v of local.concat(imported)) known.set(v.id, v);
  const variableOf = async (id: string): Promise<Variable | null> => {
    if (!known.has(id)) known.set(id, await figma.variables.getVariableByIdAsync(id).catch(() => null));
    return known.get(id) || null;
  };
  const defaults = new Map<string, string>();
  for (const c of collections) defaults.set(c.id, c.defaultModeId);
  const defaultMode = async (collectionId: string): Promise<string> => {
    let mode = defaults.get(collectionId);
    if (mode === undefined) {
      const c = await figma.variables.getVariableCollectionByIdAsync(collectionId).catch(() => null);
      mode = c ? c.defaultModeId : '';
      defaults.set(collectionId, mode);
    }
    return mode;
  };

  const chosen = choice.collections;
  const members = local.filter((v) => chosen === null || chosen.indexOf(v.variableCollectionId) !== -1).concat(imported);
  const allowed = new Set(members.map((v) => v.variableCollectionId));

  /** A variable's value under the given modes, aliases followed. Null for a loop, a missing link or another kind of value. */
  const valueOf = async (variable: Variable, modes: Record<string, string>): Promise<VariableValue | null> => {
    let v: Variable | null = variable;
    for (let hop = 0; v && hop < 12; hop++) {
      const mode = modes[v.variableCollectionId];
      const values: Record<string, VariableValue> = v.valuesByMode;
      const value: VariableValue | undefined = mode !== undefined && values[mode] !== undefined ? values[mode] : values[await defaultMode(v.variableCollectionId)];
      if (value === undefined) return null;
      if (!isAlias(value)) return value;
      v = await variableOf(value.id);
    }
    return null;
  };

  // Paint styles with one plain colour stand in for a colour as well as a variable does.
  const styleTokens: ColourToken[] = [];
  for (const style of paintStyles) {
    const paint = style.paints.length === 1 ? style.paints[0] : null;
    if (paint && paint.type === 'SOLID' && paint.visible !== false) styleTokens.push({ ref: style.id, kind: 'style', name: style.name, scopes: [], color: { r: paint.color.r, g: paint.color.g, b: paint.color.b, a: paint.opacity === undefined ? 1 : paint.opacity } });
  }

  // The modes set on a layer and around it, the nearest first. Figma's own list of resolved modes leaves out
  // collections that nothing on the layer uses yet, and those are the ones a fix is about to bring in.
  const modesById = new Map<string, Record<string, string>>();
  const modesOf = (node: BaseNode | null): Record<string, string> => {
    if (!node || node.type === 'DOCUMENT') return NO_MODES;
    let modes = modesById.get(node.id);
    if (!modes) {
      const around = modesOf(node.parent);
      const own = 'explicitVariableModes' in node ? node.explicitVariableModes : NO_MODES;
      modes = own && Object.keys(own).length > 0 ? { ...around, ...own } : around;
      modesById.set(node.id, modes);
    }
    return modes;
  };

  const tables = new Map<string, Promise<Table>>();
  const byModes = new Map<Record<string, string>, Promise<Table>>();
  const build = async (modes: Record<string, string>): Promise<Table> => {
    const table: Table = { id: tables.size, colours: [], numbers: [] };
    for (const v of members) {
      if (v.resolvedType !== 'COLOR' && v.resolvedType !== 'FLOAT') continue;
      const value = await valueOf(v, modes);
      if (typeof value === 'number') table.numbers.push({ ref: v.id, name: v.name, value, scopes: v.scopes });
      else if (value && typeof value === 'object' && 'r' in value) table.colours.push({ ref: v.id, kind: 'variable', name: v.name, scopes: v.scopes, color: { r: value.r, g: value.g, b: value.b, a: 'a' in value ? value.a : 1 } });
    }
    table.colours = table.colours.concat(styleTokens);
    return table;
  };

  return {
    tableFor(node) {
      const modes = modesOf(node);
      let table = byModes.get(modes);
      if (table) return table;
      const key = Object.keys(modes)
        .sort()
        .map((id) => `${id}=${modes[id]}`)
        .join('|');
      table = tables.get(key);
      if (!table) {
        table = build(modes);
        tables.set(key, table);
      }
      byModes.set(modes, table);
      return table;
    },
    async covers(id) {
      if (chosen === null) return true;
      const v = await variableOf(id);
      // A binding whose variable cannot be read is left alone: calling it wrong would be a guess.
      return v ? allowed.has(v.variableCollectionId) : true;
    },
    variable: (ref) => known.get(ref) || null,
    types: textStyles.map((s) => ({ ref: s.id, name: s.name, family: s.fontName.family, style: s.fontName.style, size: s.fontSize, lineHeight: lineHeightText(s.lineHeight), letterSpacing: letterSpacingText(s.letterSpacing) })),
    effects: effectStyles.map((s) => ({ ref: s.id, name: s.name, effects: effectSpecs(s.effects) })),
    styles: paintStyles.length + textStyles.length + effectStyles.length,
    variables: { colours: members.filter((v) => v.resolvedType === 'COLOR').length, numbers: members.filter((v) => v.resolvedType === 'FLOAT').length },
    notes,
  };
}

export const systemHandlers = {
  /** The collections a person can choose from, in this file and in the libraries that are switched on. */
  'lint.system': async (): Promise<SystemSources> => {
    const [collections, variables] = await Promise.all([figma.variables.getLocalVariableCollectionsAsync(), figma.variables.getLocalVariablesAsync()]);
    const count = (id: string, type: VariableResolvedDataType) => variables.filter((v) => v.variableCollectionId === id && v.resolvedType === type).length;
    let libraries: LibraryInfo[] = [];
    let libraryNote = '';
    try {
      libraries = (await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync()).map((c) => ({ key: c.key, name: c.name, library: c.libraryName }));
      if (libraries.length === 0) libraryNote = 'No library with variables is switched on for this file.';
    } catch (_e) {
      libraryNote = 'Figma would not list the libraries of this file.';
    }
    return { collections: collections.map((c) => ({ id: c.id, name: c.name, colours: count(c.id, 'COLOR'), numbers: count(c.id, 'FLOAT'), modes: c.modes.map((m) => m.name) })), libraries, libraryNote };
  },
};
