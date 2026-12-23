import { describe, expect, it } from 'vitest';
import { applyEdits, locateSpan } from './edits';
import { LlmError } from './llm';
import {
  PROOFREAD_SCHEMA,
  PROOFREAD_SYSTEM,
  buildProofUnits,
  countKinds,
  fixesFor,
  groupIssues,
  proofChunks,
  proofreadUser,
  readIssues,
  runProofread,
  statusesFrom,
  worthChecking,
  type ProofLayer,
  type ProofReply,
  type ProofUnit,
} from './proofread';

const LAYERS: ProofLayer[] = [
  { id: '1:1', path: 'Hero / Title', text: 'We recieve orders daily' },
  { id: '1:2', path: 'Hero / Button', text: 'Learn more' },
  { id: '1:3', path: 'Stats / Value', text: '42%' },
  { id: '2:2', path: 'Footer / Button', text: 'Learn more' },
  { id: '2:3', path: 'Footer / Note', text: 'Their is no fee , ever.' },
  { id: '2:4', path: 'Footer / Mark', text: '•' },
];

describe('buildProofUnits', () => {
  it('checks each distinct string once and remembers every layer that holds it', () => {
    expect(buildProofUnits(LAYERS)).toEqual([
      { key: 't1', text: 'We recieve orders daily', layers: [{ id: '1:1', path: 'Hero / Title' }] },
      {
        key: 't2',
        text: 'Learn more',
        layers: [
          { id: '1:2', path: 'Hero / Button' },
          { id: '2:2', path: 'Footer / Button' },
        ],
      },
      { key: 't3', text: 'Their is no fee , ever.', layers: [{ id: '2:3', path: 'Footer / Note' }] },
    ]);
  });
  it('skips numbers, symbols, placeholders and single characters', () => {
    for (const text of ['42%', '•', 'A', '{count}', '', ' ']) expect(worthChecking(text), text).toBe(false);
    for (const text of ['Ok', 'Save {count} files', '保存する']) expect(worthChecking(text), text).toBe(true);
  });
});

describe('proofChunks', () => {
  const unit = (n: number, length: number): ProofUnit => ({ key: `t${n}`, text: 'x'.repeat(length), layers: [] });
  it('caps a request at forty strings', () => {
    const units = Array.from({ length: 85 }, (_, i) => unit(i + 1, 10));
    expect(proofChunks(units).map((c) => c.length)).toEqual([40, 40, 5]);
  });
  it('also splits by size and gives a long string its own request', () => {
    const units = [unit(1, 3000), unit(2, 3000), unit(3, 3000), unit(4, 9000), unit(5, 100)];
    expect(proofChunks(units, 40, 8000).map((c) => c.map((u) => u.key))).toEqual([['t1', 't2'], ['t3'], ['t4'], ['t5']]);
  });
  it('returns nothing for nothing', () => {
    expect(proofChunks([])).toEqual([]);
  });
});

describe('the request', () => {
  it('states the language and the style switch and sends ids with the text', () => {
    const units = buildProofUnits(LAYERS).slice(0, 2);
    expect(proofreadUser('English (UK)', false, units)).toBe(
      ['Language of the copy: English (UK)', 'Style suggestions: not wanted', '', 'Strings to check, as JSON:', '[{"id":"t1","text":"We recieve orders daily"},{"id":"t2","text":"Learn more"}]'].join('\n'),
    );
    expect(proofreadUser('  ', true, [])).toBe('Language of the copy: English\nStyle suggestions: wanted\n\nStrings to check, as JSON:\n[]');
  });
  it('tells the model how to quote the span and what to leave alone', () => {
    for (const phrase of ['character for character', 'occur only once', 'spelling, grammar, punctuation or style', 'only when style suggestions are wanted', '{name}', 'an empty list is a normal answer']) {
      expect(PROOFREAD_SYSTEM).toContain(phrase);
    }
  });
  it('requires { issues: [{ id, original, suggestion, reason, kind }] } with the four kinds', () => {
    const item = (PROOFREAD_SCHEMA.properties as { issues: { items: { required: string[]; additionalProperties: boolean; properties: { kind: { enum: string[] } } } } }).issues.items;
    expect(item.required).toEqual(['id', 'original', 'suggestion', 'reason', 'kind']);
    expect(item.additionalProperties).toBe(false);
    expect(item.properties.kind.enum).toEqual(['spelling', 'grammar', 'punctuation', 'style']);
    expect(PROOFREAD_SCHEMA.required).toEqual(['issues']);
    expect(PROOFREAD_SCHEMA.additionalProperties).toBe(false);
  });
});

