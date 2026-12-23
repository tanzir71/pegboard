// Find and replace, sandbox side: walk the scope, list matches with context, and replace one or all.
// Besides text layers and layer names it reads component properties in the scope, and the file's text styles and string
// variables. The matching itself lives in lib/find.ts.
import { insideInstance, loadFonts, pause, walk } from '@ofp/sandbox';
import { applyEdits, type TextEdit } from '../lib/edits';
import { buildPattern, contextOf, findHits, replaceEdits, replacementFor, type FindOptions, type Pattern } from '../lib/find';
import { fullPath, scopeParts, type Scope } from '../sandbox/scope';
import { applyNodeEdits, isTied, replaceRange, showsVariable } from '../sandbox/text';

export interface FindKinds {
  text: boolean;
  /** Names of component properties, and text values that no visible text layer shows already. */
  props: boolean;
  /** Names and descriptions of the text styles in this file. */
  styles: boolean;
  /** Values of string variables, in every mode. */
  variables: boolean;
}

export type FindKind = 'text' | 'name' | 'prop' | 'style' | 'variable';

export interface FindRequest {
  query: string;
  options: FindOptions;
  /** Also search layer names. */
  names: boolean;
  /** What else to search. Text layers are searched unless this says otherwise. */
  kinds?: FindKinds;
  scope: Scope;
  /** When set, each match also reports what it would become. */
  replacement: string | null;
}

export interface FindMatch {
  id: string;
  kind: FindKind;
  /** Which part of a property, style or variable: its name, its description, or the mode of a value. */
  field?: string;
  /** What that part is called, for the list. */
  label?: string;
  path: string;
  start: number;
  end: number;
  before: string;
  /** The match as shown in the list: on one line, shortened when very long. */
  match: string;
  after: string;
  /** The exact characters matched, to check the layer has not changed before replacing. */
  raw: string;
  /** What this match becomes, when a replacement was given. */
  next: string | null;
}

export interface FindResult {
  /** The first matches, up to the list limit. */
  matches: FindMatch[];
  total: number;
  layers: number;
  truncated: boolean;
  /** Matching text layers that show a variable. Changing their text would cut them off from it, so they are left out. */
  bound: number;
}

export interface ReplaceAllResult {
  replaced: number;
  layers: number;
  /** Text layers skipped because a font they use is not installed. */
  missingFont: number;
  /** Layer names that could not be changed. */
  lockedNames: number;
  /** Properties, styles and variables that Figma refused to change. */
  locked: number;
}

export type ReplaceOneResult = 'done' | 'stale' | 'font' | 'gone' | 'locked';

const LIST_LIMIT = 300;
/** A guard for patterns that match almost everywhere, such as an empty-match regex on a long article. */
const HITS_PER_LAYER = 2000;

/** A layer name that the user can search and change: not mirrored from the text, and not owned by a main component. */
function nameIsOwn(node: SceneNode): boolean {
  if (node.type === 'TEXT' && node.autoRename) return false;
  return !insideInstance(node);
}

async function eachNode(scope: Scope, visit: (node: SceneNode) => Promise<void> | void): Promise<void> {
  const parts = await scopeParts(scope);
  let seen = 0;
  for (const part of parts) {
    for (const node of walk(part.roots)) {
      await visit(node);
      if (++seen % 400 === 0) await pause();
    }
  }
}

/** Anything with a text in it that is not a text layer: where it is, what it reads, and how to change it. */
interface Place {
  id: string;
  kind: FindKind;
  field: string;
  label: string;
  path: string;
  text: string;
  /** Its text comes from a variable, so it is counted and left alone. */
  bound?: boolean;
  read: () => unknown;
  write: (next: string) => void;
}

/** One text to change in a replace-all run. */
interface Job {
  text: string;
  read: () => unknown;
  /** Returns false when a font is missing. Throws when Figma refuses. */
  write: (next: string, edits: ReadonlyArray<TextEdit>) => Promise<boolean> | void;
  refused: 'lockedNames' | 'locked';
}

