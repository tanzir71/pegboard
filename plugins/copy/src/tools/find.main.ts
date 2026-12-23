// Find and replace, sandbox side: walk the scope, list matches with context, and replace one or all.
// The matching itself lives in lib/find.ts.
import { insideInstance, loadFonts, pause, walk } from '@ofp/sandbox';
import { applyEdits } from '../lib/edits';
import { buildPattern, contextOf, findHits, replaceEdits, replacementFor, type FindOptions, type Pattern } from '../lib/find';
import { fullPath, scopeParts, type Scope } from '../sandbox/scope';
import { applyNodeEdits, replaceRange } from '../sandbox/text';

export interface FindRequest {
  query: string;
  options: FindOptions;
  /** Also search layer names. */
  names: boolean;
  scope: Scope;
  /** When set, each match also reports what it would become. */
  replacement: string | null;
}

export interface FindMatch {
  id: string;
  kind: 'text' | 'name';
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
}

export interface ReplaceAllResult {
  replaced: number;
  layers: number;
  /** Text layers skipped because a font they use is not installed. */
  missingFont: number;
  /** Layer names that could not be changed. */
  lockedNames: number;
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

function collect(node: SceneNode, kind: 'text' | 'name', text: string, pattern: Pattern, replacement: string | null, into: FindResult): void {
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
      id: node.id,
      kind,
      path: fullPath(node, 4),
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
    const result: FindResult = { matches: [], total: 0, layers: 0, truncated: false };
    await eachNode(p.scope, (node) => {
      if (node.type === 'TEXT') collect(node, 'text', node.characters, pattern, p.replacement, result);
      if (p.names && nameIsOwn(node)) collect(node, 'name', node.name, pattern, p.replacement, result);
    });
    return result;
  },

  'find.replaceAll': async (p: FindRequest & { replacement: string }): Promise<ReplaceAllResult> => {
    const pattern = buildPattern(p.query, p.options);
    const out: ReplaceAllResult = { replaced: 0, layers: 0, missingFont: 0, lockedNames: 0 };
    await eachNode(p.scope, async (node) => {
      let touched = false;
      if (node.type === 'TEXT') {
        const edits = replaceEdits(node.characters, pattern, p.replacement, HITS_PER_LAYER);
        if (edits.length > 0) {
          if (await loadFonts(node)) {
            applyNodeEdits(node, edits);
            out.replaced += edits.length;
            touched = true;
          } else {
            out.missingFont++;
          }
        }
      }
      if (p.names && nameIsOwn(node)) {
        const edits = replaceEdits(node.name, pattern, p.replacement, HITS_PER_LAYER);
        if (edits.length > 0) {
          try {
            node.name = applyEdits(node.name, edits);
            out.replaced += edits.length;
            touched = true;
          } catch (_e) {
            out.lockedNames++;
          }
        }
      }
      if (touched) out.layers++;
    });
    if (out.replaced > 0) figma.commitUndo();
    return out;
  },

  /** Replace a single listed match, if the layer still reads the same at that spot. */
  'find.replaceOne': async (p: { id: string; kind: 'text' | 'name'; start: number; end: number; raw: string; next: string }): Promise<ReplaceOneResult> => {
    let node: BaseNode | null = null;
    try {
      node = await figma.getNodeByIdAsync(p.id);
    } catch (_e) {
      return 'gone';
    }
    if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') return 'gone';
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
