// Rewrite, the pure part: what to ask for, what each text layer has room for, and which options are usable.
// The request itself is made by askJson in llm.ts, from the panel.
import { hasText } from './edits';
import { chunk, type JsonRequest, type ObjectSchema } from './llm';
import { samePlaceholders } from './placeholders';
import { readMarks, stripMarks } from './runs';
import { errorText, mayRetry, runPool } from './run';
import { avoidedIn, guideLines, type StyleGuide } from './style-guide';
import { keepOuterSpace } from './translate';

export type RewriteTask = 'rewrite' | 'shorten' | 'lengthen' | 'simplify' | 'grammar' | 'tone' | 'brief';

export const TASKS: ReadonlyArray<{ value: RewriteTask; label: string }> = [
  { value: 'rewrite', label: 'Rewrite' },
  { value: 'shorten', label: 'Shorten' },
  { value: 'lengthen', label: 'Lengthen' },
  { value: 'simplify', label: 'Simplify' },
  { value: 'grammar', label: 'Fix grammar' },
  { value: 'tone', label: 'Change tone' },
  { value: 'brief', label: 'From a brief' },
];

export const TONES: ReadonlyArray<{ value: string; label: string; asks: string }> = [
  { value: 'friendly', label: 'Friendly', asks: 'friendly: warm and easy, the way a helpful colleague talks' },
  { value: 'professional', label: 'Professional', asks: 'professional: composed and precise, without jargon or stiffness' },
  { value: 'casual', label: 'Casual', asks: 'casual: relaxed everyday speech, contractions welcome' },
  { value: 'formal', label: 'Formal', asks: 'formal: full sentences, no contractions, no slang' },
  { value: 'confident', label: 'Confident', asks: 'confident: states things plainly, no hedging' },
  { value: 'reassuring', label: 'Reassuring', asks: 'reassuring: calm, tells people what happens next and that nothing is lost' },
  { value: 'empathetic', label: 'Empathetic', asks: 'empathetic: shows understanding of the situation before asking for anything' },
  { value: 'direct', label: 'Direct', asks: 'direct: the action or the fact first, nothing around it' },
  { value: 'playful', label: 'Playful', asks: 'playful: light, with a small surprise in the wording, never at the reader’s expense' },
  { value: 'witty', label: 'Witty', asks: 'witty: dry humour in few words, still clear at a glance' },
  { value: 'enthusiastic', label: 'Enthusiastic', asks: 'enthusiastic: energetic and positive, at most one exclamation mark' },
  { value: 'inspiring', label: 'Inspiring', asks: 'inspiring: about what the reader can achieve, concrete and not grand' },
  { value: 'persuasive', label: 'Persuasive', asks: 'persuasive: leads with the benefit to the reader and gives a reason to act' },
  { value: 'urgent', label: 'Urgent', asks: 'urgent: time matters, stated as a fact and without alarm' },
  { value: 'neutral', label: 'Neutral', asks: 'neutral: factual, no opinion and no selling' },
  { value: 'technical', label: 'Technical', asks: 'technical: exact terms for a reader who knows the subject' },
  { value: 'elegant', label: 'Elegant', asks: 'elegant: quiet and refined, few adjectives' },
];

/** What a text layer has room for, measured in Figma. */
export interface Room {
  /** Lines the box holds, or the lines the text takes now when the box grows with it. */
  lines: number;
  /** About how many characters go into those lines at this font size. */
  characters: number;
  /** True when the box has a set size, so longer text would be cut off. */
  fixed: boolean;
}

export interface RewriteLayer {
  id: string;
  /** The layer's own name, a hint about what it is for. */
  name: string;
  path: string;
  /** The text as it stands. */
  text: string;
  /** The text with its styles marked, when it has more than one. */
  marked?: string;
  room: Room | null;
  /** The layer shows a variable, and would stop following it. Only a layer that was picked by hand is taken all the same. */
  bound?: boolean;
}

