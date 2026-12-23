// Draws avatars with DiceBear. Runs offline: the styles are bundled, a seed goes in and SVG text comes out.
// Only the UI imports this file, so the style data stays out of the sandbox bundle.
import { createAvatar, type Style } from '@dicebear/core';
import * as initials from '@dicebear/initials';
import * as lorelei from '@dicebear/lorelei';
import * as openPeeps from '@dicebear/open-peeps';
import * as shapes from '@dicebear/shapes';
import * as thumbs from '@dicebear/thumbs';
import { LETTERS, type AvatarItem, type AvatarStyleId } from './avatars';
import { stripMetadata } from './svg';

type AnyStyle = Style<Record<string, unknown>>;

const STYLES: Record<AvatarStyleId, AnyStyle> = {
  initials: initials as unknown as AnyStyle,
  shapes: shapes as unknown as AnyStyle,
  thumbs: thumbs as unknown as AnyStyle,
  'open-peeps': openPeeps as unknown as AnyStyle,
  lorelei: lorelei as unknown as AnyStyle,
};

export interface ArtOptions {
  /** From backgroundColors(): undefined keeps the style's own colours. */
  background?: string[];
  /** Sets width and height on the SVG, in px. Needed before it is drawn to a canvas. */
  size?: number;
  /** Height of the letters of initials, as a share of the avatar. */
  letters?: number;
}

export interface AvatarArt {
  seed: string;
  svg: string;
  /** Set for the initials style: what to write and in which colours, so the canvas can use a real text layer. */
  initials: { text: string; color: string; background: string | null } | null;
}

/** The same style, seed and options always give the same SVG. */
export function makeAvatar(style: AvatarStyleId, seed: string, options: ArtOptions = {}): AvatarArt {
  const input: Record<string, unknown> = { seed, clip: false };
  if (options.size) input.size = Math.round(options.size);
  if (options.background) input.backgroundColor = options.background;
  if (style === 'initials') {
    // Inter when the machine has it, so previews and image fills match the Inter text layer drawn on the canvas.
    input.fontFamily = ['Inter', 'Arial', 'sans-serif'];
    input.fontWeight = 500;
    input.fontSize = Math.round((options.letters || LETTERS) * 100);
  }
  const result = createAvatar(STYLES[style], input);
  const svg = stripMetadata(result.toString());
  if (style !== 'initials') return { seed, svg, initials: null };
  const extra = result.toJson().extra;
  const background = typeof extra.primaryBackgroundColor === 'string' && extra.primaryBackgroundColor !== 'transparent' ? extra.primaryBackgroundColor : null;
  return {
    seed,
    svg,
    initials: {
      text: typeof extra.initials === 'string' ? extra.initials : '',
      color: typeof extra.textColor === 'string' && extra.textColor !== 'transparent' ? extra.textColor : '#ffffff',
      background,
    },
  };
}

/** What the sandbox needs to draw this avatar as vector layers. */
export function toAvatarItem(art: AvatarArt): AvatarItem {
  if (art.initials) return { kind: 'initials', name: art.seed, text: art.initials.text, color: art.initials.color, background: art.initials.background };
  return { kind: 'svg', name: art.seed, svg: art.svg };
}