describe('the style guide', () => {
  const guide = { voice: '', use: 'basket', avoid: 'cart', on: true };
  it('is part of the request, and lets style issues through', async () => {
    expect(proofreadUser('English', false, [], guide).split('\n').slice(1, 7)).toEqual([
      'Style suggestions: only where a string breaks the style guide',
      '',
      'Style guide of this product:',
      '- Preferred words: basket',
      '- Words to avoid: cart',
      'Report words to avoid, and wording that breaks the guide, as style issues.',
    ]);
    const run = (on: boolean) =>
      runProofread({
        layers: [{ id: 'a', path: 'Cart / Title', text: 'Your cart is empty' }],
        language: 'English',
        style: false,
        guide: { ...guide, on },
        ask: async () => ({ issues: [{ id: 't1', original: 'cart', suggestion: 'basket', reason: 'The style guide says basket.', kind: 'style' }] }),
      });
    expect((await run(true)).issues.map((i) => i.suggestion)).toEqual(['basket']);
    expect((await run(false)).issues).toEqual([]);
  });
});

describe('readIssues', () => {
  const units = buildProofUnits(LAYERS);
  const reply = {
    issues: [
      { id: 't1', original: 'recieve', suggestion: 'receive', reason: 'Misspelling: i before e does not apply here. ', kind: 'spelling' },
      { id: 't3', original: 'Their is', suggestion: 'There is', reason: 'Wrong word.', kind: 'grammar' },
      { id: 't3', original: 'fee ,', suggestion: 'fee,', reason: 'No space before a comma.', kind: 'punctuation' },
      { id: 't2', original: 'Learn more', suggestion: 'Read the guide', reason: 'Says where the link goes.', kind: 'style' },
    ],
  };
  it('locates each span and gives every layer with that text its own issue', () => {
    const result = readIssues(units, reply, true);
    expect(result.unusable).toBe(0);
    expect(result.issues.map((i) => [i.key, i.layerId, i.start, i.original, i.suggestion, i.kind])).toEqual([
      ['i1', '1:1', 3, 'recieve', 'receive', 'spelling'],
      ['i2', '2:3', 0, 'Their is', 'There is', 'grammar'],
      ['i3', '2:3', 12, 'fee ,', 'fee,', 'punctuation'],
      ['i4', '1:2', 0, 'Learn more', 'Read the guide', 'style'],
      ['i5', '2:2', 0, 'Learn more', 'Read the guide', 'style'],
    ]);
    expect(result.issues[0].reason).toBe('Misspelling: i before e does not apply here.');
    expect(result.issues[0].path).toBe('Hero / Title');
    expect(result.issues[0].text).toBe('We recieve orders daily');
  });
  it('drops style issues when style was not asked for', () => {
    const result = readIssues(units, reply, false);
    expect(result.issues.map((i) => i.kind)).toEqual(['spelling', 'grammar', 'punctuation']);
    expect(result.unusable).toBe(0);
  });
  it('counts issues it cannot apply: span not found, or overlapping an earlier one', () => {
    const result = readIssues(
      units,
      {
        issues: [
          { id: 't1', original: 'receive', suggestion: 'get', reason: 'Not in the text.', kind: 'style' },
          { id: 't3', original: 'no fee , ever', suggestion: 'no fee, ever', reason: 'Spacing.', kind: 'punctuation' },
          { id: 't3', original: 'fee ,', suggestion: 'fee,', reason: 'Same thing again.', kind: 'punctuation' },
        ],
      },
      true,
    );
    expect(result.issues.map((i) => i.original)).toEqual(['no fee , ever']);
    expect(result.unusable).toBe(2);
  });
  it('ignores no-ops, unknown ids, unknown kinds and malformed items', () => {
    const result = readIssues(
      units,
      {
        issues: [
          { id: 't1', original: 'orders', suggestion: 'orders', reason: 'Same.', kind: 'style' },
          { id: 't99', original: 'x', suggestion: 'y', reason: 'Unknown string.', kind: 'spelling' },
          { id: 't1', original: 'daily', suggestion: 'every day', reason: 'Tone.', kind: 'tone' },
          { id: 't1', original: 5 as unknown as string, suggestion: 'y', reason: '', kind: 'spelling' },
        ],
      },
      true,
    );
    expect(result).toEqual({ issues: [], unusable: 0 });
  });
  it('continues the key sequence across requests', () => {
    expect(readIssues(units, reply, false, 12).issues.map((i) => i.key)).toEqual(['i13', 'i14', 'i15']);
  });
  it('produces spans that apply cleanly to the layer text', () => {
    const result = readIssues(units, reply, false);
    let text = 'Their is no fee , ever.';
    for (const issue of result.issues.filter((i) => i.layerId === '2:3')) {
      const span = locateSpan(text, issue.original)!;
      text = applyEdits(text, [{ start: span.start, end: span.end, text: issue.suggestion }]);
    }
    expect(text).toBe('There is no fee, ever.');
  });
});

