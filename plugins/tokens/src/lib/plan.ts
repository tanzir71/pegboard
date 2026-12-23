// Works out what writing a set of tokens into the file would do: which variables to create, update or leave,
// which modes to add and which references become aliases. Pure, so the UI can preview it and the sandbox can
// run the same code again on live data right before it writes.
import { kebabCase, type RGBA } from '@ofp/shared';
import { resolveValue } from './format';
import type { Token, TokenCollection, TokenSet, TokenType, TokenValue } from './model';
import { isOpacityOnly, scopesFor } from './scopes';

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
export type ImportValue = ImportLiteral | { kind: 'ref'; ref: string };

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
  values: Array<{ mode: string; value: PlannedValue; changed: boolean }>;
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
  problems: Problem[];
}

export interface PlanOptions {
  skipExisting?: boolean;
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

  const resolveRef = (ref: string, from: Entry): RefTarget | null => {
    const key = refKey(ref);
    const inImport = importRefs.get(key) || (isCssRef(ref) ? undefined : importSuffixes.get(ref));
    if (inImport && inImport.length > 0) {
      return { entry: inImport.find((e) => e.draft === from.draft) || inImport[0] };
    }
    const inFile = fileRefs.get(key);
    if (inFile && inFile.length > 0) {
      return inFile.find((h) => h.collection === from.draft.source) || inFile[0];
    }
    return null;
  };

  // 3. A token whose value is only a reference takes the type of what it points to.
  const typeOf = (entry: Entry): TokenType | null => {
    if (entry.type || entry.resolving) return entry.type;
    entry.resolving = true;
    for (const mode of Object.keys(entry.token.values)) {
      const value = entry.token.values[mode];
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
  const plan: ImportPlan = { collections: [], create: 0, update: 0, unchanged: 0, skippedExisting: 0, problems };
  for (const draft of drafts) {
    const variables: PlannedVariable[] = [];
    for (const entry of draft.entries) {
      const { token, match, name } = entry;
      const type = typeOf(entry);
      if (!type) {
        problems.push({ name, reason: 'Points to a token that is not in the import or the file, so its type is unknown' });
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
      for (const mode of Object.keys(token.values)) {
        const raw = token.values[mode];
        const label = mode === '' ? name : `${name} (${mode})`;
        let value: PlannedValue;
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
          const targetType = 'entry' in target ? typeOf(target.entry) : target.token.type;
          if (targetType !== type) {
            problems.push({ name: label, reason: `Points to a ${targetType ? TYPE_LABEL[targetType] : 'missing'} token but is a ${TYPE_LABEL[type]} itself` });
            continue;
          }
          value = 'entry' in target ? { kind: 'alias', collection: target.entry.draft.name, name: target.entry.name } : { kind: 'alias', collection: target.collection.name, name: target.token.name };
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
        values.push({ mode: mapped, value, changed });
      }
      if (values.length === 0) continue;
      const description = token.description !== '' && (!match || match.description !== token.description) ? token.description : null;
      const action = !match ? 'create' : values.some((v) => v.changed) || description !== null ? 'update' : 'unchanged';
      plan[action]++;
      variables.push({ name, type, action, description, scopes, values });
    }
    plan.collections.push({ id: draft.source ? draft.source.id : null, name: draft.name, renameDefault: draft.renameDefault, addModes: draft.addModes, variables });
  }
  return plan;
}
