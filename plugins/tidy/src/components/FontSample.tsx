// Text set in a font from the file: with the browser's copy when it has one, otherwise with outlines Figma drew.
import { isItalic, styleWeight } from '../lib/fonts';

const known: Record<string, boolean> = {};
let context: CanvasRenderingContext2D | null = null;

const quote = (family: string) => `"${family.replace(/["\\]/g, '')}"`;

/**
 * Whether the browser can draw a family. Text in a font it lacks falls back, so its width equals the fallback's.
 * Two fallbacks are compared, because a font may share its widths with one of them.
 */
export function browserHas(family: string): boolean {
  if (family in known) return known[family];
  context = context || document.createElement('canvas').getContext('2d');
  if (!context) return false;
  const c = context;
  const width = (font: string) => {
    c.font = `72px ${font}`;
    return c.measureText('mmmMMwil1052').width;
  };
  known[family] = ['monospace', 'serif'].some((fallback) => width(`${quote(family)}, ${fallback}`) !== width(fallback));
  return known[family];
}

/** The CSS for a family and, when given, the weight and slant its style name stands for. */
export function fontCss(family: string, style?: string): Record<string, string | number> {
  const css: Record<string, string | number> = { fontFamily: `${quote(family)}, var(--font-sans)` };
  if (style !== undefined) {
    css.fontWeight = styleWeight(style);
    if (isItalic(style)) css.fontStyle = 'italic';
  }
  return css;
}

/** One line of text in a font. `svg` stands in when the browser lacks the font. It takes the theme's text colour. */
export function FontSample(props: { family: string; style?: string; text: string; svg?: string }) {
  if (props.svg && !browserHas(props.family)) {
    const mask = `url("data:image/svg+xml,${encodeURIComponent(props.svg)}")`;
    return <span class="tidy-outline" role="img" aria-label={props.text} style={{ maskImage: mask, WebkitMaskImage: mask }} />;
  }
  return (
    <span class="tidy-specimen" style={fontCss(props.family, props.style)}>
      {props.text}
    </span>
  );
}
