// Works out what writing a set of tokens into the file would do: which variables to create, update or leave,
// which modes to add and which references become aliases. Pure, so the UI can preview it and the sandbox can
// run the same code again on live data right before it writes.
import { kebabCase, type RGBA } from '@ofp/shared';
import { applyModifier, evaluate, ExprError, formulaText, parseExpr, refsIn, type ExprValue, type Modifier, type Node } from './expr';
import { resolveValue } from './format';
import type { Token, TokenCollection, TokenSet, TokenType, TokenValue } from './model';
import { isOpacityOnly, scopesFor } from './scopes';
import { buildStyle, type ParsedStyle, type StyleNames, type StyleSpec, type VarRef } from './stylespec';

export interface Problem {
  /** The token, mode or collection the problem is about. */
  name: string;
  /** A plain sentence fragment that reads after the name: "Not a number". */
  reason: string;
}

export type ImportLiteral =
  | { kind: 'color'; color: RGBA }
  /** `percent` marks a value written with a % sign, which matters for opacity. */
  | { kind: 'number'; value: number; percent?: boolean }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean };

/** A literal, or a reference as written in the file: a dotted path ("color.text.primary") or a CSS name ("--text-primary"). */
export type ImportValue =
  | ImportLiteral
  | { kind: 'ref'; ref: string }
  /** Something to work out: "{space.base} * 2". `as: 'text'` puts the references into a text instead of doing maths. */
  | { kind: 'formula'; text: string; modify?: Modifier; as?: 'text' };

/** A composite token on its way to a paint, text or effect style. */
export interface ImportStyle {
  name: string;
  refs: string[];
  /** The top-level group or token set it came from. */
  from: string;
  description: string;
  style: ParsedStyle;
}

/** A value that cannot be a variable, such as "0.02em", but that a style may still point to. */
export interface ImportExtra {
  ref: string;
  text: string;
}

export interface ImportToken {
  /** The Figma variable name to write: "color/brand/500". */
  name: string;
  /** Every way a reference in the file can point at this token. */
  refs: string[];
  /** Null when the file gives no type and the value is a reference; the plan follows the reference to find it. */
  type: TokenType | null;
  /** The type as written in the file, lower case, or ''. Used to pick scopes. */
  hint: string;
  description: string;
  /** One value per mode name. '' is the collection's default mode. */
  values: Record<string, ImportValue>;
  /** Match an existing variable even when only separators and case differ. Set for CSS, where "a-b" may be "a/b". */
  loose: boolean;
  /** Scopes to use instead of a guess from the name. */
  scopes?: string[];
}

/** Where a tool writes: an existing collection by id, or a new one by name. */
export interface CollectionTarget {
  id?: string;
  name: string;
}

export interface ImportGroup {
  /** An existing collection to write into. Falls back to the name when it is gone. */
  collectionId?: string;
  collection: string;
  tokens: ImportToken[];
}

export type PlannedValue = Exclude<ImportLiteral, { kind: 'number' }> | { kind: 'number'; value: number } | { kind: 'alias'; collection: string; name: string };

export interface PlannedVariable {
  name: string;
  type: TokenType;
  action: 'create' | 'update' | 'unchanged';
  /** Null leaves the description alone. */
  description: string | null;
  /** Applied when the variable is created. Existing variables keep their scopes. */
  scopes: string[];
  /** `formula` is set on a value that was worked out: Figma keeps the result, not the sum. */
  values: Array<{ mode: string; value: PlannedValue; changed: boolean; formula?: string }>;
}

export interface PlannedStyle {
  action: 'create' | 'update';
  spec: StyleSpec;
}

export interface PlannedCollection {
  /** Null when the collection has to be created. */
  id: string | null;
  name: string;
  /** A new collection whose file names every mode: the default mode takes the first name. */
  renameDefault: string | null;
  addModes: string[];
  variables: PlannedVariable[];
}

export interface ImportPlan {
  collections: PlannedCollection[];
  create: number;
  update: number;
  unchanged: number;
  /** Variables left alone because they exist and the caller asked to skip those. */
  skippedExisting: number;
  styles: PlannedStyle[];
  problems: Problem[];
}