export interface RewriteGather {
  layers: RewriteLayer[];
  hidden: number;
  /** Text layers inside the selection that show a variable, so they were left out. */
  bound: number;
  truncated: boolean;
}

export type LimitKind = 'none' | 'fit' | 'characters' | 'lines';

export interface RewriteOptions {
  task: RewriteTask;
  tone: string;
  brief: string;
  limit: LimitKind;
  /** The number for a character or line limit. */
  max: number;
  /** Options per layer, 3 to 5. */
  count: number;
}

export const DEFAULT_REWRITE: RewriteOptions = { task: 'rewrite', tone: 'friendly', brief: '', limit: 'fit', max: 40, count: 4 };

/** Layers sent in one request. Few, so that every option gets some thought and replies stay short. */
export const REWRITE_CHUNK = 12;

/** The id used when copy is written from a brief with nothing selected. */
export const LOOSE = 'new';

/** Layers with something to work on. A brief fills any layer, also an empty one. */
export function rewritable(layers: ReadonlyArray<RewriteLayer>, task: RewriteTask): RewriteLayer[] {
  return layers.filter((l) => task === 'brief' || hasText(l.text));
}

export interface Limits {
  characters?: number;
  lines?: number;
}

/** The limit for one layer. Shortening always asks for less than there is now. */
export function limitsFor(layer: RewriteLayer, options: RewriteOptions): Limits {
  const out: Limits = {};
  const now = layer.text.trim().length;
  if (options.limit === 'characters') out.characters = Math.max(1, Math.round(options.max));
  if (options.limit === 'lines') {
    out.lines = Math.max(1, Math.round(options.max));
    if (layer.room && layer.room.lines > 0) out.characters = Math.max(1, Math.floor((layer.room.characters / layer.room.lines) * out.lines));
  }
  if (options.limit === 'fit' && layer.room) {
    // A box that grows with its text has room for longer text when that is what was asked for.
    if (layer.room.fixed || options.task !== 'lengthen') {
      out.characters = layer.room.characters;
      out.lines = layer.room.lines;
    }
  }
  if (options.task === 'shorten' && options.limit !== 'characters' && now > 4) out.characters = Math.min(out.characters === undefined ? Infinity : out.characters, Math.max(3, Math.floor(now * 0.7)));
  return out;
}

export const REWRITE_SYSTEM = `You are a product writer. You work on the text of a design file, such as an app screen or a web page, and give the designer several versions of each text to choose from.

Each request says what to do, how many versions to write, sometimes a style guide, and gives a JSON array of layers. Each layer has an id, the screen and layer name it belongs to, its current text, and sometimes the most characters or lines it can hold.

How to write the versions:
- Write in the language of the current text, unless the brief says otherwise.
- Keep the meaning and every fact. Do not add claims, numbers, names or features that are not in the text or the brief.
- Make the versions of one text really different from each other in wording, not the same sentence with one word swapped. Fixing grammar is the exception: change only what is wrong, and give fewer versions when there is only one right answer.
- Fit the kind of text: a button label stays a short action, a heading has no full stop, body text reads as sentences.
- Stay within the limits. They count every character, spaces included.
- Keep placeholders such as {name}, {{count}} and %s, and markup, exactly as they are.
- Some texts carry style marks such as <x1>and</x1>. They show words with their own style, for example a link. Put the same marks around the words that take over that role. Never nest them or invent new ones.
- Follow the style guide when there is one: prefer its preferred words and never use the words to avoid.
- Write plain text. No quotation marks around a version, no numbering, no notes.

When you write from a brief, the layers are filled together: the first versions of all layers form one set that belongs together, the second versions another, and so on. Use the layer names and current texts as a hint of what goes where.

Reply with one item for every layer you were given, with the same id.`;

export const REWRITE_SCHEMA: ObjectSchema = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'options'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

