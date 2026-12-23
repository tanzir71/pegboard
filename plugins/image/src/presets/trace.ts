// Every style the Trace tool ships, each set up for one kind of picture.
import type { TraceSettings } from '../lib/trace';
import type { Preset } from './preset';

export interface TracePreset extends Preset {
  settings: TraceSettings;
}

const style = (colours: number, detail: number, smoothing: number, blur: number, closeGaps: boolean, dropBackground: boolean, extra: Partial<TraceSettings> = {}): TraceSettings => ({
  tone: 'colour',
  threshold: 128,
  auto: false,
  evenPaper: false,
  colours,
  detail,
  smoothing,
  blur,
  closeGaps,
  dropBackground,
  pixel: false,
  outline: false,
  centre: false,
  line: 0,
  stacked: false,
  dropWhite: false,
  ...extra,
});

export const TRACE_PRESETS: TracePreset[] = [
  { id: 'photo-simple', label: 'Simple photo', group: 'Photo', note: 'A light, editable version of a photo', settings: style(10, 35, 40, 3, true, false) },
  { id: 'photo', label: 'Photo', group: 'Photo', note: 'An everyday photo trace', settings: style(16, 50, 30, 2, true, false) },
  { id: 'photo-fine', label: 'Fine photo', group: 'Photo', note: 'The closest match. Makes many paths', settings: style(32, 60, 20, 1, true, false) },
  { id: 'cutout', label: 'Cut paper', group: 'Photo', note: 'Large paper shapes, for backgrounds', settings: style(6, 10, 85, 5, true, false) },
  { id: 'icon', label: 'Icon', group: 'Flat colour', note: 'Small icons and interface glyphs', settings: style(3, 70, 25, 0, false, true) },
  { id: 'logo', label: 'Logo', group: 'Flat colour', note: 'Flat logos in several colours, without halos', settings: style(6, 45, 25, 0, true, true) },
  { id: 'cartoon', label: 'Cartoon', group: 'Flat colour', note: 'Comics, stickers, outlined characters', settings: style(12, 50, 25, 1, true, false) },
  { id: 'illustration', label: 'Illustration', group: 'Flat colour', note: 'Digital art with shading and many colours', settings: style(20, 55, 20, 0, true, false) },
  { id: 'screen-print', label: 'Screen print', group: 'Flat colour', note: 'A few spot colours, one layer per ink', settings: style(4, 40, 30, 2, true, false) },
  { id: 'poster', label: 'Poster', group: 'Flat colour', note: 'A bold, simplified image', settings: style(8, 45, 35, 2, true, false) },
  { id: 'stacked-sheets', label: 'Stacked sheets', group: 'Flat colour', note: 'Whole sheets laid over each other, for cutting and print', settings: style(6, 28, 55, 3, false, false, { stacked: true }) },
  { id: 'cut-out-art', label: 'No white', group: 'Flat colour', note: 'Art on white paper, without the paper', settings: style(12, 50, 28, 1, false, false, { stacked: true, dropWhite: true }) },
  { id: 'pixel', label: 'Pixel art', group: 'Flat colour', note: 'Exact squares, for sprites and pixel art', settings: style(32, 100, 0, 0, false, false, { pixel: true }) },
  { id: 'logo-mono', label: 'Mono logo', group: 'Black and white', note: 'One-colour marks, lettering, stamps', settings: style(2, 60, 30, 0, false, true, { tone: 'mono', auto: true }) },
  { id: 'line-art', label: 'Line art', group: 'Black and white', note: 'Clean pen or digital line work', settings: style(2, 78, 20, 0, false, true, { tone: 'mono', auto: true }) },
  { id: 'ink', label: 'Ink', group: 'Black and white', note: 'Brush and ink, with rough edges kept', settings: style(2, 92, 8, 0, false, true, { tone: 'mono', threshold: 110 }) },
  { id: 'signature', label: 'Signature', group: 'Black and white', note: 'Handwriting photographed on paper, even in shadow', settings: style(2, 55, 35, 1, false, true, { tone: 'mono', threshold: 170, evenPaper: true }) },
  { id: 'pencil', label: 'Pencil', group: 'Black and white', note: 'Faint pencil sketches', settings: style(2, 55, 20, 1, false, true, { tone: 'mono', threshold: 205, evenPaper: true }) },
  { id: 'technical', label: 'Technical', group: 'Black and white', note: 'Plans, diagrams, thin straight lines', settings: style(2, 75, 10, 0, false, true, { tone: 'mono', threshold: 205, evenPaper: true }) },
  { id: 'silhouette', label: 'Silhouette', group: 'Black and white', note: 'A solid shape from anything on white', settings: style(2, 20, 45, 2, false, true, { tone: 'mono', threshold: 230 }) },
  { id: 'stencil', label: 'Stencil', group: 'Black and white', note: 'Photos in two tones, for vinyl and laser cutting', settings: style(2, 30, 45, 3, false, false, { tone: 'mono', threshold: 128 }) },
  { id: 'outline', label: 'Outline', group: 'Black and white', note: 'Contours with no fill, for cutters and plotters', settings: style(2, 60, 30, 0, false, true, { tone: 'mono', auto: true, outline: true }) },
  { id: 'centre-line', label: 'Centre line', group: 'Black and white', note: 'One line down the middle of each stroke, as wide as it was drawn', settings: style(2, 60, 40, 1, false, true, { tone: 'mono', auto: true, centre: true }) },
  { id: 'monoline', label: 'Monoline', group: 'Black and white', note: 'Sketches redrawn with one even line', settings: style(2, 45, 55, 1, false, true, { tone: 'mono', threshold: 190, evenPaper: true, centre: true, line: 3 }) },
  { id: 'greyscale', label: 'Greyscale', group: 'Grey', note: 'Photos and art in shades of grey', settings: style(8, 55, 30, 1, true, false, { tone: 'grey' }) },
  { id: 'charcoal', label: 'Charcoal', group: 'Grey', note: 'Shaded pencil, charcoal and ink wash', settings: style(4, 50, 25, 2, false, true, { tone: 'grey' }) },
];

/** The id of the preset these settings are, or '' once one was changed by hand. */
export function tracePresetOf(settings: TraceSettings): string {
  for (const { id, settings: s } of TRACE_PRESETS) if ((Object.keys(s) as Array<keyof TraceSettings>).every((key) => s[key] === settings[key])) return id;
  return '';
}
