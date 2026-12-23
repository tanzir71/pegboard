import { describe, expect, it } from 'vitest';
import { languageByCode } from './languages';
import { LlmError } from './llm';
import {
  CHUNK_SIZE,
  IN_PLACE_ONE_LANGUAGE,
  TRANSLATE_SCHEMA,
  TRANSLATE_SYSTEM,
  buildJob,
  countRequests,
  frameOutcome,
  glossaryFor,
  jobChunks,
  keepOuterSpace,
  missesGlossary,
  parseKeepWords,
  readTranslations,
  runTranslation,
  translateUser,
  worthTranslating,
  type ApplyRequest,
  type FrameStrings,
  type GlossaryEntry,
  type TranslateReply,
} from './translate';

const FRAMES: FrameStrings[] = [
  {
    id: '1:1',
    name: 'Card / Pricing',
    strings: [
      { id: '1:2', text: 'Team plan' },
      { id: '1:3', text: '$1,200.00' },
      { id: '1:4', text: 'Save changes' },
      { id: '1:5', text: 'Hello {name}, you have {{count}} new replies' },
    ],
  },
  {
    id: '2:1',
    name: 'Card / Teams',
    strings: [
      { id: '2:2', text: 'Save changes' },
      { id: '2:3', text: 'Invite your team' },
    ],
  },
];

describe('worthTranslating', () => {
  it('skips text that has nothing to translate', () => {
    for (const text of ['$1,200.00', '42%', '{count}', '—', '09:41', '', '  ', 'help@pegboard.example']) expect(worthTranslating(text), text).toBe(false);
    for (const text of ['Save', '{count} items', '3 days left', '保存']) expect(worthTranslating(text), text).toBe(true);
  });
});

describe('buildJob', () => {
  const job = buildJob(FRAMES);
  it('keeps each distinct string once and gives it a short id', () => {
    expect(job.units).toEqual([
      { key: 's1', text: 'Team plan' },
      { key: 's2', text: 'Save changes' },
      { key: 's3', text: 'Hello {name}, you have {{count}} new replies' },
      { key: 's4', text: 'Invite your team' },
    ]);
    expect(job.keyByText.get('Save changes')).toBe('s2');
    expect(job.keyByText.has('$1,200.00')).toBe(false);
  });
  it('splits into requests of about forty strings', () => {
    const many: FrameStrings = { id: 'f', name: 'Long', strings: [] };
    for (let i = 0; i < 95; i++) many.strings.push({ id: `n${i}`, text: `Label ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}` });
    const big = buildJob([many]);
    expect(CHUNK_SIZE).toBe(40);
    expect(jobChunks(big).map((c) => c.length)).toEqual([40, 40, 15]);
    expect(jobChunks(big)[2][14].key).toBe('s95');
    expect(countRequests(big, 3)).toBe(9);
    expect(countRequests(job, 2)).toBe(2);
    expect(countRequests(buildJob([]), 2)).toBe(0);
  });
});

describe('the request', () => {
  it('names the language, the words to keep and sends ids with the text', () => {
    const user = translateUser(languageByCode('fr')!, ['Pegboard', 'Figma'], buildJob(FRAMES).units.slice(0, 2));
    expect(user).toBe(
      ['Target language: French (fr)', 'Do not translate these words: Pegboard, Figma', '', 'Strings to translate, as JSON:', '[{"id":"s1","text":"Team plan"},{"id":"s2","text":"Save changes"}]'].join('\n'),
    );
  });
  it('leaves the keep line out when there are no words', () => {
    expect(translateUser(languageByCode('ja')!, [], [{ key: 's1', text: 'Line one\nLine two' }])).toBe('Target language: Japanese (ja)\n\nStrings to translate, as JSON:\n[{"id":"s1","text":"Line one\\nLine two"}]');
  });
  it('asks for interface translation that protects placeholders, numbers, line breaks and length', () => {
    for (const phrase of ['{name}', '{{count}}', '%s', 'numbers', 'line breaks', 'roughly the same length', 'do-not-translate', 'same id']) expect(TRANSLATE_SYSTEM).toContain(phrase);
  });
  it('requires { items: [{ id, text }] } and nothing else', () => {
    expect(TRANSLATE_SCHEMA).toEqual({
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' } }, required: ['id', 'text'], additionalProperties: false },
        },
      },
      required: ['items'],
      additionalProperties: false,
    });
  });
  it('reads the words to keep from a free-form field', () => {
    expect(parseKeepWords('Pegboard, Figma;  Acme Inc\nPegboard,,')).toEqual(['Pegboard', 'Figma', 'Acme Inc']);
    expect(parseKeepWords('   ')).toEqual([]);
  });
});

