// Only the parts of llm.ts that run without the network. The API is never called from tests.
import { describe, expect, it } from 'vitest';
import { DEFAULT_MODEL, EMPTY_SETTINGS, LlmError, MODELS, SETTINGS_KEY, askJson, chunk } from './llm';

describe('chunk', () => {
  it('splits a list into groups of the given size, the last one shorter', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk(['a', 'b'], 40)).toEqual([['a', 'b']]);
    expect(chunk([], 40)).toEqual([]);
  });
  it('treats a size below one as one', () => {
    expect(chunk([1, 2, 3], 0)).toEqual([[1], [2], [3]]);
  });
});

describe('settings', () => {
  it('start empty, with a default model that is on the list', () => {
    expect(EMPTY_SETTINGS).toEqual({ apiKey: '', model: DEFAULT_MODEL });
    expect(MODELS.map((m) => m.value)).toContain(DEFAULT_MODEL);
    expect(SETTINGS_KEY).toBe('llm.settings');
  });
  it('refuses to send anything without a key, before any request is made', async () => {
    const schema = { type: 'object' as const, properties: {}, required: [], additionalProperties: false };
    await expect(askJson({ apiKey: '   ', model: DEFAULT_MODEL }, { system: 's', user: 'u', schema })).rejects.toThrow('Add your Claude API key first.');
    await expect(askJson(EMPTY_SETTINGS, { system: 's', user: 'u', schema })).rejects.toBeInstanceOf(LlmError);
  });
});
