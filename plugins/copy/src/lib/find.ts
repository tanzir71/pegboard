// Find and replace: building the pattern, finding matches, and working out what each one becomes.
// Pure functions shared by the panel (to check a pattern as you type) and the sandbox (to search and replace).
import { escapeRegExp } from '@ofp/shared';
import { isWordChar, type TextEdit } from './edits';

export interface FindOptions {
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
}

export interface Pattern {
  re: RegExp;
  wholeWord: boolean;
  /** In regex mode the replacement may use $1, $&, $<name> and \n. Otherwise it is taken literally. */
  regex: boolean;
}

export interface Hit {
  start: number;
  end: number;
  match: string;
  /** Capture groups 1 and up. An unmatched group is an empty string. */
  groups: string[];
  named: Record<string, string> | null;
}

/** Build the search pattern. Throws an Error with a sentence that can be shown as it is. */
export function buildPattern(query: string, options: FindOptions): Pattern {
  if (query === '') throw new Error('Type something to find.');
  const flags = `gm${options.matchCase ? '' : 'i'}`;
  if (!options.regex) return { re: new RegExp(escapeRegExp(query), flags), wholeWord: options.wholeWord, regex: false };
  let re: RegExp;
  try {
    // Unicode mode treats emoji and other astral characters as one character.
    re = new RegExp(query, `${flags}u`);
  } catch (_strict) {
    try {
      // Some everyday patterns (an escaped dash, say) are only valid without it.
      re = new RegExp(query, flags);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const at = raw.lastIndexOf(': ');
      const detail = (at === -1 ? raw : raw.slice(at + 2)).replace(/\.$/, '');
      throw new Error(`That pattern is not valid${detail ? `: ${detail.charAt(0).toLowerCase()}${detail.slice(1)}` : ''}. Check for an unclosed bracket or a stray backslash.`);
    }
  }
  return { re, wholeWord: options.wholeWord, regex: true };
}

/** The message for an invalid pattern, or null when it is fine. An empty query is not an error. */
export function patternError(query: string, options: FindOptions): string | null {
  if (query === '') return null;
  try {
    buildPattern(query, options);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'That pattern is not valid.';
  }
}

function isWholeWord(text: string, start: number, end: number): boolean {
  if (end === start) return false;
  const before = start > 0 ? text[start - 1] : '';
  const after = end < text.length ? text[end] : '';
  return !isWordChar(before) && !isWordChar(after);
}

/** Step past one character, or two when it is a surrogate pair. */
function stepAfter(text: string, index: number): number {
  const code = text.charCodeAt(index);
  return index + (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length ? 2 : 1);
}

/** Every match in reading order, never overlapping. Stops at `limit`. */
export function findHits(text: string, pattern: Pattern, limit = Infinity): Hit[] {
  const re = new RegExp(pattern.re.source, pattern.re.flags);
  const hits: Hit[] = [];
  let from = 0;
  while (hits.length < limit && from <= text.length) {
    re.lastIndex = from;
    const m = re.exec(text);
    if (!m) break;
    const start = m.index;
    const end = start + m[0].length;
    if (pattern.wholeWord && !isWholeWord(text, start, end)) {
      from = stepAfter(text, start);
      continue;
    }
    const groups: string[] = [];
    for (let g = 1; g < m.length; g++) groups.push(m[g] === undefined ? '' : m[g]);
    let named: Record<string, string> | null = null;
    if (m.groups) {
      named = {};
      for (const key of Object.keys(m.groups)) named[key] = m.groups[key] === undefined ? '' : m.groups[key];
    }
    hits.push({ start, end, match: m[0], groups, named });
    // An empty match must still move forward, or the loop would never end.
    from = end > start ? end : stepAfter(text, end);
  }
  return hits;
}

/**
 * Fill in a replacement template for one match: $1 to $99, $&, $<name>, $$ for a dollar sign,
 * and \n, \t, \\ for a line break, a tab and a backslash. A reference to a group that does not exist stays as typed.
 */
export function expandReplacement(template: string, hit: Hit): string {
  let out = '';
  for (let i = 0; i < template.length; i++) {
    const ch = template[i];
    const next = template[i + 1];
    if (ch === '\\' && (next === 'n' || next === 't' || next === '\\')) {
      out += next === 'n' ? '\n' : next === 't' ? '\t' : '\\';
      i++;
      continue;
    }
    if (ch !== '$' || next === undefined) {
      out += ch;
      continue;
    }
    if (next === '$') {
      out += '$';
      i++;
    } else if (next === '&') {
      out += hit.match;
      i++;
    } else if (next === '<') {
      const close = template.indexOf('>', i + 2);
      const name = close === -1 ? '' : template.slice(i + 2, close);
      if (close !== -1 && hit.named && Object.prototype.hasOwnProperty.call(hit.named, name)) {
        out += hit.named[name];
        i = close;
      } else {
        out += ch;
      }
    } else if (next >= '0' && next <= '9') {
      const two = template.slice(i + 1, i + 3);
      const twoDigit = /^\d\d$/.test(two) ? parseInt(two, 10) : 0;
      const oneDigit = parseInt(next, 10);
      if (twoDigit >= 1 && twoDigit <= hit.groups.length) {
        out += hit.groups[twoDigit - 1];
        i += 2;
      } else if (oneDigit >= 1 && oneDigit <= hit.groups.length) {
        out += hit.groups[oneDigit - 1];
        i++;
      } else {
        out += ch;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

/** What one match turns into. */
export function replacementFor(hit: Hit, template: string, pattern: Pattern): string {
  return pattern.regex ? expandReplacement(template, hit) : template;
}

/** The edits that replace every match in `text`. Matches that would not change are left out. */
export function replaceEdits(text: string, pattern: Pattern, template: string, limit = Infinity): TextEdit[] {
  const edits: TextEdit[] = [];
  for (const hit of findHits(text, pattern, limit)) {
    const next = replacementFor(hit, template, pattern);
    if (next !== hit.match) edits.push({ start: hit.start, end: hit.end, text: next });
  }
  return edits;
}

export interface Context {
  before: string;
  match: string;
  after: string;
}

const flat = (s: string) => s.replace(/\s+/g, ' ');

/** A match with a little text on either side, on one line, for a result row. */
export function contextOf(text: string, start: number, end: number, radius = 24): Context {
  const from = Math.max(0, start - radius);
  const to = Math.min(text.length, end + radius);
  const match = text.slice(start, end);
  const lead = flat(text.slice(from, start));
  const tail = flat(text.slice(end, to));
  return {
    before: from > 0 ? `…${lead.replace(/^ /, '')}` : lead,
    match: match.length > 80 ? `${flat(match.slice(0, 78))}…` : flat(match),
    after: to < text.length ? `${tail.replace(/ $/, '')}…` : tail,
  };
}
