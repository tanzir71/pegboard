// Translate, the pure part: what to send, how to split it, and how to turn replies into text for each frame.
// The request itself is made by askJson in llm.ts, from the panel.
import { escapeRegExp } from '@ofp/shared';
import { hasText } from './edits';
import type { Language } from './languages';
import { chunk, type JsonRequest, type ObjectSchema } from './llm';
import { samePlaceholders, splitFixed } from './placeholders';
import { errorText, mayRetry, runPool } from './run';
import { stripMarks } from './runs';
import { guideLines, type StyleGuide } from './style-guide';

/** One text layer: its node id and its full text. */
export interface SourceString {
  id: string;
  text: string;
  /** The text with its styles marked, when the layer has more than one. This is what is sent then. See runs.ts. */
  marked?: string;
}

/** What goes to the model for a layer. */
export const sentText = (s: SourceString): string => (s.marked === undefined ? s.text : s.marked);

/** One selected frame and the text layers inside it. */
export interface FrameStrings {
  id: string;
  name: string;
  strings: SourceString[];
}

export interface GatherResult {
  frames: FrameStrings[];
  /** Hidden text layers that were left out. */
  hidden: number;
  /** Text layers left out because they show a variable. Only when the frames themselves will be changed. */
  bound: number;
  /** True when the selection was too large and only the first part was read. */
  truncated: boolean;
}

/** One distinct string to translate. The key is short on purpose: it is what the model echoes back. */
export interface Unit {
  key: string;
  text: string;
}

export interface Job {
  units: Unit[];
  /** Text as it is sent to unit key, for every text worth translating. */
  keyByText: Map<string, string>;
}

/** About this many strings go into one request. */
export const CHUNK_SIZE = 40;

/** False for text with nothing to translate: numbers, symbols, placeholders on their own. */
export function worthTranslating(text: string): boolean {
  for (const piece of splitFixed(text)) if (!piece.fixed && hasText(piece.text)) return true;
  return false;
}

/** Collect the distinct strings across all frames, so a label used fifty times is translated once. */
export function buildJob(frames: ReadonlyArray<FrameStrings>): Job {
  const job: Job = { units: [], keyByText: new Map() };
  for (const frame of frames) {
    for (const s of frame.strings) {
      const text = sentText(s);
      if (job.keyByText.has(text) || !worthTranslating(s.text)) continue;
      const key = `s${job.units.length + 1}`;
      job.keyByText.set(text, key);
      job.units.push({ key, text });
    }
  }
  return job;
}

export function jobChunks(job: Job): Unit[][] {
  return chunk(job.units, CHUNK_SIZE);
}

/** How many requests a run makes: one per chunk, per language. */
export function countRequests(job: Job, languages: number): number {
  return Math.ceil(job.units.length / CHUNK_SIZE) * languages;
}

/** Words to leave untranslated, from a field where they are separated by commas, semicolons or line breaks. */
export function parseKeepWords(input: string): string[] {
  const out: string[] = [];
  for (const part of input.split(/[,;\n]+/)) {
    const word = part.trim();
    if (word !== '' && out.indexOf(word) === -1) out.push(word);
  }
  return out;
}

export type Formality = 'auto' | 'formal' | 'informal';

/** A term with its set translation per language code. */
export interface GlossaryEntry {
  term: string;
  to: Record<string, string>;
}

export interface GlossaryPair {
  term: string;
  to: string;
}

/** The set translations for one language. A region without its own takes those of its language: fr for fr-CA. */
export function glossaryFor(entries: ReadonlyArray<GlossaryEntry>, code: string): GlossaryPair[] {
  const out: GlossaryPair[] = [];
  const base = code.split('-')[0];
  for (const entry of entries) {
    const term = entry.term.trim();
    const to = ((entry.to && (entry.to[code] || entry.to[base])) || '').trim();
    if (term !== '' && to !== '') out.push({ term, to });
  }
  return out;
}

