import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveScope } from './common.main';

/** A page with one selected layer and one other layer. Ids that are not on it resolve to null, as in Figma. */
function stubFigma() {
  const page: Record<string, unknown> = { type: 'PAGE', id: '0:1', parent: null };
  const layer = (id: string) => ({ id, name: `Layer ${id}`, type: 'FRAME', removed: false, parent: page });
  const a = layer('1:1');
  const b = layer('1:2');
  page.children = [a, b];
  page.selection = [b];
  vi.stubGlobal('figma', {
    currentPage: page,
    getNodeByIdAsync: async (id: string) => [a, b].find((n) => n.id === id) ?? null,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('resolveScope', () => {
  it('falls back to the selection when the scanned layer is gone', async () => {
    stubFigma();
    const { roots } = await resolveScope(['9:9']);
    expect(roots.map((n) => n.id)).toEqual(['1:2']);
  });

  it('returns nothing instead when the layers are about to be changed', async () => {
    stubFigma();
    const { roots } = await resolveScope(['9:9'], true);
    expect(roots).toEqual([]);
  });

  it('keeps the listed layers that are still there', async () => {
    stubFigma();
    const { roots } = await resolveScope(['1:1', '9:9'], true);
    expect(roots.map((n) => n.id)).toEqual(['1:1']);
  });
});