const JOB: Record<RewriteTask, string> = {
  rewrite: 'Rewrite each text so it is clearer and reads better, at about the same length.',
  shorten: 'Make each text shorter. Keep what matters most.',
  lengthen: 'Make each text longer and more informative, without padding. Use only what is in the text and its context.',
  simplify: 'Say each text in simpler words and shorter sentences, for a reader in a hurry or with another first language.',
  grammar: 'Correct the spelling, grammar and punctuation of each text. Leave everything else as it is.',
  tone: '',
  brief: '',
};

/** One layer in a request, with the short id the model echoes back. */
export interface Slot {
  key: string;
  layer: RewriteLayer;
}

export interface RewriteAsk {
  options: RewriteOptions;
  guide: StyleGuide | null;
  slots: ReadonlyArray<Slot>;
  /** Versions already shown for a layer, so that new ones are different. Layer id to texts. */
  seen?: Record<string, ReadonlyArray<string>>;
}

/** The material for one request. */
export function rewriteUser(ask: RewriteAsk): string {
  const { options } = ask;
  const lines: string[] = [];
  if (options.task === 'tone') {
    const tone = TONES.filter((t) => t.value === options.tone)[0] || TONES[0];
    lines.push(`Rewrite each text in another tone: ${tone.asks}.`);
  } else if (options.task === 'brief') lines.push(`Write new copy from this brief: ${options.brief.trim()}`);
  else lines.push(JOB[options.task]);
  lines.push(`Versions per layer: ${Math.min(5, Math.max(3, options.count))}`);
  const guide = guideLines(ask.guide);
  if (guide.length > 0) lines.push('', ...guide);
  lines.push('', 'Layers, as JSON:');
  lines.push(
    JSON.stringify(
      ask.slots.map(({ key, layer }) => {
        const limits = limitsFor(layer, options);
        const seen = ask.seen && ask.seen[layer.id];
        return {
          id: key,
          ...(layer.path !== '' ? { layer: layer.path } : {}),
          text: layer.marked || layer.text,
          ...(limits.characters !== undefined ? { maxCharacters: limits.characters } : {}),
          ...(limits.lines !== undefined ? { maxLines: limits.lines } : {}),
          ...(seen && seen.length > 0 ? { alreadyShown: seen } : {}),
        };
      }),
    ),
  );
  return lines.join('\n');
}

export interface RewriteReply {
  items: Array<{ id: string; options: string[] }>;
}

export interface Version {
  /** What goes into the layer, with style marks when it has them. */
  marked: string;
  /** What the person reads. */
  text: string;
  /** Characters over the limit that was given, 0 when it is within it. */
  over: number;
  /** A placeholder such as {name} was lost or changed. */
  placeholder: boolean;
  /** Words of the style guide's avoid list that are in it. */
  avoided: string[];
  /** The style marks did not come back right, so the layer would take one style. */
  oneStyle: boolean;
}

/** Turn a reply into versions per layer id. Repeats, blanks and the text as it already is are left out. */
export function readVersions(ask: RewriteAsk, reply: RewriteReply): Record<string, Version[]> {
  const out: Record<string, Version[]> = {};
  const items = reply && Array.isArray(reply.items) ? reply.items : [];
  for (const slot of ask.slots) {
    const { layer } = slot;
    const item = items.filter((i) => i && i.id === slot.key)[0];
    const limits = limitsFor(layer, ask.options);
    const known = [layer.text.trim()].concat(((ask.seen && ask.seen[layer.id]) || []).map((t) => t.trim()));
    const versions: Version[] = [];
    for (const raw of item && Array.isArray(item.options) ? item.options : []) {
      if (typeof raw !== 'string') continue;
      const marked = keepOuterSpace(layer.text, raw);
      const text = stripMarks(marked);
      if (text.trim() === '' || known.indexOf(text.trim()) !== -1) continue;
      known.push(text.trim());
      const styles = layer.marked ? styleCount(layer.marked) : 0;
      versions.push({
        marked: styles > 0 ? marked : text,
        text,
        over: limits.characters === undefined ? 0 : Math.max(0, text.trim().length - limits.characters),
        placeholder: ask.options.task !== 'brief' && !samePlaceholders(layer.text, text),
        avoided: avoidedIn(text, ask.guide),
        oneStyle: styles > 0 && readMarks(marked, styles + 1) === null,
      });
      if (versions.length >= 5) break;
    }
    out[layer.id] = versions;
  }
  return out;
}