export interface PlanOptions {
  skipExisting?: boolean;
  styles?: ImportStyle[];
  extras?: ImportExtra[];
  /** Styles already in the file, so one with the same name is updated instead of doubled. */
  styleNames?: StyleNames;
}

const TYPE_LABEL: Record<TokenType, string> = { color: 'colour', number: 'number', string: 'text', boolean: 'boolean' };

const looseKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const modeKey = (s: string) => kebabCase(s) || s.trim().toLowerCase();
const dotted = (name: string) => name.split('/').join('.');
const isCssRef = (ref: string) => ref.indexOf('--') === 0;
const refKey = (ref: string) => (isCssRef(ref) ? `css:${looseKey(ref)}` : ref);

/** Figma variable names cannot hold dots or braces. Also trims the spaces around each path part. */
export function safeVariableName(name: string): string {
  return name
    .split('/')
    .map((part) => part.replace(/\./g, '_').replace(/[{}]/g, '').trim())
    .filter((part) => part !== '')
    .join('/');
}

const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);

/** Colours are the same when they share a hex code, alpha included. */
export function sameColor(a: RGBA, b: RGBA): boolean {
  return byte(a.r) === byte(b.r) && byte(a.g) === byte(b.g) && byte(a.b) === byte(b.b) && byte(a.a) === byte(b.a);
}

function sameLiteral(a: PlannedValue, b: TokenValue): boolean {
  if (a.kind === 'color') return b.kind === 'color' && sameColor(a.color, b.color);
  if (a.kind === 'number') return b.kind === 'number' && Math.abs(a.value - b.value) <= 0.001;
  if (a.kind === 'string') return b.kind === 'string' && a.value === b.value;
  if (a.kind === 'boolean') return b.kind === 'boolean' && a.value === b.value;
  return false;
}

interface Draft {
  source: TokenCollection | null;
  name: string;
  entries: Entry[];
  /** Mode names in the order the tokens first use them. */
  modeOrder: string[];
  renameDefault: string | null;
  addModes: string[];
}

interface Entry {
  token: ImportToken;
  draft: Draft;
  /** The existing variable this token writes to, if there is one. */
  match: Token | null;
  name: string;
  type: TokenType | null;
  resolving: boolean;
}

type RefTarget = { entry: Entry } | { collection: TokenCollection; token: Token };