describe('grouping', () => {
  const units = buildProofUnits(LAYERS);
  const result = readIssues(
    units,
    {
      issues: [
        { id: 't3', original: 'fee ,', suggestion: 'fee,', reason: 'Spacing.', kind: 'punctuation' },
        { id: 't1', original: 'recieve', suggestion: 'receive', reason: 'Spelling.', kind: 'spelling' },
        { id: 't3', original: 'Their is', suggestion: 'There is', reason: 'Wrong word.', kind: 'grammar' },
      ],
    },
    false,
  );
  it('groups by layer in order of first appearance, issues in reading order', () => {
    const groups = groupIssues(result.issues);
    expect(groups.map((g) => [g.layerId, g.path, g.issues.map((i) => i.original)])).toEqual([
      ['2:3', 'Footer / Note', ['Their is', 'fee ,']],
      ['1:1', 'Hero / Title', ['recieve']],
    ]);
  });
  it('tallies by kind', () => {
    expect(countKinds(result.issues)).toEqual({ spelling: 1, grammar: 1, punctuation: 1, style: 0 });
  });
});

describe('runProofread', () => {
  /** A stand-in for the model: flags the word "teh" wherever it was sent. */
  const flagTeh = async (request: { user: string }): Promise<ProofReply> => {
    const sent = JSON.parse(request.user.split('\n').pop()!) as Array<{ id: string; text: string }>;
    return { issues: sent.filter((s) => s.text.indexOf('teh') !== -1).map((s) => ({ id: s.id, original: 'teh', suggestion: 'the', reason: 'Typo.', kind: 'spelling' })) };
  };
  const manyLayers = (count: number): ProofLayer[] => {
    const out: ProofLayer[] = [];
    for (let i = 0; i < count; i++) out.push({ id: `n${i}`, path: `List / Row ${i}`, text: i % 30 === 0 ? `Open teh file ${i}` : `Open the file ${i}` });
    return out;
  };

  it('checks every string and numbers the issues in sheet order', async () => {
    const progress: string[] = [];
    const out = await runProofread({ layers: manyLayers(95), language: 'English', style: false, ask: flagTeh, onProgress: (p) => progress.push(`${p.done}/${p.total}`) });
    expect(out.requests).toBe(3);
    expect(out.checked).toBe(95);
    expect(out.failures).toEqual([]);
    expect(out.stopped).toBeNull();
    expect(progress.length).toBe(3);
    expect(progress[2]).toBe('3/3');
    expect(out.issues.map((i) => [i.key, i.layerId, i.start, i.original, i.suggestion])).toEqual([
      ['i1', 'n0', 5, 'teh', 'the'],
      ['i2', 'n30', 5, 'teh', 'the'],
      ['i3', 'n60', 5, 'teh', 'the'],
      ['i4', 'n90', 5, 'teh', 'the'],
    ]);
  });

  it('sends the language and the style switch', async () => {
    const seen: string[] = [];
    await runProofread({
      layers: LAYERS,
      language: 'English (UK)',
      style: true,
      ask: async (request) => {
        seen.push(request.user);
        return { issues: [] };
      },
    });
    expect(seen.length).toBe(1);
    expect(seen[0]).toContain('Language of the copy: English (UK)\nStyle suggestions: wanted');
  });

  it('stops after one request when the key is rejected', async () => {
    let asked = 0;
    const out = await runProofread({
      layers: manyLayers(95),
      language: 'English',
      style: false,
      ask: async () => {
        asked++;
        throw new LlmError('That API key was not accepted. Check it and try again.');
      },
    });
    expect(asked).toBe(1);
    expect(out.stopped).toBe('That API key was not accepted. Check it and try again.');
    expect(out.issues).toEqual([]);
    expect(out.checked).toBe(0);
  });

  it('keeps the issues from requests that worked when another fails', async () => {
    let asked = 0;
    const out = await runProofread({
      layers: manyLayers(95),
      language: 'English',
      style: false,
      parallel: 1,
      ask: async (request) => {
        asked++;
        if (asked === 2) throw new LlmError('Rate limit reached. Wait a moment and try again.', true);
        return flagTeh(request);
      },
    });
    expect(out.stopped).toBeNull();
    expect(out.failures).toEqual([{ message: 'Rate limit reached. Wait a moment and try again.', strings: 40 }]);
    expect(out.checked).toBe(55);
    expect(out.issues.map((i) => [i.key, i.layerId])).toEqual([
      ['i1', 'n0'],
      ['i2', 'n30'],
      ['i3', 'n90'],
    ]);
  });

  it('stops asking once cancelled and keeps what came back', async () => {
    let cancel = false;
    let asked = 0;
    const out = await runProofread({
      layers: manyLayers(95),
      language: 'English',
      style: false,
      ask: async (request) => {
        asked++;
        cancel = true;
        return flagTeh(request);
      },
      cancelled: () => cancel,
    });
    expect(asked).toBe(1);
    expect(out.cancelled).toBe(true);
    expect(out.checked).toBe(40);
    expect(out.issues.map((i) => i.layerId)).toEqual(['n0', 'n30']);
  });

  it('asks nothing when there is nothing to check', async () => {
    let asked = 0;
    const out = await runProofread({
      layers: [{ id: 'a', path: 'Stat', text: '42%' }],
      language: 'English',
      style: false,
      ask: async () => {
        asked++;
        return { issues: [] };
      },
    });
    expect(asked).toBe(0);
    expect(out).toEqual({ issues: [], checked: 0, unusable: 0, requests: 0, failures: [], stopped: null, cancelled: false });
  });
});