/** The highest mark in a marked text. */
function styleCount(marked: string): number {
  let max = 0;
  const re = /<x(\d+)>/g;
  for (let m = re.exec(marked); m; m = re.exec(marked)) max = Math.max(max, Number(m[1]));
  return max;
}

export interface RewriteRun {
  layers: ReadonlyArray<RewriteLayer>;
  options: RewriteOptions;
  guide: StyleGuide | null;
  seen?: Record<string, ReadonlyArray<string>>;
  ask: (request: JsonRequest) => Promise<RewriteReply>;
  onProgress?: (progress: { done: number; total: number }) => void;
  cancelled?: () => boolean;
  parallel?: number;
}

export interface RewriteOutcome {
  /** Layer id to its versions. A layer that is not in here was not answered. */
  versions: Record<string, Version[]>;
  failures: Array<{ message: string; layers: number }>;
  stopped: string | null;
  cancelled: boolean;
}

export function rewriteChunks(layers: ReadonlyArray<RewriteLayer>, task: RewriteTask): Slot[][] {
  const slots = rewritable(layers, task).map((layer, i) => ({ key: `t${i + 1}`, layer }));
  // A set written from a brief belongs together, so it goes in one request as far as that is reasonable.
  return chunk(slots, task === 'brief' ? REWRITE_CHUNK * 3 : REWRITE_CHUNK);
}

/** Ask for versions of every layer. A failed request only loses the layers it held. Nothing is written to the file. */
export async function runRewrite(run: RewriteRun): Promise<RewriteOutcome> {
  if (run.options.task === 'brief' && run.options.brief.trim() === '') throw new Error('Write a short brief first.');
  const chunks = rewriteChunks(run.layers, run.options.task);
  const out: RewriteOutcome = { versions: {}, failures: [], stopped: null, cancelled: false };
  let done = 0;
  let succeeded = 0;
  const work = async (slots: Slot[]): Promise<void> => {
    if (out.stopped === null && run.cancelled && run.cancelled()) out.cancelled = true;
    if (out.stopped !== null || out.cancelled) return;
    const ask: RewriteAsk = { options: run.options, guide: run.guide, slots, seen: run.seen };
    try {
      const reply = await run.ask({ system: REWRITE_SYSTEM, user: rewriteUser(ask), schema: REWRITE_SCHEMA });
      Object.assign(out.versions, readVersions(ask, reply));
      succeeded++;
    } catch (err) {
      const message = errorText(err);
      out.failures.push({ message, layers: slots.length });
      if (succeeded === 0 && !mayRetry(err)) out.stopped = message;
    }
    done++;
    if (run.onProgress) run.onProgress({ done, total: chunks.length });
  };
  // The very first request goes alone, so a rejected key costs one request and not a burst of them.
  await runPool(chunks.slice(0, 1), 1, work);
  await runPool(chunks.slice(1), run.parallel === undefined ? 3 : run.parallel, work);
  return out;
}

/** One version to write, with the text it was made from. */
export interface RewriteChange {
  id: string;
  was: string;
  marked: string;
}

export interface RewriteApplied {
  applied: string[];
  /** The layer's text changed after it was read, so it was left alone. */
  stale: string[];
  missingFont: string[];
  gone: string[];
  /** Layers whose mixed styles could not all be put back. */
  oneStyle: number;
}

/** How a version sits in its layer, measured in Figma. */
export interface Measured {
  lines: number;
  /** Taller than the box, so it would be cut off. */
  cut: boolean;
}