describe('readTranslations', () => {
  const units = buildJob(FRAMES).units;
  it('maps ids back to text and reports what is missing', () => {
    const result = readTranslations(units, {
      items: [
        { id: 's1', text: 'Forfait Équipe' },
        { id: 's2', text: 'Enregistrer' },
        { id: 's9', text: 'Not asked for' },
        { id: 's4', text: '   ' },
      ],
    });
    expect(Array.from(result.texts.entries())).toEqual([
      ['s1', 'Forfait Équipe'],
      ['s2', 'Enregistrer'],
    ]);
    expect(result.missing).toEqual(['s3', 's4']);
    expect(result.placeholderChanges).toBe(0);
  });
  it('keeps the first answer for a repeated id', () => {
    const result = readTranslations(units.slice(0, 1), { items: [{ id: 's1', text: 'Un' }, { id: 's1', text: 'Deux' }] });
    expect(result.texts.get('s1')).toBe('Un');
  });
  it('counts translations that changed a placeholder but still uses them', () => {
    const result = readTranslations(units.slice(2, 3), { items: [{ id: 's3', text: 'Bonjour {nom}, vous avez {{count}} nouvelles réponses' }] });
    expect(result.placeholderChanges).toBe(1);
    expect(result.texts.get('s3')).toBe('Bonjour {nom}, vous avez {{count}} nouvelles réponses');
    const fine = readTranslations(units.slice(2, 3), { items: [{ id: 's3', text: 'Vous avez {{count}} nouvelles réponses, {name}' }] });
    expect(fine.placeholderChanges).toBe(0);
  });
  it('puts back the spaces and line breaks around the source', () => {
    expect(keepOuterSpace('  Save \n', 'Enregistrer')).toBe('  Enregistrer \n');
    expect(keepOuterSpace('Save', '  Enregistrer\n')).toBe('Enregistrer');
    expect(readTranslations([{ key: 's1', text: 'Total: ' }], { items: [{ id: 's1', text: 'Total :' }] }).texts.get('s1')).toBe('Total : ');
  });
  it('survives a reply with the wrong shape', () => {
    const broken = readTranslations(units, { items: null } as unknown as { items: [] });
    expect(broken.texts.size).toBe(0);
    expect(broken.missing).toEqual(['s1', 's2', 's3', 's4']);
  });
});

describe('frameOutcome', () => {
  const job = buildJob(FRAMES);
  const done = new Map([
    ['s1', 'Forfait Équipe'],
    ['s2', 'Enregistrer'],
    ['s3', 'Bonjour {name}, vous avez {{count}} nouvelles réponses'],
  ]);
  it('gives a frame its text when every string came back, leaving numbers alone', () => {
    expect(frameOutcome(FRAMES[0], job, done, new Map())).toEqual({
      ok: true,
      untouched: 1,
      items: [
        { id: '1:2', text: 'Forfait Équipe' },
        { id: '1:4', text: 'Enregistrer' },
        { id: '1:5', text: 'Bonjour {name}, vous avez {{count}} nouvelles réponses' },
      ],
    });
  });
  it('fails only the frame that is missing strings, with the reason from the failed request', () => {
    const failed = new Map([['s4', 'Rate limit reached. Wait a moment and try again.']]);
    expect(frameOutcome(FRAMES[1], job, done, failed)).toEqual({ ok: false, missing: 1, error: 'Rate limit reached. Wait a moment and try again.' });
    expect(frameOutcome(FRAMES[0], job, done, failed).ok).toBe(true);
  });
  it('explains a string the model skipped', () => {
    expect(frameOutcome(FRAMES[1], job, done, new Map())).toEqual({ ok: false, missing: 1, error: 'The model left some strings out. Try again.' });
  });
  it('treats a frame with nothing to translate as done', () => {
    const numbers: FrameStrings = { id: '3:1', name: 'Stats', strings: [{ id: '3:2', text: '42%' }] };
    expect(frameOutcome(numbers, buildJob([numbers]), new Map(), new Map())).toEqual({ ok: true, items: [], untouched: 1 });
  });
});

