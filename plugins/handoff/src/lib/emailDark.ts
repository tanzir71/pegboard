// Dark mode for email, pure side: the dark partner of every colour, and the classes that switch to it.
// A variable with a dark mode decides for itself. Everything else is worked out from what it sits on.
import { contrastRatio, hexToRgb, hslToRgb, rgbToHex, rgbToHsl, suggestPassing, type RGB, type RGBA } from '@ofp/shared';
import type { SnapVariable } from './snapshot';

export type DarkRole = 'bg' | 'tx' | 'bd';

/** What a layer sits on, by day and by night. */
export interface Ground {
  light: RGB;
  dark: RGB;
}

const PROPERTY: Record<DarkRole, string> = { bg: 'background-color', tx: 'color', bd: 'border-color' };

const plain = (c: RGB): RGB => ({ r: c.r, g: c.g, b: c.b });

/** The value a colour variable has in a mode with "dark" or "night" in its name. */
export function darkValue(name: string | undefined, variables: ReadonlyArray<SnapVariable>): RGB | null {
  if (!name) return null;
  const variable = variables.filter((v) => v.name === name && v.type === 'color')[0];
  const mode = variable ? variable.modes.filter((m) => /dark|night/i.test(m.name))[0] : undefined;
  return mode && typeof mode.value === 'object' ? plain(mode.value as RGBA) : null;
}

/** The colour around the email: the darkest surface there is. */
export function darkPage(c: RGB): RGB {
  const { h, s, l } = rgbToHsl(c);
  return l < 0.3 ? plain(c) : hslToRgb(h, Math.min(s, 0.12), 0.07);
}

/** A light surface turns dark and keeps a trace of its hue. A strong colour stays, unless it would vanish into what is behind it. */
export function darkSurface(c: RGB, behind: Ground): RGB {
  const { h, s, l } = rgbToHsl(c);
  if (l >= 0.7) return hslToRgb(h, l > 0.97 ? 0 : Math.min(s, 0.35), 0.11 + (1 - l) * 0.5);
  if (contrastRatio(c, behind.dark) < 1.25 && contrastRatio(c, behind.light) >= 1.25) return hslToRgb(h, s, Math.max(0.9, 1 - l));
  return plain(c);
}

/** Text and lines: kept when they still read, flipped when they do not. Quiet text stays as quiet as it was. */
export function darkInk(c: RGB, on: Ground): RGB {
  const target = Math.min(4.5, contrastRatio(c, on.light));
  if (contrastRatio(c, on.dark) >= target) return plain(c);
  const { h, s, l } = rgbToHsl(c);
  const flipped = hslToRgb(h, s, Math.min(0.94, 1 - l * 0.7));
  if (contrastRatio(flipped, on.dark) >= target) return flipped;
  return suggestPassing(c, on.dark, target) || (contrastRatio({ r: 1, g: 1, b: 1 }, on.dark) > 4.5 ? { r: 1, g: 1, b: 1 } : { r: 0, g: 0, b: 0 });
}

/** Hands out one class per colour pair and writes the rules for them. */
export class DarkClasses {
  private pairs: Array<{ role: DarkRole; name: string; key: string; dark: string }> = [];

  /** The class that switches this colour, or '' when it is the same at night. */
  use(role: DarkRole, light: RGB, dark: RGB): string {
    const from = rgbToHex(plain(light));
    const to = rgbToHex(plain(dark));
    if (from === to) return '';
    const key = `${role} ${from} ${to}`;
    const known = this.pairs.filter((p) => p.key === key)[0];
    if (known) return known.name;
    const name = `${role}-${this.pairs.filter((p) => p.role === role).length + 1}`;
    this.pairs.push({ role, name, key, dark: to });
    return name;
  }

  get size(): number {
    return this.pairs.length;
  }

  /** The media query most clients read, then the attribute Outlook on the web and on phones puts on what it darkens. */
  css(): string[] {
    if (this.pairs.length === 0) return [];
    const rule = (p: { role: DarkRole; name: string; dark: string }, before: string) => `${before}.${p.name} { ${PROPERTY[p.role]}: ${p.dark} !important; }`;
    return ['@media (prefers-color-scheme: dark) {', ...this.pairs.map((p) => rule(p, '  ')), '}', ...this.pairs.map((p) => rule(p, p.role === 'bg' ? '[data-ogsb] ' : '[data-ogsc] '))];
  }
}

export function groundFrom(light: string, dark?: string): Ground {
  const l = hexToRgb(light) || { r: 1, g: 1, b: 1 };
  const d = (dark && hexToRgb(dark)) || darkPage(l);
  return { light: plain(l), dark: plain(d) };
}
