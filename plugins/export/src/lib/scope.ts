// Which frames an export covers. A saved export keeps a rule, so frames added later are picked up on the next run.

export type Scope =
  /** What is selected right now. Never saved: saving turns it into one of the others. */
  | { kind: 'selection' }
  /** These layers and no others, in this order when `order` is "own". */
  | { kind: 'picked'; ids: string[] }
  /** Every frame of a page. */
  | { kind: 'page'; id: string; name: string; match: string }
  /** Every frame in a section, or in a frame that holds others. */
  | { kind: 'section'; id: string; name: string; match: string }
  /** Every frame of the file. */
  | { kind: 'file'; match: string };

/** Case does not matter, * stands for anything, and commas separate alternatives. Empty matches all. */
export function nameMatches(name: string, match: string): boolean {
  const wanted = match
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part !== '');
  if (wanted.length === 0) return true;
  const text = name.trim().toLowerCase();
  return wanted.some((part) => {
    if (part.indexOf('*') === -1) return text.indexOf(part) !== -1;
    const pieces = part.split('*').map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
    return new RegExp(`^${pieces.join('.*')}$`).test(text);
  });
}

/** "Checkout page", "Section Onboarding, named Mobile*". */
export function scopeLabel(scope: Scope): string {
  const named = 'match' in scope && scope.match.trim() !== '' ? `, named ${scope.match.trim()}` : '';
  if (scope.kind === 'page') return `Every frame on ${scope.name}${named}`;
  if (scope.kind === 'section') return `Every frame in ${scope.name}${named}`;
  if (scope.kind === 'file') return `Every frame in this file${named}`;
  if (scope.kind === 'picked') return 'Only these layers';
  return 'Selection';
}

/** The name of a variant as people know it: "Button, Primary, Large" instead of "Type=Primary, Size=Large". */
export function variantName(setName: string, variant: string): string {
  const values = variant
    .split(',')
    .map((pair) => pair.slice(pair.indexOf('=') + 1).trim())
    .filter((value) => value !== '');
  return [setName.trim()].concat(values).join('-');
}