describe('runTranslation', () => {
  const FR = languageByCode('fr')!;
  const DE = languageByCode('de')!;
  /** A stand-in for the model: answers every string with "<code>:<source>". */
  const echo = (calls: string[]) => async (request: { user: string }): Promise<TranslateReply> => {
    calls.push(request.user);
    const code = /\((.+)\)/.exec(request.user.split('\n')[0])![1];
    const sent = JSON.parse(request.user.split('\n').pop()!) as Array<{ id: string; text: string }>;
    return { items: sent.map((s) => ({ id: s.id, text: `${code}:${s.text}` })) };
  };
  const recorder = (applied: ApplyRequest[]) => async (request: ApplyRequest) => {
    applied.push(request);
    return { id: `copy-of-${request.frameId}`, name: `${request.frameId} · ${request.language}`, changed: request.items.length, unchanged: 0, missingFont: 0, unmatched: 0, oneStyle: 0 };
  };

  it('translates every frame into every language and writes each one', async () => {
    const calls: string[] = [];
    const applied: ApplyRequest[] = [];
    const progress: string[] = [];
    const out = await runTranslation({
      frames: FRAMES,
      languages: [FR, DE],
      keep: ['Pegboard'],
      inPlace: false,
      ask: echo(calls),
      apply: recorder(applied),
      onProgress: (p) => progress.push(`${p.done}/${p.total} ${p.language}`),
    });
    expect(calls.length).toBe(2);
    expect(calls[0]).toContain('Target language: French (fr)');
    expect(calls[0]).toContain('Do not translate these words: Pegboard');
    expect(progress).toEqual(['1/2 French', '2/2 German']);
    expect(out.requests).toBe(2);
    expect(out.stopped).toBeNull();
    expect(out.cancelled).toBe(false);
    expect(out.results.map((r) => [r.frame, r.language, r.status, r.targetId, r.changed])).toEqual([
      ['Card / Pricing', 'French', 'done', 'copy-of-1:1', 3],
      ['Card / Teams', 'French', 'done', 'copy-of-2:1', 2],
      ['Card / Pricing', 'German', 'done', 'copy-of-1:1', 3],
      ['Card / Teams', 'German', 'done', 'copy-of-2:1', 2],
    ]);
    expect(applied[0]).toEqual({
      frameId: '1:1',
      language: 'French',
      inPlace: false,
      items: [
        { id: '1:2', text: 'fr:Team plan' },
        { id: '1:4', text: 'fr:Save changes' },
        { id: '1:5', text: 'fr:Hello {name}, you have {{count}} new replies' },
      ],
    });
    expect(applied[3].items).toEqual([
      { id: '2:2', text: 'de:Save changes' },
      { id: '2:3', text: 'de:Invite your team' },
    ]);
  });

  it('stops after one request when the key is rejected, and writes nothing', async () => {
    let asked = 0;
    const applied: ApplyRequest[] = [];
    const out = await runTranslation({
      frames: FRAMES,
      languages: [FR, DE],
      keep: [],
      inPlace: false,
      ask: async () => {
        asked++;
        throw new LlmError('That API key was not accepted. Check it and try again.');
      },
      apply: recorder(applied),
    });
    expect(asked).toBe(1);
    expect(out.stopped).toBe('That API key was not accepted. Check it and try again.');
    expect(applied).toEqual([]);
    expect(out.results.map((r) => [r.language, r.status, r.error])).toEqual([
      ['French', 'failed', 'That API key was not accepted. Check it and try again.'],
      ['French', 'failed', 'That API key was not accepted. Check it and try again.'],
    ]);
  });

  it('keeps the frames that worked when one request fails', async () => {
    const many: FrameStrings = { id: 'big', name: 'Long list', strings: [] };
    for (let i = 0; i < 45; i++) many.strings.push({ id: `n${i}`, text: `Item ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}` });
    const small: FrameStrings = { id: 'small', name: 'Header', strings: [{ id: 'h1', text: 'Item Aa' }] };
    const applied: ApplyRequest[] = [];
    let asked = 0;
    const out = await runTranslation({
      frames: [small, many],
      languages: [FR],
      keep: [],
      inPlace: false,
      ask: async (request) => {
        asked++;
        if (asked === 2) throw new LlmError('Rate limit reached. Wait a moment and try again.', true);
        return echo([])(request);
      },
      apply: recorder(applied),
    });
    expect(out.requests).toBe(2);
    expect(out.stopped).toBeNull();
    expect(out.results.map((r) => [r.frame, r.status, r.error])).toEqual([
      ['Header', 'done', ''],
      ['Long list', 'failed', 'Rate limit reached. Wait a moment and try again.'],
    ]);
    expect(applied.map((a) => a.frameId)).toEqual(['small']);
  });

  it('carries on after a failure that a retry could fix, even on the first request', async () => {
    let asked = 0;
    const out = await runTranslation({
      frames: FRAMES,
      languages: [FR, DE],
      keep: [],
      inPlace: false,
      ask: async (request) => {
        asked++;
        if (asked === 1) throw new LlmError('Could not reach api.anthropic.com. Check your connection.', true);
        return echo([])(request);
      },
      apply: recorder([]),
    });
    expect(out.stopped).toBeNull();
    expect(out.results.map((r) => [r.language, r.status])).toEqual([
      ['French', 'failed'],
      ['French', 'failed'],
      ['German', 'done'],
      ['German', 'done'],
    ]);
  });

  it('reports a frame the file refused, without losing the others', async () => {
    const out = await runTranslation({
      frames: FRAMES,
      languages: [FR],
      keep: [],
      inPlace: false,
      ask: echo([]),
      apply: async (request) => {
        if (request.frameId === '1:1') throw new Error('This layer was deleted after its text was read.');
        return { id: 'x', name: 'x', changed: 2, unchanged: 0, missingFont: 1, unmatched: 0, oneStyle: 0 };
      },
    });
    expect(out.results.map((r) => [r.frame, r.status, r.error, r.missingFont])).toEqual([
      ['Card / Pricing', 'failed', 'This layer was deleted after its text was read.', 0],
      ['Card / Teams', 'done', '', 1],
    ]);
  });

  it('leaves a frame with nothing to translate alone and asks nothing for it', async () => {
    const numbers: FrameStrings = { id: '3:1', name: 'Stats', strings: [{ id: '3:2', text: '42%' }] };
    const calls: string[] = [];
    const applied: ApplyRequest[] = [];
    const out = await runTranslation({ frames: [numbers], languages: [FR], keep: [], inPlace: false, ask: echo(calls), apply: recorder(applied) });
    expect(calls).toEqual([]);
    expect(applied).toEqual([]);
    expect(out.results.map((r) => r.status)).toEqual(['nothing']);
  });

  it('stops asking once cancelled and does not start the next language', async () => {
    let asked = 0;
    let cancel = false;
    const out = await runTranslation({
      frames: FRAMES,
      languages: [FR, DE],
      keep: [],
      inPlace: false,
      ask: async (request) => {
        asked++;
        cancel = true;
        return echo([])(request);
      },
      apply: recorder([]),
      cancelled: () => cancel,
    });
    expect(asked).toBe(1);
    expect(out.cancelled).toBe(true);
    expect(out.results.map((r) => [r.language, r.status])).toEqual([
      ['French', 'done'],
      ['French', 'done'],
    ]);
  });

  it('counts translations that changed a placeholder', async () => {
    const out = await runTranslation({
      frames: FRAMES.slice(0, 1),
      languages: [FR],
      keep: [],
      inPlace: true,
      ask: async () => ({
        items: [
          { id: 's1', text: 'Forfait' },
          { id: 's2', text: 'Enregistrer' },
          { id: 's3', text: 'Bonjour {nom}' },
        ],
      }),
      apply: recorder([]),
    });
    expect(out.placeholderChanges).toBe(1);
    expect(out.results[0].status).toBe('done');
  });

  it('refuses to translate in place into several languages, or into none', async () => {
    const base = { frames: FRAMES, keep: [], ask: echo([]), apply: recorder([]) };
    await expect(runTranslation({ ...base, languages: [FR, DE], inPlace: true })).rejects.toThrow(IN_PLACE_ONE_LANGUAGE);
    await expect(runTranslation({ ...base, languages: [], inPlace: false })).rejects.toThrow('Choose at least one language.');
  });
});

