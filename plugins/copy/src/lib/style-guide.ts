// The writing style that Rewrite, Translate and Proofread share: a voice, words to use and words to avoid.
import { escapeRegExp } from '@ofp/shared';

export interface StyleGuide {
  /** How the product sounds, in the person's own words. */
  voice: string;
  use: string;
  avoid: string;
  on: boolean;
}

export const STYLE_GUIDE_KEY = 'copy.styleGuide';
export const EMPTY_GUIDE: StyleGuide = { voice: '', use: '', avoid: '', on: true };

/** Words from a field, one per line or separated by commas. */
export function guideWords(field: string): string[] {
  const out: string[] = [];
  for (const part of (field || '').split(/[,;\n]+/)) {
    const word = part.trim();
    if (word !== '' && out.indexOf(word) === -1) out.push(word);
  }
  return out;
}

export function hasGuide(guide: StyleGuide): boolean {
  return guide.voice.trim() !== '' || guideWords(guide.use).length > 0 || guideWords(guide.avoid).length > 0;
}

/** The guide as lines of a request. Empty when there is none or it is switched off. */
export function guideLines(guide: StyleGuide | null | undefined): string[] {
  if (!guide || !guide.on || !hasGuide(guide)) return [];
  const lines = ['Style guide of this product:'];
  if (guide.voice.trim() !== '') lines.push(`- Voice: ${guide.voice.trim().replace(/\s+/g, ' ')}`);
  const use = guideWords(guide.use);
  const avoid = guideWords(guide.avoid);
  if (use.length > 0) lines.push(`- Preferred words: ${use.join(', ')}`);
  if (avoid.length > 0) lines.push(`- Words to avoid: ${avoid.join(', ')}`);
  return lines;
}

/** The words to avoid that a text uses, as whole words, whatever their case. */
export function avoidedIn(text: string, guide: StyleGuide | null | undefined): string[] {
  if (!guide || !guide.on) return [];
  return guideWords(guide.avoid).filter((word) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(word)}($|[^\\p{L}\\p{N}])`, 'iu').test(text));
}

/** "Warm and direct, 4 words to use, 2 to avoid" */
export function guideSummary(guide: StyleGuide): string {
  const use = guideWords(guide.use).length;
  const avoid = guideWords(guide.avoid).length;
  const words = [use > 0 ? `${use} to use` : '', avoid > 0 ? `${avoid} to avoid` : ''].filter((s) => s !== '').join(', ');
  const voice = guide.voice.trim().split('\n')[0];
  return [voice, words === '' ? '' : `Words: ${words}`].filter((s) => s !== '').join(' · ');
}