const wholeWord = (term: string): RegExp => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(term)}($|[^\\p{L}\\p{N}])`, 'iu');

/** True when a term of the glossary is in the source and its set translation is not in the result. */
export function missesGlossary(source: string, translated: string, pairs: ReadonlyArray<GlossaryPair>): boolean {
  return pairs.some((p) => wholeWord(p.term).test(source) && translated.toLowerCase().indexOf(p.to.toLowerCase()) === -1);
}

export interface TranslateExtras {
  glossary?: ReadonlyArray<GlossaryPair>;
  formality?: Formality;
  guide?: StyleGuide | null;
}

export const TRANSLATE_SYSTEM = `You translate the text of a product design file, such as an app screen or a web page, for a design team that wants to see how the layout holds up in another language.

Each request gives you a target language, an optional list of words to leave untranslated, and a JSON array of strings. Each string is the full text of one layer: a button label, a heading, a menu item, a paragraph. Strings in one request usually come from the same screens, so use them as context for each other and keep terms consistent across them.

Translate every string into the target language the way a native product writer would phrase it in a shipped interface. Use the conventional term for each interface concept in that language, and the capitalisation that language uses for buttons and headings.

Keep these exactly as they appear in the source, placed where they read naturally:
- placeholders and variables such as {name}, {{count}}, \${total}, %s, %d and %1$s
- markup such as <b>, </b> and &nbsp;
- numbers, dates written in digits, links and email addresses
- line breaks: a string with three lines comes back with three lines
- the words listed as do-not-translate, and brand or product names

Some strings carry style marks such as <x1>and</x1>. They show words that have their own style, for example a bold word or a link. Put the same marks around the words that carry the same meaning in the translation, wherever those end up in the sentence. Use every mark, never nest them and never invent new ones.

A request can also set translations for certain terms. Use them wherever the term occurs, inflected the way the sentence needs. It can set the form of address, formal or informal: follow it in every string where the language makes that difference. And it can carry the style guide of the product: follow its voice, and read its word lists as guidance for the choice of words in the target language.

Layers have limited room, so keep each translation roughly the same length as its source. When the natural phrase is much longer, choose the shorter standard wording over a literal one.

Return a string unchanged when there is nothing to translate: it is already in the target language, or it is only a name, a code, a number or a symbol.

