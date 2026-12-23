// What a person typed for one email: kept as text on the frame, read back without trusting it.

export interface EmailSettings {
  preheader: string;
  /** Layer id to address. */
  links: Record<string, string>;
  /** Layer id to picture description. */
  alts: Record<string, string>;
  /** Row id to whether it stacks. */
  stack: Record<string, boolean>;
}

export const NO_EMAIL_SETTINGS: EmailSettings = { preheader: '', links: {}, alts: {}, stack: {} };

function only<T>(value: unknown, type: 'string' | 'boolean'): Record<string, T> {
  const out: Record<string, T> = {};
  if (value === null || typeof value !== 'object') return out;
  const source = value as Record<string, unknown>;
  for (const key of Object.keys(source)) if (typeof source[key] === type) out[key] = source[key] as T;
  return out;
}

export function parseEmailSettings(text: string): EmailSettings {
  if (!text) return { ...NO_EMAIL_SETTINGS };
  try {
    const data = JSON.parse(text) as Record<string, unknown>;
    if (data === null || typeof data !== 'object') return { ...NO_EMAIL_SETTINGS };
    return { preheader: typeof data.preheader === 'string' ? data.preheader : '', links: only<string>(data.links, 'string'), alts: only<string>(data.alts, 'string'), stack: only<boolean>(data.stack, 'boolean') };
  } catch (_e) {
    return { ...NO_EMAIL_SETTINGS };
  }
}

const LAYERED = ['links', 'alts', 'stack'] as const;

/** Every layer the settings speak of. A line of a wrapping row is "layer/2" and belongs to its layer. */
export function layersIn(settings: EmailSettings): string[] {
  const out: string[] = [];
  for (const part of LAYERED) {
    for (const key of Object.keys(settings[part])) {
      const id = key.split('/')[0];
      if (out.indexOf(id) === -1) out.push(id);
    }
  }
  return out;
}

/** The same settings for other layers, as after the email was duplicated. Layers without a new id keep theirs. */
export function moveSettings(settings: EmailSettings, ids: Record<string, string>): EmailSettings {
  const moved = <T>(from: Record<string, T>): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const key of Object.keys(from)) {
      const [id, ...line] = key.split('/');
      out[[ids[id] || id, ...line].join('/')] = from[key];
    }
    return out;
  };
  return { preheader: settings.preheader, links: moved(settings.links), alts: moved(settings.alts), stack: moved(settings.stack) };
}
