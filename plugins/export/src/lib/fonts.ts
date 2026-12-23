// Finds the font of a PowerPoint file among the ones Figma has here, or the one that sets lines closest to it.

export interface WantedFont {
  family: string;
  bold: boolean;
  italic: boolean;
}

export interface FoundFont {
  family: string;
  style: string;
  /** False when another family stands in. */
  exact: boolean;
}

interface Named {
  family: string;
  style: string;
}

/** The first ones were drawn to take exactly as much room as the font they replace. The others look alike. */
const STAND_INS: Record<string, string[]> = {
  calibri: ['Carlito'],
  arial: ['Arimo', 'Helvetica Neue', 'Helvetica'],
  helvetica: ['Helvetica Neue', 'Arimo', 'Arial'],
  'helvetica neue': ['Helvetica', 'Arimo', 'Arial'],
  'times new roman': ['Tinos', 'Times'],
  times: ['Tinos', 'Times New Roman'],
  'courier new': ['Cousine', 'Courier'],
  courier: ['Cousine', 'Courier New'],
  cambria: ['Caladea'],
  georgia: ['Gelasio'],
  garamond: ['EB Garamond', 'Cormorant Garamond'],
  'franklin gothic': ['Libre Franklin'],
  'gill sans mt': ['Gill Sans', 'Gillius ADF'],
  'gill sans': ['Gill Sans MT'],
  'century gothic': ['Questrial', 'Didact Gothic'],
  'trebuchet ms': ['Fira Sans'],
  consolas: ['Inconsolata'],
  'segoe ui': ['Selawik', 'Open Sans'],
  verdana: ['DejaVu Sans'],
  tahoma: ['Verdana', 'DejaVu Sans'],
  'book antiqua': ['Palatino', 'Palatino Linotype'],
  'palatino linotype': ['Palatino', 'Book Antiqua'],
};
const LAST: string[] = ['Inter', 'Roboto', 'Arial'];

const WEIGHT_WORDS = /^(.+?) (thin|extra ?light|ultra ?light|light|semi ?light|book|medium|semi ?bold|demi ?bold|demi|bold|extra ?bold|ultra ?bold|black|heavy)$/i;
const plain = (text: string): string => text.toLowerCase().replace(/[\s-]/g, '').replace('demibold', 'semibold').replace(/^demi$/, 'semibold').replace('ultra', 'extra');

const REGULAR = ['regular', 'book', 'roman', 'normal', '', 'medium', 'light'];
const BOLD = ['bold', 'semibold', 'extrabold', 'heavy', 'black', 'medium'];

/** The style of a family that comes closest. */
function styleFor(styles: ReadonlyArray<string>, weight: string, bold: boolean, italic: boolean): string {
  const parts = styles.map((style) => {
    const flat = plain(style);
    const slanted = /italic|oblique/.test(flat);
    return { style, slanted, weight: flat.replace(/italic|oblique/, '') };
  });
  const wanted = bold ? BOLD : weight ? [weight, ...REGULAR] : REGULAR;
  const rank = (p: { slanted: boolean; weight: string }) => {
    const at = wanted.indexOf(p.weight);
    return (p.slanted === italic ? 0 : 100) + (at === -1 ? 50 : at);
  };
  return parts.slice().sort((a, b) => rank(a) - rank(b))[0].style;
}

export type Fonts = Map<string, { family: string; styles: string[] }>;

export function fontsByFamily(available: ReadonlyArray<Named>): Fonts {
  const out: Fonts = new Map();
  for (const { family, style } of available) {
    const key = family.toLowerCase();
    const entry = out.get(key);
    if (entry) entry.styles.push(style);
    else out.set(key, { family, styles: [style] });
  }
  return out;
}

export function matchFont(wanted: WantedFont, fonts: Fonts): FoundFont {
  const name = wanted.family.trim().toLowerCase();
  const split = WEIGHT_WORDS.exec(name);
  const base = split ? split[1] : name;
  const weight = split ? plain(split[2]) : '';
  const heavy = wanted.bold || weight === 'bold';
  const take = (key: string, exact: boolean, asWeight: string): FoundFont | null => {
    const entry = fonts.get(key.toLowerCase());
    return entry ? { family: entry.family, style: styleFor(entry.styles, asWeight, heavy, wanted.italic), exact } : null;
  };
  const own = take(name, true, '') || (split && take(base, true, weight));
  if (own) return own;
  for (const other of [...(STAND_INS[name] || []), ...(STAND_INS[base] || []), ...LAST]) {
    const found = take(other, false, weight);
    if (found) return found;
  }
  const any = fonts.values().next().value;
  return { family: any ? any.family : 'Inter', style: any ? styleFor(any.styles, weight, heavy, wanted.italic) : 'Regular', exact: false };
}

export const fontKey = (font: WantedFont): string => `${font.family}|${font.bold ? 'b' : ''}${font.italic ? 'i' : ''}`;