Reply with one item for every string you were given, with the same id, and with the translation alone as its text.`;

export const TRANSLATE_SCHEMA: ObjectSchema = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['id', 'text'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

/** The material for one request: language, words to keep, set translations, form of address, and the strings with their ids. */
export function translateUser(language: Language, keep: ReadonlyArray<string>, units: ReadonlyArray<Unit>, extras: TranslateExtras = {}): string {
  const lines = [`Target language: ${language.name} (${language.code})`];
  if (keep.length > 0) lines.push(`Do not translate these words: ${keep.join(', ')}`);
  if (extras.glossary && extras.glossary.length > 0) lines.push(`Set translations: ${extras.glossary.map((g) => `${g.term} = ${g.to}`).join('; ')}`);
  if (extras.formality && extras.formality !== 'auto') lines.push(`Form of address: ${extras.formality}`);
  const guide = guideLines(extras.guide);
  if (guide.length > 0) lines.push('', ...guide);
  lines.push('', 'Strings to translate, as JSON:', JSON.stringify(units.map((u) => ({ id: u.key, text: u.text }))));
  return lines.join('\n');
}

export interface TranslateReply {
  items: Array<{ id: string; text: string }>;
}

export interface ChunkResult {
  /** Unit key to translated text. */
  texts: Map<string, string>;
  /** Keys the reply left out or returned empty. */
  missing: string[];
  /** Translations that lost or changed a placeholder. They are still used; the panel says how many. */
  placeholderChanges: number;
  /** Translations without the set wording of a glossary term that is in their source. The word may be inflected. */
  glossaryMisses: number;
}

/** Spaces and line breaks around the source are layout, not language: put them back as they were. */
export function keepOuterSpace(source: string, translated: string): string {
  const lead = /^\s*/.exec(source);
  const tail = /\s*$/.exec(source);
  return (lead ? lead[0] : '') + translated.trim() + (tail ? tail[0] : '');
}

/** Check one reply against the strings that were sent. Ids that were not asked for are ignored. */
export function readTranslations(units: ReadonlyArray<Unit>, reply: TranslateReply, glossary: ReadonlyArray<GlossaryPair> = []): ChunkResult {
  const source = new Map<string, string>();
  for (const u of units) source.set(u.key, u.text);
  const result: ChunkResult = { texts: new Map(), missing: [], placeholderChanges: 0, glossaryMisses: 0 };
  const items = reply && Array.isArray(reply.items) ? reply.items : [];
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || typeof item.text !== 'string') continue;
    const original = source.get(item.id);
    if (original === undefined || result.texts.has(item.id) || item.text.trim() === '') continue;
    result.texts.set(item.id, keepOuterSpace(original, item.text));
    if (!samePlaceholders(stripMarks(original), stripMarks(item.text))) result.placeholderChanges++;
    if (missesGlossary(stripMarks(original), stripMarks(item.text), glossary)) result.glossaryMisses++;
  }
  for (const u of units) if (!result.texts.has(u.key)) result.missing.push(u.key);
  return result;
}

export type FrameOutcome =
  | { ok: true; items: SourceString[]; untouched: number }
  | { ok: false; error: string; missing: number };

/**
 * The new text for one frame, once every chunk for a language has been tried.
 * A frame is only applied when all of its strings came back; otherwise it reports why not.
 */
export function frameOutcome(frame: FrameStrings, job: Job, translated: ReadonlyMap<string, string>, failed: ReadonlyMap<string, string>): FrameOutcome {
  const items: SourceString[] = [];
  let untouched = 0;
  let missing = 0;
  let error = '';
  for (const s of frame.strings) {
    const key = job.keyByText.get(sentText(s));
    if (key === undefined) {
      untouched++;
      continue;
    }
    const text = translated.get(key);
    if (text === undefined) {
      missing++;
      if (error === '') error = failed.get(key) || 'The model left some strings out. Try again.';
    } else {
      items.push({ id: s.id, text });
    }
  }
  return missing === 0 ? { ok: true, items, untouched } : { ok: false, error, missing };
}

/** What the sandbox reports after writing one frame's translation. */
export interface AppliedFrame {
  /** The layer that now holds the translation: the duplicate, or the original when working in place. */
  id: string;
  name: string;
  changed: number;
  unchanged: number;
  /** Layers skipped because a font they use is not installed. */
  missingFont: number;
  /** Strings whose layer could not be found in the duplicate or has been deleted. */
  unmatched: number;
  /** Layers whose bold words, links or colours could not all be put back, so they are in one style. */
  oneStyle: number;
}

export interface ApplyRequest {
  frameId: string;
  /** The language name, used to name the duplicate. */
  language: string;
  inPlace: boolean;
  items: SourceString[];
}

export interface FrameResult {
  frameId: string;
  frame: string;
  language: string;
  /** 'nothing' means the frame holds no text worth translating, so it was left alone. */
  status: 'done' | 'nothing' | 'failed';
  /** The layer that now holds the translation, when done. */
  targetId: string | null;
  changed: number;
  missingFont: number;
  unmatched: number;
  oneStyle: number;
  /** Why, when failed. */
  error: string;
}

export interface TranslateRun {
  frames: ReadonlyArray<FrameStrings>;
  languages: ReadonlyArray<Language>;
  keep: ReadonlyArray<string>;
  inPlace: boolean;
  glossary?: ReadonlyArray<GlossaryEntry>;
  formality?: Formality;
  guide?: StyleGuide | null;
  /** One model request. Rejects with an Error whose message can be shown as it is. */
  ask: (request: JsonRequest) => Promise<TranslateReply>;
  /** Write one frame's translation into the file. */
  apply: (request: ApplyRequest) => Promise<AppliedFrame>;
  onProgress?: (progress: { done: number; total: number; language: string }) => void;
  /** Checked before each request. Requests already under way finish, and frames that are complete are still applied. */
  cancelled?: () => boolean;
  /** How many requests run at once. */
  parallel?: number;
}

export interface TranslateOutcome {
  /** One entry per frame and language that was attempted, in that order. */
  results: FrameResult[];
  requests: number;
  placeholderChanges: number;
  glossaryMisses: number;
  /** Why the run gave up early, when the first request showed that none could work (a rejected key, for one). */
  stopped: string | null;
  cancelled: boolean;
}

export const IN_PLACE_ONE_LANGUAGE = 'Translating in place works with one language. Choose one, or turn it off to get a duplicate per language.';
const CANCELLED = 'Stopped before this was translated.';

/**
 * Translate every frame into every language: ask in chunks, then write each frame whose strings all came back.
 * A failed request only fails the frames that needed it. Nothing here touches the network or the file directly;
 * `ask` and `apply` do, which is also how the tests drive it.
 */
export async function runTranslation(run: TranslateRun): Promise<TranslateOutcome> {
  if (run.languages.length === 0) throw new Error('Choose at least one language.');
  if (run.inPlace && run.languages.length > 1) throw new Error(IN_PLACE_ONE_LANGUAGE);
  const job = buildJob(run.frames);
  const chunks = jobChunks(job);
  const out: TranslateOutcome = { results: [], requests: 0, placeholderChanges: 0, glossaryMisses: 0, stopped: null, cancelled: false };
  const total = chunks.length * run.languages.length;
  let done = 0;
  let succeeded = 0;

  for (const language of run.languages) {
    if (run.cancelled && run.cancelled()) {
      out.cancelled = true;
      break;
    }
    const glossary = glossaryFor(run.glossary || [], language.code);
    const translated = new Map<string, string>();
    const failed = new Map<string, string>();
    const work = async (units: Unit[]): Promise<void> => {
      if (out.stopped === null && run.cancelled && run.cancelled()) out.cancelled = true;
      if (out.stopped !== null || out.cancelled) {
        for (const u of units) failed.set(u.key, out.stopped !== null ? out.stopped : CANCELLED);
        return;
      }
      out.requests++;
      try {
        const reply = await run.ask({ system: TRANSLATE_SYSTEM, user: translateUser(language, run.keep, units, { glossary, formality: run.formality, guide: run.guide }), schema: TRANSLATE_SCHEMA });
        const read = readTranslations(units, reply, glossary);
        read.texts.forEach((text, key) => translated.set(key, text));
        out.placeholderChanges += read.placeholderChanges;
        out.glossaryMisses += read.glossaryMisses;
        succeeded++;
      } catch (err) {
        const message = errorText(err);
        for (const u of units) failed.set(u.key, message);
        // Before anything has worked, an error that a retry cannot fix means the key or the model is wrong: stop asking.
        if (succeeded === 0 && !mayRetry(err)) out.stopped = message;
      }
      done++;
      if (run.onProgress) run.onProgress({ done, total, language: language.name });
    };
    // The very first request goes alone, so a rejected key costs one request and not a burst of them.
    const alone = succeeded === 0 ? 1 : 0;
    await runPool(chunks.slice(0, alone), 1, work);
    await runPool(chunks.slice(alone), run.parallel === undefined ? 3 : run.parallel, work);

    for (const frame of run.frames) {
      const result: FrameResult = { frameId: frame.id, frame: frame.name, language: language.name, status: 'nothing', targetId: null, changed: 0, missingFont: 0, unmatched: 0, oneStyle: 0, error: '' };
      const outcome = frameOutcome(frame, job, translated, failed);
      if (!outcome.ok) {
        result.status = 'failed';
        result.error = outcome.error;
      } else if (outcome.items.length > 0) {
        try {
          const applied = await run.apply({ frameId: frame.id, language: language.name, inPlace: run.inPlace, items: outcome.items });
          result.status = 'done';
          result.targetId = applied.id;
          result.changed = applied.changed;
          result.missingFont = applied.missingFont;
          result.unmatched = applied.unmatched;
          result.oneStyle = applied.oneStyle;
        } catch (err) {
          result.status = 'failed';
          result.error = errorText(err);
        }
      }
      out.results.push(result);
    }
    if (out.stopped !== null || out.cancelled) break;
  }
  return out;
}
