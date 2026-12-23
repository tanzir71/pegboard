import { describe, expect, it } from 'vitest';
import { LlmError } from './llm';
import { DEFAULT_REWRITE, REWRITE_CHUNK, REWRITE_SYSTEM, limitsFor, readVersions, rewritable, rewriteChunks, rewriteUser, runRewrite, type RewriteLayer, type RewriteOptions } from './rewrite';
import type { StyleGuide } from './style-guide';

const layer = (id: string, text: string, extra: Partial<RewriteLayer> = {}): RewriteLayer => ({ id, name: 'Label', path: `Cart / ${id}`, text, room: null, ...extra });
const options = (patch: Partial<RewriteOptions> = {}): RewriteOptions => ({ ...DEFAULT_REWRITE, ...patch });
const GUIDE: StyleGuide = { voice: 'Warm', use: 'basket', avoid: 'cart', on: true };

describe('limits', () => {
  const boxed = layer('a', 'Continue to checkout now', { room: { lines: 1, characters: 18, fixed: true } });
  const growing = layer('b', 'We send a receipt', { room: { lines: 2, characters: 60, fixed: false } });
  it('come from the box', () => {
    expect(limitsFor(boxed, options())).toEqual({ characters: 18, lines: 1 });
    expect(limitsFor(growing, options())).toEqual({ characters: 60, lines: 2 });
    expect(limitsFor(layer('c', 'Hi'), options())).toEqual({});
  });
  it('let a box that grows take longer text, and one that does not stay as it is', () => {
    expect(limitsFor(growing, options({ task: 'lengthen' }))).toEqual({});
    expect(limitsFor(boxed, options({ task: 'lengthen' }))).toEqual({ characters: 18, lines: 1 });
  });
  it('ask for less when shortening', () => {
    // 24 characters now: 70% is 16, which is tighter than the 18 of the box.
    expect(limitsFor(boxed, options({ task: 'shorten' }))).toEqual({ characters: 16, lines: 1 });
    expect(limitsFor(boxed, options({ task: 'shorten', limit: 'characters', max: 12 }))).toEqual({ characters: 12 });
    expect(limitsFor(growing, options({ limit: 'lines', max: 1 }))).toEqual({ lines: 1, characters: 30 });
  });
});

describe('the request', () => {
  it('says what to do, with the guide, the limits and what was shown before', () => {
    const slots = rewriteChunks([layer('a', 'Your cart is empty', { room: { lines: 1, characters: 20, fixed: true } })], 'tone')[0];
    expect(rewriteUser({ options: options({ task: 'tone', tone: 'playful', count: 3 }), guide: GUIDE, slots, seen: { a: ['Nothing here yet'] } }).split('\n')).toEqual([
      'Rewrite each text in another tone: playful: light, with a small surprise in the wording, never at the reader’s expense.',
      'Versions per layer: 3',
      '',
      'Style guide of this product:',
      '- Voice: Warm',
      '- Preferred words: basket',
      '- Words to avoid: cart',
      '',
      'Layers, as JSON:',
      '[{"id":"t1","layer":"Cart / a","text":"Your cart is empty","maxCharacters":20,"maxLines":1,"alreadyShown":["Nothing here yet"]}]',
    ]);
    expect(rewriteUser({ options: options({ task: 'brief', brief: ' three pricing plan names ' }), guide: null, slots }).split('\n')[0]).toBe('Write new copy from this brief: three pricing plan names');
    for (const phrase of ['{name}', '<x1>', 'words to avoid', 'one set']) expect(REWRITE_SYSTEM).toContain(phrase);
  });
  it('skips numbers, except when a brief fills them', () => {
    const layers = [layer('a', '$1,200.00'), layer('b', 'Save')];
    expect(rewritable(layers, 'rewrite').map((l) => l.id)).toEqual(['b']);
    expect(rewritable(layers, 'brief').map((l) => l.id)).toEqual(['a', 'b']);
  });
});

describe('the reply', () => {
  it('drops repeats and blanks, and flags what is wrong with the rest', () => {
    const slots = rewriteChunks([layer('a', 'Hi {name}, view cart', { room: { lines: 1, characters: 20, fixed: true } })], 'rewrite')[0];
    const versions = readVersions(
      { options: options(), guide: GUIDE, slots },
      { items: [{ id: 't1', options: ['Hi {name}, view cart', 'Hi {name}, see basket', ' ', 'See basket', 'See basket', 'Hi {name}, open cart'] }] },
    ).a;
    expect(versions.map((v) => [v.text, v.over, v.placeholder, v.avoided])).toEqual([
      ['Hi {name}, see basket', 1, false, []],
      ['See basket', 0, true, []],
      ['Hi {name}, open cart', 0, false, ['cart']],
    ]);
  });
  it('keeps style marks when they are right and says so when they are not', () => {
    const slots = rewriteChunks([layer('a', 'Read the terms', { marked: 'Read the <x1>terms</x1>' })], 'rewrite')[0];
    const versions = readVersions({ options: options(), guide: null, slots }, { items: [{ id: 't1', options: ['See the <x1>terms</x1>', 'Check the terms'] }] }).a;
    expect(versions.map((v) => [v.marked, v.text, v.oneStyle])).toEqual([
      ['See the <x1>terms</x1>', 'See the terms', false],
      ['Check the terms', 'Check the terms', true],
    ]);
  });
});

describe('the run', () => {
  const many = Array.from({ length: REWRITE_CHUNK * 2 + 1 }, (_, i) => layer(`n${i}`, `Label ${String.fromCharCode(97 + i)}`));
  it('loses only the layers of a request that failed', async () => {
    let n = 0;
    const out = await runRewrite({
      layers: many,
      options: options(),
      guide: null,
      ask: async (request) => {
        if (++n === 2) throw new LlmError('Rate limit reached.', true);
        const slots = JSON.parse(request.user.split('\n').pop() as string) as Array<{ id: string; text: string }>;
        return { items: slots.map((s) => ({ id: s.id, options: [`${s.text} again`] })) };
      },
    });
    expect(Object.keys(out.versions)).toHaveLength(REWRITE_CHUNK + 1);
    expect(out.versions.n0[0].text).toBe('Label a again');
    expect(out.failures).toEqual([{ message: 'Rate limit reached.', layers: REWRITE_CHUNK }]);
  });
  it('stops at once when the key is refused, and asks for a brief when there is none', async () => {
    let n = 0;
    const out = await runRewrite({
      layers: many,
      options: options(),
      guide: null,
      ask: async () => {
        n++;
        throw new LlmError('That API key was not accepted.');
      },
    });
    expect([n, out.stopped]).toEqual([1, 'That API key was not accepted.']);
    await expect(runRewrite({ layers: many, options: options({ task: 'brief' }), guide: null, ask: async () => ({ items: [] }) })).rejects.toThrow('Write a short brief first.');
  });
});