describe('applying', () => {
  const units = buildProofUnits(LAYERS);
  const issues = readIssues(
    units,
    {
      issues: [
        { id: 't3', original: 'Their is', suggestion: 'There is', reason: 'Wrong word.', kind: 'grammar' },
        { id: 't1', original: 'recieve', suggestion: 'receive', reason: 'Spelling.', kind: 'spelling' },
        { id: 't3', original: 'fee ,', suggestion: 'fee,', reason: 'Spacing.', kind: 'punctuation' },
      ],
    },
    false,
  ).issues;
  it('sends fixes layer by layer, the later span first', () => {
    expect(fixesFor(issues)).toEqual([
      { key: 'i3', id: '2:3', original: 'fee ,', suggestion: 'fee,' },
      { key: 'i1', id: '2:3', original: 'Their is', suggestion: 'There is' },
      { key: 'i2', id: '1:1', original: 'recieve', suggestion: 'receive' },
    ]);
    expect(fixesFor([])).toEqual([]);
  });
  it('turns the sandbox report into a status per issue', () => {
    expect(statusesFrom({ applied: ['i1', 'i3'], stale: ['i2'], missingFont: ['i4'], gone: ['i5'] })).toEqual({ i1: 'applied', i3: 'applied', i2: 'stale', i4: 'font', i5: 'gone' });
    expect(statusesFrom({ applied: [], stale: [], missingFont: [], gone: [] })).toEqual({});
  });
});
