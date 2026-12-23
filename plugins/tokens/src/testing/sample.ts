// Variables the tests share.
import { parseColor } from '../lib/colorparse';
import type { VarFile, VarInfo, VarType, VarValue } from '../lib/vars';

export const col = (hex: string): VarValue => ({ kind: 'color', color: parseColor(hex)! });
export const n = (value: number): VarValue => ({ kind: 'number', value });
export const to = (id: string): VarValue => ({ kind: 'alias', id });
export const v = (id: string, name: string, collectionId: string, values: Record<string, VarValue>, extra: Partial<VarInfo> = {}): VarInfo => {
  const first = values[Object.keys(values)[0]];
  return { id, name, type: (extra.type || (first.kind === 'alias' ? 'color' : first.kind)) as VarType, collectionId, description: '', scopes: ['ALL_SCOPES'], hidden: false, syntax: {}, values, ...extra };
};

/** Primitives with one mode, a theme with two, and a spare collection. */
export const sampleFile = (): VarFile => ({
  collections: [
    { id: 'prim', name: 'Primitives', modes: [{ id: 'p', name: 'Value' }], defaultModeId: 'p' },
    { id: 'theme', name: 'Theme', modes: [{ id: 'l', name: 'Light' }, { id: 'd', name: 'Dark' }], defaultModeId: 'l' },
  ],
  variables: [
    v('ink', 'gray/900', 'prim', { p: col('#111111') }),
    v('paper', 'gray/50', 'prim', { p: col('#FAFAFA') }),
    v('ink2', 'black/soft', 'prim', { p: col('#111111') }),
    v('s4', 'space/4', 'prim', { p: n(16) }, { scopes: ['GAP'] }),
    v('text', 'text/primary', 'theme', { l: to('ink'), d: to('paper') }),
    v('icon', 'icon/primary', 'theme', { l: to('ink'), d: to('paper') }),
    v('raw', 'text/raw', 'theme', { l: col('#111111'), d: col('#FAFAFA') }),
    v('lost', 'text/lost', 'theme', { l: to('gone'), d: to('ink') }),
  ],
  outside: [{ id: 'lib', name: 'brand/500', collection: 'Library', type: 'color', value: col('#6A4366') }],
  overrideRefs: [],
});
