// Every texture the Noise tool ships.
import type { NoiseBlend, NoiseKind, NoiseSettings } from '../lib/noise';
import type { Preset } from './preset';

/** What a texture decides. The seed, and how the tile is put on a layer, stay as the person left them. */
export type Texture = Omit<NoiseSettings, 'seed' | 'mode' | 'density'>;

export interface NoisePreset extends Preset {
  settings: Texture;
  /** The plain colour its tile is shown on, when a photo would hide what it does. */
  ground?: string;
}

const texture = (
  kind: NoiseKind,
  size: number,
  colour: number,
  intensity: number,
  scale: number,
  contrast: number,
  octaves: number,
  blend: NoiseBlend,
  opacity: number,
  extra: Partial<Pick<Texture, 'coverage' | 'stretch' | 'warp' | 'direction' | 'tint'>> = {},
): Texture => ({ kind, size, colour, intensity, scale, contrast, octaves, coverage: 50, stretch: 1, warp: 0, direction: 'x', tint: '', blend, opacity, ...extra });

export const NOISE_PRESETS: NoisePreset[] = [
  { id: 'subtle', label: 'Subtle', group: 'Interface', note: 'Barely there, for coloured interface surfaces', settings: texture('gaussian', 256, 0, 50, 1, 0, 4, 'SOFT_LIGHT', 30) },
  { id: 'on-white', label: 'On white', group: 'Interface', note: 'For white and near-white layers, where overlay shows nothing', settings: texture('gaussian', 256, 0, 100, 1, 0, 4, 'MULTIPLY', 8), ground: '#FFFFFF' },
  { id: 'on-black', label: 'On black', group: 'Interface', note: 'For black and near-black layers', settings: texture('gaussian', 256, 0, 100, 1, 0, 4, 'SCREEN', 8), ground: '#14171A' },
  { id: 'gradient', label: 'Gradient', group: 'Interface', note: 'The strong grainy gradient', settings: texture('gaussian', 256, 0, 100, 1, 30, 4, 'OVERLAY', 40) },
  { id: 'no-banding', label: 'No banding', group: 'Interface', note: 'Even, fine specks that hide the steps in a gradient', settings: texture('even', 256, 0, 60, 1, 0, 4, 'SOFT_LIGHT', 35) },
  { id: 'film-fine', label: 'Fine film', group: 'Film', note: 'Slow, clean film', settings: texture('gaussian', 512, 0, 40, 1, -20, 4, 'OVERLAY', 30) },
  { id: 'film-35', label: '35 mm', group: 'Film', note: 'General cinema film', settings: texture('gaussian', 512, 0, 60, 2, 0, 4, 'OVERLAY', 45) },
  { id: 'film-colour', label: 'Colour film', group: 'Film', note: 'Colour negative, ISO 400', settings: texture('gaussian', 512, 50, 60, 2, 0, 4, 'OVERLAY', 40) },
  { id: 'film-bw', label: 'Black and white', group: 'Film', note: 'Black and white, ISO 400', settings: texture('gaussian', 512, 0, 80, 2, 20, 4, 'OVERLAY', 42) },
  { id: 'film-pushed', label: 'Pushed film', group: 'Film', note: 'Gritty black and white, ISO 1600 and up', settings: texture('gaussian', 512, 0, 100, 3, 45, 4, 'OVERLAY', 42) },
  { id: 'film-16', label: '16 mm', group: 'Film', note: 'Documentary film', settings: texture('gaussian', 512, 30, 90, 3, 30, 4, 'OVERLAY', 38) },
  { id: 'film-8', label: '8 mm', group: 'Film', note: 'Home movies', settings: texture('gaussian', 512, 30, 100, 4, 40, 4, 'OVERLAY', 42) },
  { id: 'dust', label: 'Dust', group: 'Film', note: 'White specks from a dirty scan', settings: texture('gaussian', 512, 0, 100, 3, 90, 4, 'SCREEN', 70, { coverage: 1 }), ground: '#2A2622' },
  { id: 'scratches', label: 'Scratches', group: 'Film', note: 'Vertical marks from a projector', settings: texture('gaussian', 512, 0, 100, 1, 90, 4, 'SCREEN', 45, { coverage: 1, stretch: 32, direction: 'y' }), ground: '#2A2622' },
  { id: 'newsprint', label: 'Newsprint', group: 'Print', note: 'Dull, absorbent paper. Use on light layers', settings: texture('uniform', 256, 0, 60, 2, -20, 4, 'MULTIPLY', 30), ground: '#EFECE4' },
  { id: 'photocopy', label: 'Photocopy', group: 'Print', note: 'Hard black toner specks', settings: texture('uniform', 256, 0, 100, 1, 90, 4, 'OVERLAY', 35) },
  { id: 'mezzotint', label: 'Mezzotint', group: 'Print', note: 'Clotted ink, like an old engraving', settings: texture('gaussian', 256, 0, 100, 3, 95, 4, 'OVERLAY', 45) },
  { id: 'riso', label: 'Riso', group: 'Print', note: 'Paper showing through one layer of ink', settings: texture('gaussian', 512, 0, 100, 2, 70, 4, 'SCREEN', 55, { coverage: 15 }), ground: '#2F6F62' },
  { id: 'ink-speckle', label: 'Ink speckle', group: 'Print', note: 'Stray ink on light layers', settings: texture('gaussian', 512, 0, 100, 3, 90, 4, 'MULTIPLY', 80, { coverage: 3 }), ground: '#F7F5F0' },
  { id: 'stipple', label: 'Stipple', group: 'Print', note: 'A shade built from dots', settings: texture('uniform', 256, 0, 100, 1, 95, 4, 'MULTIPLY', 70, { coverage: 15 }), ground: '#F7F5F0' },
  { id: 'worn-ink', label: 'Worn ink', group: 'Print', note: 'A rubbed letterpress or old shirt print', settings: texture('clouds', 512, 0, 100, 2, 80, 6, 'SCREEN', 85, { coverage: 15 }), ground: '#B5432A' },
  { id: 'even-stipple', label: 'Even stipple', group: 'Print', note: 'Pen dots that keep their distance', settings: texture('even', 512, 0, 100, 2, 97, 4, 'MULTIPLY', 80, { coverage: 9 }), ground: '#F7F5F0' },
  { id: 'halftone', label: 'Halftone', group: 'Print', note: 'Newspaper dots that swell and shrink', settings: texture('halftone', 512, 0, 100, 2, 88, 3, 'MULTIPLY', 60, { coverage: 38 }), ground: '#F4F0E6' },
  { id: 'comic-dots', label: 'Comic dots', group: 'Print', note: 'Large light dots over flat colour', settings: texture('halftone', 512, 0, 100, 6, 92, 1, 'SCREEN', 55, { coverage: 34 }), ground: '#C8452E' },
  { id: 'blue-screen', label: 'Second ink', group: 'Print', note: 'Dots of blue ink on light layers', settings: texture('halftone', 512, 0, 100, 4, 90, 2, 'MULTIPLY', 85, { coverage: 40, tint: '#1F5FA8' }), ground: '#F7F1DF' },
  { id: 'paper', label: 'Paper', group: 'Surfaces', note: 'Rough paper on coloured layers', settings: texture('clouds', 512, 0, 60, 2, 0, 5, 'SOFT_LIGHT', 45), ground: '#E3D3B5' },
  { id: 'watercolour', label: 'Watercolour', group: 'Surfaces', note: 'Cold-pressed bumps, one even size', settings: texture('clouds', 512, 0, 70, 1, 0, 2, 'SOFT_LIGHT', 50), ground: '#C9D3CF' },
  { id: 'kraft', label: 'Kraft', group: 'Surfaces', note: 'Mottled card. Use on light layers', settings: texture('clouds', 512, 0, 50, 1, -20, 5, 'MULTIPLY', 35), ground: '#E7D3B0' },
  { id: 'sand', label: 'Sand', group: 'Surfaces', note: 'Coarse, bright granules', settings: texture('uniform', 256, 0, 100, 3, 10, 4, 'OVERLAY', 50), ground: '#D9BE8E' },
  { id: 'concrete', label: 'Concrete', group: 'Surfaces', note: 'A mottled wall with fine detail', settings: texture('clouds', 512, 0, 80, 4, 20, 6, 'OVERLAY', 45), ground: '#B4B2AC' },
  { id: 'plaster', label: 'Plaster', group: 'Surfaces', note: 'Broad, soft trowel marks', settings: texture('clouds', 512, 0, 80, 6, 10, 3, 'SOFT_LIGHT', 60), ground: '#D8CFC0' },
  { id: 'recycled', label: 'Recycled', group: 'Surfaces', note: 'Brown flecks in recycled paper', settings: texture('gaussian', 512, 0, 100, 3, 80, 4, 'MULTIPLY', 45, { coverage: 3, tint: '#5C4026' }), ground: '#EFE9DC' },
  { id: 'fibres', label: 'Fibres', group: 'Surfaces', note: 'Short fibres in handmade paper', settings: texture('gaussian', 512, 0, 100, 1, 70, 4, 'MULTIPLY', 30, { coverage: 6, stretch: 12 }), ground: '#F4F0E6' },
  { id: 'linen', label: 'Linen', group: 'Surfaces', note: 'Woven cloth', settings: texture('gaussian', 512, 0, 100, 2, 40, 4, 'SOFT_LIGHT', 60, { stretch: 24, direction: 'both' }), ground: '#CDBFA3' },
  { id: 'brushed', label: 'Brushed', group: 'Surfaces', note: 'Brushed metal', settings: texture('gaussian', 512, 0, 100, 1, 20, 4, 'OVERLAY', 40, { stretch: 64 }), ground: '#A9AEB3' },
  { id: 'wood', label: 'Wood', group: 'Surfaces', note: 'Long, soft bands of timber', settings: texture('clouds', 512, 0, 100, 1, 50, 5, 'MULTIPLY', 45, { stretch: 16, tint: '#6E3E19' }), ground: '#B98A56' },
  { id: 'marble', label: 'Marble', group: 'Surfaces', note: 'Dark veins on pale stone', settings: texture('ridges', 512, 0, 100, 4, 75, 1, 'MULTIPLY', 40, { coverage: 8, warp: 100 }), ground: '#F4F2EE' },
  { id: 'clouds', label: 'Clouds', group: 'Sky and smoke', note: 'Broken cloud over a dark or blue layer', settings: texture('clouds', 512, 0, 100, 12, 35, 5, 'SCREEN', 60), ground: '#3F6E9E' },
  { id: 'fog', label: 'Fog', group: 'Sky and smoke', note: 'Flat haze that lifts the blacks', settings: texture('clouds', 512, 0, 70, 16, -30, 2, 'SCREEN', 45) },
  { id: 'smoke', label: 'Smoke', group: 'Sky and smoke', note: 'Fine, soft wisps', settings: texture('clouds', 512, 0, 90, 8, 20, 6, 'SCREEN', 40), ground: '#1D2126' },
  { id: 'storm', label: 'Storm', group: 'Sky and smoke', note: 'Heavy dark cloud', settings: texture('clouds', 512, 0, 100, 10, 35, 6, 'MULTIPLY', 60) },
  { id: 'stains', label: 'Stains', group: 'Sky and smoke', note: 'Faint water marks on light layers', settings: texture('clouds', 512, 0, 50, 6, 40, 3, 'MULTIPLY', 25), ground: '#F2EBDC' },
  { id: 'nebula', label: 'Nebula', group: 'Sky and smoke', note: 'Coloured cloud over dark layers', settings: texture('clouds', 512, 100, 100, 10, 45, 6, 'SCREEN', 50), ground: '#141C2B' },
  { id: 'water', label: 'Water', group: 'Sky and smoke', note: 'Light on the floor of a pool', settings: texture('ridges', 512, 0, 100, 3, 55, 1, 'SCREEN', 50, { coverage: 12 }), ground: '#2C7F93' },
  { id: 'tv-static', label: 'TV static', group: 'Digital', note: 'An untuned television', settings: texture('uniform', 256, 0, 100, 2, 60, 4, 'OVERLAY', 90) },
  { id: 'rgb-static', label: 'RGB static', group: 'Digital', note: 'The same in colour', settings: texture('uniform', 256, 100, 100, 2, 60, 4, 'OVERLAY', 80) },
  { id: 'high-iso', label: 'High ISO', group: 'Digital', note: 'A small sensor in the dark', settings: texture('gaussian', 256, 50, 80, 1, 0, 4, 'OVERLAY', 45) },
  { id: 'chroma', label: 'Chroma', group: 'Digital', note: 'Soft colour blotches', settings: texture('gaussian', 256, 100, 100, 6, 0, 4, 'SOFT_LIGHT', 60) },
  { id: 'stars', label: 'Stars', group: 'Digital', note: 'Stars, snow or glitter on dark layers', settings: texture('uniform', 512, 0, 100, 1, 90, 4, 'SCREEN', 90, { coverage: 1 }), ground: '#141C2B' },
  { id: 'scan-lines', label: 'Scan lines', group: 'Digital', note: 'Rows of an old screen', settings: texture('lines', 256, 0, 100, 4, 0, 4, 'MULTIPLY', 25) },
  { id: 'tape', label: 'Tape', group: 'Digital', note: 'Smeared home video', settings: texture('gaussian', 512, 100, 100, 2, 40, 4, 'OVERLAY', 40, { stretch: 16 }) },
];

/** The id of the texture these settings are, or '' once one was changed by hand. */
export function noisePresetOf(settings: NoiseSettings): string {
  for (const { id, settings: s } of NOISE_PRESETS) if ((Object.keys(s) as Array<keyof Texture>).every((key) => s[key] === settings[key])) return id;
  return '';
}
