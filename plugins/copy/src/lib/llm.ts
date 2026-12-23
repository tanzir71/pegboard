// The one place this suite talks to a language model. Runs in the UI iframe only.
// The person brings their own Claude API key; it is kept in Figma's client storage on their machine
// and sent to api.anthropic.com and nowhere else.
import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';

export type ModelId = 'claude-opus-5-6' | 'claude-sonnet-5-6' | 'claude-haiku-5-5';

export const MODELS: ReadonlyArray<{ value: ModelId; label: string }> = [
  { value: 'claude-opus-5-6', label: 'Claude Opus 5.6' },
  { value: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6' },
  { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
];

export const DEFAULT_MODEL: ModelId = 'claude-opus-5-6';

export interface LlmSettings {
  apiKey: string;
  model: ModelId;
}

export const EMPTY_SETTINGS: LlmSettings = { apiKey: '', model: DEFAULT_MODEL };

/** The storage key for LlmSettings, shared by every tool in this suite that uses a model. */
export const SETTINGS_KEY = 'llm.settings';

/** A JSON Schema whose root is an object. Write schemas as plain object literals typed with this. */
export type ObjectSchema = Parameters<typeof jsonSchemaOutputFormat>[0];

export interface JsonRequest {
  /** Stable instructions: what the job is and how to do it. */
  system: string;
  /** The material for this one request. */
  user: string;
  /** JSON Schema the reply must match. Every object needs `required` and `additionalProperties: false`. */
  schema: ObjectSchema;
}

/** An error whose message is already written for the person using the plugin. */
export class LlmError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable = false) {
    super(message);
    this.name = 'LlmError';
    this.retryable = retryable;
  }
}

// Server-side fallbacks let another Claude model answer if the chosen one declines. Haiku has none.
const FALLBACK_MODELS: ReadonlyArray<ModelId> = ['claude-opus-5-6', 'claude-sonnet-5-6'];
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

function explain(err: unknown): LlmError {
  if (err instanceof LlmError) return err;
  if (err instanceof Anthropic.AuthenticationError) return new LlmError('That API key was not accepted. Check it and try again.');
  if (err instanceof Anthropic.PermissionDeniedError) return new LlmError('This API key is not allowed to use that model.');
  if (err instanceof Anthropic.NotFoundError) return new LlmError('That model is not available to this API key.');
  if (err instanceof Anthropic.RateLimitError) return new LlmError('Rate limit reached. Wait a moment and try again.', true);
  if (err instanceof Anthropic.BadRequestError) return new LlmError(`The request was rejected: ${err.message}`);
  if (err instanceof Anthropic.APIConnectionError) return new LlmError('Could not reach api.anthropic.com. Check your connection.', true);
  if (err instanceof Anthropic.APIError) return new LlmError(`The Claude API returned an error (${err.status ?? 'unknown'}). Try again.`, true);
  return new LlmError(err instanceof Error ? err.message : 'Something went wrong while asking the model.');
}

/**
 * Sends one request and returns the reply as checked JSON.
 * Throws LlmError with a message that can be shown as it is.
 */
export async function askJson<T>(settings: LlmSettings, request: JsonRequest): Promise<T> {
  const apiKey = settings.apiKey.trim();
  if (!apiKey) throw new LlmError('Add your Claude API key first.');

  // The key belongs to the person running the plugin and never leaves their machine except to call the API,
  // which is the case this SDK switch exists for.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const withFallback = FALLBACK_MODELS.indexOf(settings.model) !== -1;

  // A reply that never matched the schema is worth one more try; anything else is reported.
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;
    try {
      response = await client.beta.messages.parse({
        model: settings.model,
        max_tokens: 16000,
        system: request.system,
        messages: [{ role: 'user', content: request.user }],
        output_config: { effort: 'low', format: jsonSchemaOutputFormat(request.schema) },
        ...(withFallback ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
      });
    } catch (err) {
      // parse() throws a plain error when the JSON was cut short.
      if (err instanceof Anthropic.APIError) throw explain(err);
      throw new LlmError('The reply was cut off. Try fewer layers at once.', true);
    }

    const stop: string | null = response.stop_reason;
    if (stop === 'schema_enforcement_failed') continue;
    if (stop === 'refusal') throw new LlmError('The model declined this text.');
    if (stop === 'max_tokens') throw new LlmError('The reply was too long. Try fewer layers at once.', true);
    if (stop !== 'end_turn' || response.parsed_output === null || response.parsed_output === undefined) {
      throw new LlmError('The model returned nothing usable. Try again.', true);
    }
    return response.parsed_output as T;
  }
  throw new LlmError('The model could not produce a valid reply. Try again with fewer layers.', true);
}

/** Split work into requests small enough to answer in one reply. */
export function chunk<T>(items: ReadonlyArray<T>, size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += Math.max(1, size)) out.push(items.slice(i, i + Math.max(1, size)));
  return out;
}