const propertyName = (key: string): string => key.replace(/#[^#]*$/, '');

/** True when a text layer in here shows this property, so its text is found on that layer. */
const isShown = (node: ChildrenMixin, key: string): boolean => node.findAllWithCriteria({ types: ['TEXT'] }).some((t) => !!t.componentPropertyReferences && t.componentPropertyReferences.characters === key);

/** The component properties that belong to one node. A variant has none of its own: they are on its component set. */
function propertyPlaces(node: SceneNode, withText: boolean): Place[] {
  const out: Place[] = [];
  try {
    if (node.type === 'INSTANCE') {
      const props = node.componentProperties;
      for (const key of Object.keys(props)) {
        const value = props[key].value;
        if (props[key].type !== 'TEXT' || typeof value !== 'string' || (withText && isShown(node, key))) continue;
        out.push({ id: node.id, kind: 'prop', field: `value:${key}`, label: `Value of ${propertyName(key)}`, path: fullPath(node, 4), text: value, bound: isTied(props[key]), read: () => node.componentProperties[key].value, write: (next) => node.setProperties({ [key]: next }) });
      }
    } else if (node.type === 'COMPONENT_SET' || (node.type === 'COMPONENT' && !(node.parent && node.parent.type === 'COMPONENT_SET'))) {
      const defined = node.componentPropertyDefinitions;
      for (const key of Object.keys(defined)) {
        const preset = defined[key].defaultValue;
        // The default goes first: a new name also gives the property a new key.
        if (defined[key].type === 'TEXT' && typeof preset === 'string' && !(withText && isShown(node, key))) {
          out.push({ id: node.id, kind: 'prop', field: `default:${key}`, label: `Default of ${propertyName(key)}`, path: fullPath(node, 4), text: preset, bound: isTied(defined[key]), read: () => node.componentPropertyDefinitions[key].defaultValue, write: (next) => void node.editComponentProperty(key, { defaultValue: next }) });
        }
        out.push({ id: node.id, kind: 'prop', field: `name:${key}`, label: 'Property name', path: fullPath(node, 4), text: propertyName(key), read: () => propertyName(key), write: (next) => void node.editComponentProperty(key, { name: next }) });
      }
    }
  } catch (_err) {
    // A component with conflicting variants cannot be asked for its properties.
    return out;
  }
  return out;
}

async function stylePlaces(): Promise<Place[]> {
  const out: Place[] = [];
  for (const style of await figma.getLocalTextStylesAsync()) {
    out.push({ id: style.id, kind: 'style', field: 'name', label: 'Text style', path: style.name, text: style.name, read: () => style.name, write: (next) => (style.name = next) });
    if (style.description !== '') out.push({ id: style.id, kind: 'style', field: 'description', label: 'Style description', path: style.name, text: style.description, read: () => style.description, write: (next) => (style.description = next) });
  }
  return out;
}

async function variablePlaces(): Promise<Place[]> {
  const out: Place[] = [];
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const modes: Record<string, string> = {};
  for (const c of collections) for (const m of c.modes) modes[m.modeId] = c.modes.length > 1 ? m.name : '';
  for (const variable of await figma.variables.getLocalVariablesAsync('STRING')) {
    for (const modeId of Object.keys(variable.valuesByMode)) {
      const value = variable.valuesByMode[modeId];
      // An alias shows the text of another variable, which is searched itself.
      if (typeof value !== 'string') continue;
      out.push({ id: variable.id, kind: 'variable', field: modeId, label: modes[modeId] ? `Variable, ${modes[modeId]}` : 'Variable', path: variable.name, text: value, read: () => variable.valuesByMode[modeId], write: (next) => variable.setValueForMode(modeId, next) });
    }
  }
  return out;
}

/** The text styles and variables that were asked for. They belong to the file, whatever the scope. */
async function filePlaces(kinds: FindKinds): Promise<Place[]> {
  return (kinds.styles ? await stylePlaces() : []).concat(kinds.variables ? await variablePlaces() : []);
}

/** Replace one match in the place it was found in. */
function writePlace(places: Place[], p: { id: string; field?: string; start: number; end: number; raw: string; next: string }): ReplaceOneResult {
  const place = places.filter((x) => x.id === p.id && x.field === p.field)[0];
  if (!place) return 'gone';
  if (place.text.slice(p.start, p.end) !== p.raw) return 'stale';
  try {
    place.write(place.text.slice(0, p.start) + p.next + place.text.slice(p.end));
  } catch (_e) {
    return 'locked';
  }
  figma.commitUndo();
  return 'done';
}

const TEXT_ONLY: FindKinds = { text: true, props: false, styles: false, variables: false };

function collect(at: { id: string; kind: FindKind; path: () => string; field?: string; label?: string }, text: string, pattern: Pattern, replacement: string | null, into: FindResult): void {
  const hits = findHits(text, pattern, HITS_PER_LAYER);
  if (hits.length === 0) return;
  into.total += hits.length;
  into.layers++;
  for (const hit of hits) {
    if (into.matches.length >= LIST_LIMIT) {
      into.truncated = true;
      return;
    }
    const context = contextOf(text, hit.start, hit.end);
    into.matches.push({
      id: at.id,
      kind: at.kind,
      ...(at.field === undefined ? {} : { field: at.field, label: at.label }),
      path: at.path(),
      start: hit.start,
      end: hit.end,
      before: context.before,
      match: context.match,
      after: context.after,
      raw: hit.match,
      next: replacement === null ? null : replacementFor(hit, replacement, pattern),
    });
  }
}

export const findHandlers = {
  'find.search': async (p: FindRequest): Promise<FindResult> => {
    const pattern = buildPattern(p.query, p.options);
    const kinds = { ...TEXT_ONLY, ...p.kinds };
    const result: FindResult = { matches: [], total: 0, layers: 0, truncated: false, bound: 0 };
    const add = (place: Place) => {
      if (place.bound) result.bound += findHits(place.text, pattern, 1).length;
      else collect({ id: place.id, kind: place.kind, field: place.field, label: place.label, path: () => place.path }, place.text, pattern, p.replacement, result);
    };
    if (kinds.text || kinds.props || p.names) {
      await eachNode(p.scope, (node) => {
        const path = () => fullPath(node, 4);
        if (kinds.text && node.type === 'TEXT') {
          if (showsVariable(node)) result.bound += findHits(node.characters, pattern, 1).length;
          else collect({ id: node.id, kind: 'text', path }, node.characters, pattern, p.replacement, result);
        }
        if (kinds.props) propertyPlaces(node, kinds.text).forEach(add);
        if (p.names && nameIsOwn(node)) collect({ id: node.id, kind: 'name', path }, node.name, pattern, p.replacement, result);
      });
    }
    (await filePlaces(kinds)).forEach(add);
    return result;
  },

  'find.replaceAll': async (p: FindRequest & { replacement: string }): Promise<ReplaceAllResult> => {
    const pattern = buildPattern(p.query, p.options);
    const kinds = { ...TEXT_ONLY, ...p.kinds };
    const out: ReplaceAllResult = { replaced: 0, layers: 0, missingFont: 0, lockedNames: 0, locked: 0 };
    // Everything is read before anything is written. A component passes its new text on to its instances, and reading
    // those afterwards would replace a second time when the replacement holds the search text, as in "cart" to "cart page".
    const jobs: Job[] = [];
    const renames: Job[] = [];
    const add = (place: Place) => {
      if (place.bound) return;
      const job: Job = { text: place.text, read: place.read, write: (next) => place.write(next), refused: 'locked' };
      // A property gets a new key with its new name, so names wait until the values are in.
      if (place.kind === 'prop' && place.field.indexOf('name:') === 0) renames.push(job);
      else jobs.push(job);
    };
    if (kinds.text || kinds.props || p.names) {
      await eachNode(p.scope, (node) => {
        if (kinds.text && node.type === 'TEXT' && !showsVariable(node)) {
          jobs.push({
            text: node.characters,
            read: () => node.characters,
            write: async (_next, edits) => {
              if (!(await loadFonts(node))) return false;
              applyNodeEdits(node, edits);
              return true;
            },
            refused: 'locked',
          });
        }
        if (kinds.props) propertyPlaces(node, kinds.text).forEach(add);
        if (p.names && nameIsOwn(node)) jobs.push({ text: node.name, read: () => node.name, write: (next) => void (node.name = next), refused: 'lockedNames' });
      });
    }
    (await filePlaces(kinds)).forEach(add);
    let seen = 0;
    for (const job of jobs.concat(renames)) {
      if (++seen % 400 === 0) await pause();
      const edits = replaceEdits(job.text, pattern, p.replacement, HITS_PER_LAYER);
      if (edits.length === 0) continue;
      const next = applyEdits(job.text, edits);
      try {
        // It may read right already, because its component was changed just now.
        if (job.read() !== next && (await job.write(next, edits)) === false) {
          out.missingFont++;
          continue;
        }
        out.replaced += edits.length;
        out.layers++;
      } catch (_e) {
        out[job.refused]++;
      }
    }
    if (out.replaced > 0) figma.commitUndo();
    return out;
  },

  /** Replace a single listed match, if the layer still reads the same at that spot. */
  'find.replaceOne': async (p: { id: string; kind: FindKind; field?: string; start: number; end: number; raw: string; next: string }): Promise<ReplaceOneResult> => {
    if (p.kind === 'style' || p.kind === 'variable') return writePlace(p.kind === 'style' ? await stylePlaces() : await variablePlaces(), p);
    let node: BaseNode | null = null;
    try {
      node = await figma.getNodeByIdAsync(p.id);
    } catch (_e) {
      return 'gone';
    }
    if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') return 'gone';
    if (p.kind === 'prop') return writePlace(propertyPlaces(node, false), p);
    if (p.kind === 'name') {
      if (node.name.slice(p.start, p.end) !== p.raw) return 'stale';
      try {
        node.name = node.name.slice(0, p.start) + p.next + node.name.slice(p.end);
      } catch (_e) {
        return 'locked';
      }
    } else {
      if (node.type !== 'TEXT') return 'gone';
      if (node.characters.slice(p.start, p.end) !== p.raw) return 'stale';
      if (!(await loadFonts(node))) return 'font';
      replaceRange(node, p.start, p.end, p.next);
    }
    figma.commitUndo();
    return 'done';
  },
};