/** References that lead back to where they started. */
class LoopError extends ExprError {}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const round = (v: number) => Math.round(v * 10000) / 10000;

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function planImport(groups: ImportGroup[], existing: TokenSet, options: PlanOptions = {}): ImportPlan {
  const problems: Problem[] = [];
  const drafts: Draft[] = [];
  const draftByKey = new Map<string, Draft>();

  // 1. One draft per target collection. Groups that name the same collection are merged.
  for (const group of groups) {
    const byId = group.collectionId ? existing.collections.find((c) => c.id === group.collectionId) : undefined;
    const source = byId || existing.collections.find((c) => c.name === group.collection) || null;
    const key = source ? `id:${source.id}` : `new:${group.collection}`;
    let draft = draftByKey.get(key);
    if (!draft) {
      draft = { source, name: source ? source.name : group.collection, entries: [], modeOrder: [], renameDefault: null, addModes: [] };
      draftByKey.set(key, draft);
      drafts.push(draft);
    }
    const byName = new Map<string, Token>();
    const byKebab = new Map<string, Token[]>();
    const byLoose = new Map<string, Token[]>();
    if (source) {
      for (const t of source.tokens) {
        byName.set(t.name, t);
        push(byKebab, kebabCase(t.name), t);
        push(byLoose, looseKey(t.name), t);
      }
    }
    const taken = new Set<string>();
    for (const e of draft.entries) taken.add(e.name);
    for (const token of group.tokens) {
      let match = byName.get(token.name) || null;
      if (!match && token.loose) {
        const kebab = byKebab.get(kebabCase(token.name));
        const loose = byLoose.get(looseKey(token.name));
        if (kebab && kebab.length === 1) match = kebab[0];
        else if (loose && loose.length === 1) match = loose[0];
      }
      const name = match ? match.name : token.name;
      if (name === '') {
        problems.push({ name: token.refs[0] || '(no name)', reason: 'Has no name' });
        continue;
      }
      if (taken.has(name)) {
        problems.push({ name: token.refs[0] || name, reason: `Would write to ${name}, which another token in this import already does` });
        continue;
      }
      taken.add(name);
      draft.entries.push({ token, draft, match, name, type: token.type, resolving: false });
      for (const mode of Object.keys(token.values)) if (draft.modeOrder.indexOf(mode) === -1) draft.modeOrder.push(mode);
    }
  }

  // 2. Indexes for following references, first inside the import, then into the file.
  const importRefs = new Map<string, Entry[]>();
  const importSuffixes = new Map<string, Entry[]>();
  for (const draft of drafts) {
    for (const entry of draft.entries) {
      for (const ref of entry.token.refs) {
        push(importRefs, refKey(ref), entry);
        if (isCssRef(ref)) continue;
        // "{text.primary}" may leave out the leading group or collection name.
        let rest = ref;
        for (let dot = rest.indexOf('.'); dot !== -1; dot = rest.indexOf('.')) {
          rest = rest.slice(dot + 1);
          push(importSuffixes, rest, entry);
        }
      }
    }
  }
  const fileRefs = new Map<string, Array<{ collection: TokenCollection; token: Token }>>();
  for (const collection of existing.collections) {
    for (const token of collection.tokens) {
      const hit = { collection, token };
      push(fileRefs, `${collection.name}.${dotted(token.name)}`, hit);
      push(fileRefs, dotted(token.name), hit);
      push(fileRefs, `css:${looseKey(token.name)}`, hit);
      push(fileRefs, `css:${looseKey(collection.name + token.name)}`, hit);
    }
  }

  const resolveRef = (ref: string, from: Entry | null): RefTarget | null => {
    const key = refKey(ref);
    const inImport = importRefs.get(key) || (isCssRef(ref) ? undefined : importSuffixes.get(ref));
    if (inImport && inImport.length > 0) {
      return { entry: (from && inImport.find((e) => e.draft === from.draft)) || inImport[0] };
    }
    const inFile = fileRefs.get(key);
    if (inFile && inFile.length > 0) {
      return (from && inFile.find((h) => h.collection === from.draft.source)) || inFile[0];
    }
    return null;
  };

  const extras = new Map<string, string>();
  for (const extra of options.extras || []) {
    for (let rest = extra.ref; ; rest = rest.slice(rest.indexOf('.') + 1)) {
      if (!extras.has(rest)) extras.set(rest, extra.text);
      if (rest.indexOf('.') === -1) break;
    }
  }

  // Formulas. A value is worked out for one mode by name; '' is the default mode.
  const trees = new Map<string, Node>();
  const treeOf = (text: string): Node => {
    let tree = trees.get(text);
    if (!tree) {
      tree = parseExpr(text);
      trees.set(text, tree);
    }
    return tree;
  };
  const isDefault = (draft: Draft, mode: string): boolean => {
    if (mode === '') return true;
    const source = draft.source;
    const first = source ? source.modes.find((m) => m.id === source.defaultModeId) : null;
    const name = first ? first.name : draft.renameDefault;
    return name !== null && modeKey(name) === modeKey(mode);
  };
  /** The key of the value a token gives for a mode itself, or null when it only falls back. */
  const ownKey = (entry: Entry, mode: string): string | null => {
    const values = entry.token.values;
    if (mode in values) return mode;
    if (mode !== '') for (const key of Object.keys(values)) if (key !== '' && modeKey(key) === modeKey(mode)) return key;
    if (isDefault(entry.draft, mode)) {
      if ('' in values) return '';
      for (const key of Object.keys(values)) if (isDefault(entry.draft, key)) return key;
    }
    return null;
  };
  const fromFile = (token: Token, value: TokenValue | undefined, mode: string): ExprValue => {
    const plain = value ? resolveValue(existing, value, mode) : null;
    if (!plain || plain.kind === 'alias') throw new ExprError(`Points to ${token.name}, whose own value is missing`);
    // Figma keeps opacity as 0 to 100; formulas are written for 0 to 1.
    if (plain.kind === 'number') return { kind: 'number', value: isOpacityOnly(token.scopes) ? plain.value / 100 : plain.value, unit: '' };
    return plain;
  };
  const done = new Map<string, ExprValue | ExprError>();
  const ids = new Map<Entry, number>();
  const workEntry = (entry: Entry, mode: string, path: Entry[]): ExprValue => {
    if (path.indexOf(entry) !== -1) throw new LoopError(`Goes round in a circle: ${path.slice(path.indexOf(entry)).concat(entry).map((e) => e.name).join(' → ')}`);
    let id = ids.get(entry);
    if (id === undefined) {
      id = ids.size;
      ids.set(entry, id);
    }
    const key = `${id}\n${mode}`;
    const known = done.get(key);
    if (known instanceof ExprError) throw known;
    if (known) return known;
    try {
      let own = ownKey(entry, mode);
      const source = entry.draft.source;
      if (own === null && source && entry.match) {
        // The import does not touch this mode, so the value in the file is the one that will be there.
        const hit = source.modes.find((m) => modeKey(m.name) === modeKey(mode));
        if (hit && entry.match.values[hit.id]) return fromFile(entry.match, entry.match.values[hit.id], hit.name);
      }
      if (own === null) own = '' in entry.token.values ? '' : Object.keys(entry.token.values)[0];
      const value = workValue(entry.token.values[own], entry, mode, path.concat(entry));
      done.set(key, value);
      return value;
    } catch (err) {
      // An answer that depends on where the walk came in is not kept.
      if (err instanceof ExprError && (!(err instanceof LoopError) || path.length === 0)) done.set(key, err);
      throw err;
    }
  };
  const workRef = (ref: string, from: Entry | null, mode: string, path: Entry[]): ExprValue | null => {
    const target = resolveRef(ref, from);
    if (!target) {
      const extra = extras.get(ref);
      return extra === undefined ? null : evaluate(treeOf(extra), () => null);
    }
    if ('entry' in target) return workEntry(target.entry, mode, path);
    const c = target.collection;
    const hit = mode === '' ? undefined : c.modes.find((m) => modeKey(m.name) === modeKey(mode));
    const modeId = hit ? hit.id : c.defaultModeId;
    return fromFile(target.token, target.token.values[modeId], hit ? hit.name : mode);
  };
  const workValue = (raw: ImportValue, from: Entry | null, mode: string, path: Entry[]): ExprValue => {
    if (raw.kind === 'ref') {
      const value = workRef(raw.ref, from, mode, path);
      if (!value) throw new ExprError(`Points to ${raw.ref}, which is not in the import or the file`);
      return value;
    }
    if (raw.kind === 'number') return { kind: 'number', value: raw.value, unit: raw.percent ? '%' : '' };
    if (raw.kind !== 'formula') return raw;
    const work = (text: string) => evaluate(treeOf(text), (ref) => workRef(ref, from, mode, path));
    if (raw.as === 'text') {
      const text = raw.text.replace(/\{([^{}]+)\}/g, (_all, ref: string) => {
        const value = workRef(ref.trim(), from, mode, path);
        if (!value) throw new ExprError(`Points to ${ref.trim()}, which is not in the import or the file`);
        if (value.kind === 'color') throw new ExprError(`Puts the colour ${ref.trim()} into a text`);
        return String(value.value);
      });
      return { kind: 'string', value: text };
    }
    const base = work(raw.text);
    return raw.modify ? applyModifier(base, raw.modify, work) : base;
  };
  const refsOfValue = (raw: ImportValue): string[] => {
    if (raw.kind === 'ref') return [raw.ref];
    if (raw.kind !== 'formula') return [];
    if (raw.as === 'text') return (raw.text.match(/\{[^{}]+\}/g) || []).map((r) => r.slice(1, -1).trim());
    const out = refsIn(treeOf(raw.text));
    if (raw.modify) for (const text of [raw.modify.amount, raw.modify.color || '']) if (text !== '') out.push(...refsIn(treeOf(text)));
    return out;
  };
  /** Mode names in which something a value depends on has a value of its own. */
  const modesBehind = (raw: ImportValue, from: Entry, seen: Set<Entry | Token>, out: Set<string>): void => {
    for (const ref of refsOfValue(raw)) {
      const target = resolveRef(ref, from);
      if (!target) continue;
      const token = 'entry' in target ? target.entry : target.token;
      if (seen.has(token)) continue;
      seen.add(token);
      if ('entry' in target) {
        for (const mode of Object.keys(target.entry.token.values)) {
          if (mode !== '') out.add(mode);
          modesBehind(target.entry.token.values[mode], target.entry, seen, out);
        }
      } else if (!from.match) for (const mode of target.collection.modes) out.add(mode.name);
    }
  };

  // 3. A token whose value is only a reference takes the type of what it points to.
  const typeOf = (entry: Entry): TokenType | null => {
    if (entry.type || entry.resolving) return entry.type;
    entry.resolving = true;
    for (const mode of Object.keys(entry.token.values)) {
      const value = entry.token.values[mode];
      if (value.kind === 'formula') {
        try {
          entry.type = workEntry(entry, mode, []).kind;
          break;
        } catch (err) {
          if (!(err instanceof ExprError)) throw err;
          continue;
        }
      }
      if (value.kind !== 'ref') {
        entry.type = value.kind;
        break;
      }
      const target = resolveRef(value.ref, entry);
      const found = target ? ('entry' in target ? typeOf(target.entry) : target.token.type) : null;
      if (found) {
        entry.type = found;
        break;
      }
    }
    if (!entry.type && entry.match) entry.type = entry.match.type;
    entry.resolving = false;
    return entry.type;
  };

  // 4. Modes. '' is the default mode; named modes match the collection's modes whatever their case or separators.
  for (const draft of drafts) {
    if (draft.source || draft.modeOrder.indexOf('') !== -1) continue;
    draft.renameDefault = draft.modeOrder.length > 0 ? draft.modeOrder[0] : null;
  }
  const finalMode = (draft: Draft, mode: string): string => {
    if (mode === '') return '';
    const key = modeKey(mode);
    if (draft.source) {
      const hit = draft.source.modes.find((m) => modeKey(m.name) === key);
      if (hit) return hit.name;
    } else if (draft.renameDefault !== null && modeKey(draft.renameDefault) === key) {
      return draft.renameDefault;
    }
    const added = draft.addModes.find((m) => modeKey(m) === key);
    if (added) return added;
    draft.addModes.push(mode);
    return mode;
  };
  const currentValue = (draft: Draft, token: Token, mode: string): { value: TokenValue | undefined; modeName: string } => {
    const source = draft.source as TokenCollection;
    const hit = mode === '' ? source.modes.find((m) => m.id === source.defaultModeId) : source.modes.find((m) => m.name === mode);
    return hit ? { value: token.values[hit.id], modeName: hit.name } : { value: undefined, modeName: mode };
  };

  // 5. The variables themselves.
  const plan: ImportPlan = { collections: [], create: 0, update: 0, unchanged: 0, skippedExisting: 0, styles: [], problems };
  /** Why a token goes nowhere: the reason its own value or reference failed. */
  const reasonFor = (entry: Entry): string | null => {
    for (const mode of Object.keys(entry.token.values)) {
      try {
        workEntry(entry, mode, []);
      } catch (err) {
        if (err instanceof LoopError || (err instanceof ExprError && entry.token.values[mode].kind === 'formula')) return err.message;
      }
    }
    return null;
  };
  for (const draft of drafts) {
    const variables: PlannedVariable[] = [];
    for (const entry of draft.entries) {
      const { token, match, name } = entry;
      const type = typeOf(entry);
      if (!type) {
        problems.push({ name, reason: reasonFor(entry) || 'Points to a token that is not in the import or the file, so its type is unknown' });
        continue;
      }
      if (match && match.type !== type) {
        problems.push({ name, reason: `Is a ${TYPE_LABEL[match.type]} variable in the file but a ${TYPE_LABEL[type]} token here` });
        continue;
      }
      if (match && options.skipExisting) {
        plan.skippedExisting++;
        continue;
      }
      const scopes = match ? match.scopes.slice() : token.scopes ? token.scopes.slice() : scopesFor(type, name, token.hint);
      const opacity = type === 'number' && isOpacityOnly(scopes);
      const values: PlannedVariable['values'] = [];
      const given = Object.keys(token.values);
      // A formula cannot follow a mode switch the way an alias does, so it is worked out again for every mode in
      // which something it reads from is different. Only for modes the collection has anyway.
      const extra: string[] = [];
      const formulas = given.filter((m) => token.values[m].kind === 'formula');
      if (formulas.length > 0) {
        const behind = new Set<string>();
        for (const m of formulas) modesBehind(token.values[m], entry, new Set<Entry | Token>([entry]), behind);
        const has = (draft.source ? draft.source.modes.map((m) => m.name) : []).concat(draft.modeOrder);
        behind.forEach((m) => {
          if (ownKey(entry, m) === null && !isDefault(draft, m) && has.some((h) => modeKey(h) === modeKey(m)) && !extra.some((e) => modeKey(e) === modeKey(m))) extra.push(m);
        });
      }
      for (const mode of given.concat(extra)) {
        const own = mode in token.values;
        const raw = token.values[own ? mode : '' in token.values ? '' : given[0]];
        const label = mode === '' ? name : `${name} (${mode})`;
        let value: PlannedValue;
        let formula: string | undefined;
        if (raw.kind === 'ref') {
          const target = resolveRef(raw.ref, entry);
          if (!target) {
            problems.push({ name: label, reason: `Points to ${raw.ref}, which is not in the import or the file` });
            continue;
          }
          if ('entry' in target && target.entry === entry) {
            problems.push({ name: label, reason: 'Points to itself' });
            continue;
          }
          let loop: string | null = null;
          try {
            workEntry(entry, mode, []);
          } catch (err) {
            if (err instanceof LoopError) loop = err.message;
          }
          if (loop !== null) {
            problems.push({ name: label, reason: loop });
            continue;
          }
          const targetType = 'entry' in target ? typeOf(target.entry) : target.token.type;
          if (targetType !== type) {
            problems.push({ name: label, reason: `Points to a ${targetType ? TYPE_LABEL[targetType] : 'missing'} token but is a ${TYPE_LABEL[type]} itself` });
            continue;
          }
          value = 'entry' in target ? { kind: 'alias', collection: target.entry.draft.name, name: target.entry.name } : { kind: 'alias', collection: target.collection.name, name: target.token.name };
        } else if (raw.kind === 'formula') {
          let result: ExprValue;
          try {
            result = workValue(raw, entry, mode, [entry]);
          } catch (err) {
            if (!(err instanceof ExprError)) throw err;
            if (own) problems.push({ name: label, reason: err instanceof LoopError ? err.message : `Cannot be worked out: ${lowerFirst(err.message)}` });
            continue;
          }
          if (result.kind !== type) {
            if (own) problems.push({ name: label, reason: `Comes to a ${TYPE_LABEL[result.kind]} but is a ${TYPE_LABEL[type]} token` });
            continue;
          }
          if (result.kind === 'number') {
            if (result.unit !== '' && result.unit !== 'px' && result.unit !== '%') {
              if (own) problems.push({ name: label, reason: `Comes to ${round(result.value)}${result.unit}, which has no fixed pixel value` });
              continue;
            }
            value = { kind: 'number', value: round(opacity && result.unit !== '%' && Math.abs(result.value) <= 1 ? result.value * 100 : result.value) };
          } else value = result;
          formula = formulaText(raw.text, raw.modify);
        } else if (raw.kind !== type) {
          problems.push({ name: label, reason: `Holds a ${TYPE_LABEL[raw.kind]} value but is a ${TYPE_LABEL[type]} token` });
          continue;
        } else if (raw.kind === 'number') {
          // Token files write opacity as 0 to 1; Figma keeps it as 0 to 100.
          value = { kind: 'number', value: opacity && !raw.percent && Math.abs(raw.value) <= 1 ? raw.value * 100 : raw.value };
        } else {
          value = raw;
        }
        const mapped = finalMode(draft, mode);
        let changed = true;
        if (match) {
          const current = currentValue(draft, match, mapped);
          if (current.value) {
            if (value.kind === 'alias') {
              changed = !(current.value.kind === 'alias' && current.value.name === value.name && current.value.collection === value.collection);
            } else {
              // A literal that equals what an alias already resolves to leaves the alias in place.
              const concrete = current.value.kind === 'alias' ? resolveValue(existing, current.value, current.modeName) : current.value;
              changed = !(concrete && sameLiteral(value, concrete));
            }
          }
        }
        values.push(formula === undefined ? { mode: mapped, value, changed } : { mode: mapped, value, changed, formula });
      }
      if (values.length === 0) continue;
      const description = token.description !== '' && (!match || match.description !== token.description) ? token.description : null;
      const action = !match ? 'create' : values.some((v) => v.changed) || description !== null ? 'update' : 'unchanged';
      variables.push({ name, type, action, description, scopes, values });
    }
    plan.collections.push({ id: draft.source ? draft.source.id : null, name: draft.name, renameDefault: draft.renameDefault, addModes: draft.addModes, variables });
  }

  // 6. An alias to a token that turned out to be unusable has nothing to point at, and neither has one pointing at that.
  const inFile = new Set<string>();
  for (const c of existing.collections) for (const t of c.tokens) inFile.add(`${c.name}\n${t.name}`);
  const planned = () => {
    const names = new Set<string>();
    for (const c of plan.collections) for (const v of c.variables) names.add(`${c.name}\n${v.name}`);
    return names;
  };
  for (let names = planned(), again = true; again; names = planned()) {
    again = false;
    for (const c of plan.collections) {
      for (const v of c.variables) {
        v.values = v.values.filter(({ value, mode }) => {
          if (value.kind !== 'alias') return true;
          const key = `${value.collection}\n${value.name}`;
          if (names.has(key) || inFile.has(key)) return true;
          problems.push({ name: mode === '' ? v.name : `${v.name} (${mode})`, reason: `Points to ${value.name}, which could not be read` });
          return false;
        });
      }
      const left = c.variables.filter((v) => v.values.length > 0);
      if (left.length !== c.variables.length) again = true;
      c.variables = left;
    }
  }
  for (const c of plan.collections) for (const v of c.variables) plan[v.action]++;

  // 7. Composite tokens as styles, with every field that is one reference bound to its variable.
  const styles = options.styles || [];
  if (styles.length > 0) {
    const byRef = new Map<string, ParsedStyle>();
    for (const style of styles) {
      for (const ref of style.refs) {
        for (let rest = ref; ; rest = rest.slice(rest.indexOf('.') + 1)) {
          if (!byRef.has(refKey(rest))) byRef.set(refKey(rest), style.style);
          if (isCssRef(rest) || rest.indexOf('.') === -1) break;
        }
      }
    }
    const names = planned();
    const known = options.styleNames || { text: [], effect: [], paint: [] };
    const ctx = {
      work: (text: string) => evaluate(treeOf(text), (ref) => workRef(ref, null, '', [])),
      variable: (text: string): VarRef | null => {
        const m = /^\{([^{}]+)\}$|^var\(\s*(--[^\s,)]+)\s*\)$|^\$([\w-]+(?:\.[\w-]+)*)$/.exec(text.trim());
        const target = m ? resolveRef((m[1] || m[2] || m[3]).trim(), null) : null;
        if (!target) return null;
        const ref = 'entry' in target ? { collection: target.entry.draft.name, name: target.entry.name } : { collection: target.collection.name, name: target.token.name };
        return names.has(`${ref.collection}\n${ref.name}`) || inFile.has(`${ref.collection}\n${ref.name}`) ? ref : null;
      },
      style: (ref: string) => byRef.get(refKey(ref)) || null,
    };
    for (const style of styles) {
      try {
        const spec = buildStyle(style.name, style.description, style.style, ctx);
        plan.styles.push({ action: known[spec.kind].indexOf(spec.name) === -1 ? 'create' : 'update', spec });
      } catch (err) {
        if (!(err instanceof ExprError)) throw err;
        problems.push({ name: style.name, reason: err.message });
      }
    }
  }
  return plan;
}