describe('mixed styles', () => {
  it('sends the marked text, and compares placeholders without the marks', () => {
    const frames: FrameStrings[] = [
      {
        id: 'f',
        name: 'Note',
        strings: [
          { id: 'a', text: 'Hi {name}, read the terms', marked: 'Hi {name}, read the <x1>terms</x1>' },
          { id: 'b', text: 'Hi {name}, read the terms' },
        ],
      },
    ];
    const job = buildJob(frames);
    expect(job.units.map((u) => u.text)).toEqual(['Hi {name}, read the <x1>terms</x1>', 'Hi {name}, read the terms']);
    const read = readTranslations(job.units, { items: [{ id: 's1', text: '<x1>利用規約</x1>をお読みください、{name}さん' }] });
    expect(read.placeholderChanges).toBe(0);
    expect(frameOutcome({ ...frames[0], strings: [frames[0].strings[0]] }, job, read.texts, new Map())).toEqual({ ok: true, items: [{ id: 'a', text: '<x1>利用規約</x1>をお読みください、{name}さん' }], untouched: 0 });
    expect(TRANSLATE_SYSTEM).toContain('<x1>');
  });
});

describe('glossary, form of address and style guide', () => {
  const entries: GlossaryEntry[] = [
    { term: 'basket', to: { fr: 'panier', 'fr-CA': 'panier d’achat' } },
    { term: 'sign in', to: { de: 'anmelden', fr: ' ' } },
  ];
  it('picks the terms of one language, or of its parent language', () => {
    expect(glossaryFor(entries, 'fr-CA')).toEqual([{ term: 'basket', to: 'panier d’achat' }]);
    expect(glossaryFor(entries, 'fr-CH')).toEqual([{ term: 'basket', to: 'panier' }]);
    expect(glossaryFor(entries, 'ja')).toEqual([]);
  });
  it('puts them in the request', () => {
    const user = translateUser(languageByCode('de')!, ['Pegboard'], [], { glossary: glossaryFor(entries, 'de'), formality: 'informal', guide: { voice: 'Warm', use: '', avoid: '', on: true } });
    expect(user.split('\n').slice(0, 7)).toEqual(['Target language: German (de)', 'Do not translate these words: Pegboard', 'Set translations: sign in = anmelden', 'Form of address: informal', '', 'Style guide of this product:', '- Voice: Warm']);
  });
  it('counts translations without the set wording', () => {
    const pairs = [{ term: 'basket', to: 'panier' }];
    expect(missesGlossary('Your basket is empty', 'Votre panier est vide', pairs)).toBe(false);
    expect(missesGlossary('Your basket is empty', 'Votre chariot est vide', pairs)).toBe(true);
    expect(missesGlossary('Basketball shoes', 'Chaussures de basket', pairs)).toBe(false);
  });
  it('runs with them, language by language', async () => {
    const asked: string[] = [];
    const out = await runTranslation({
      frames: [{ id: 'f', name: 'Cart', strings: [{ id: 'a', text: 'Your basket is empty' }] }],
      languages: [languageByCode('fr')!, languageByCode('ja')!],
      keep: [],
      inPlace: false,
      glossary: entries,
      formality: 'formal',
      ask: async (request) => {
        asked.push(request.user.split('\n').slice(1, 3).join('|'));
        return { items: [{ id: 's1', text: 'Votre chariot est vide' }] };
      },
      apply: async (request) => ({ id: request.frameId, name: 'Cart', changed: 1, unchanged: 0, missingFont: 0, unmatched: 0, oneStyle: 1 }),
    });
    expect(asked).toEqual(['Set translations: basket = panier|Form of address: formal', 'Form of address: formal|']);
    expect([out.glossaryMisses, out.results.map((r) => r.oneStyle)]).toEqual([1, [1, 1]]);
  });
});
