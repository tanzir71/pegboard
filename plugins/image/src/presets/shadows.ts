// Every shadow the Shadows tool ships. Elevation and Material follow the published steps of open design systems.
import type { LongSettings } from '../lib/long-shadow';
import type { Easing, ShadowSettings } from '../lib/shadows';
import type { Preset } from './preset';

export interface ShadowPreset extends Preset {
  settings: ShadowSettings;
  /** What it stands on and the object itself in the preview, where white on light grey would hide the shadow. */
  ground?: string;
  card?: string;
}

const stack = (
  layers: number,
  distance: number,
  blur: number,
  spread: number,
  opacity: number,
  angle: number,
  color: string,
  easing: Easing,
  inner: boolean,
  extra: Partial<Pick<ShadowSettings, 'highlight' | 'edge' | 'clay'>> = {},
): ShadowSettings => ({ layers, distance, blur, spread, opacity, angle, color, easing, inner, highlight: 0, edge: 0, clay: 0, ...extra });

export const SHADOW_PRESETS: ShadowPreset[] = [
  { id: 'soft', label: 'Soft', group: 'Soft', note: 'Everyday cards', settings: stack(5, 24, 48, 0, 18, 0, '#12181F', 'in', false) },
  { id: 'smooth', label: 'Smooth', group: 'Soft', note: 'Rich, layered depth', settings: stack(5, 18, 17, 0, 48, 0, '#12181F', 'in', false) },
  { id: 'airy', label: 'Airy', group: 'Soft', note: 'Barely there, large cards', settings: stack(1, 10, 50, 0, 10, 0, '#12181F', 'linear', false) },
  { id: 'ambient', label: 'Ambient', group: 'Soft', note: 'Even halo, no direction', settings: stack(2, 0, 14, 0, 22, 0, '#12181F', 'in', false) },
  { id: 'xs', label: 'Extra small', group: 'Elevation', note: 'Inputs, small buttons', settings: stack(1, 1, 2, 0, 5, 0, '#12181F', 'linear', false) },
  { id: 'sm', label: 'Small', group: 'Elevation', note: 'Resting cards', settings: stack(2, 2, 5, -1, 17, 0, '#12181F', 'linear', false) },
  { id: 'md', label: 'Medium', group: 'Elevation', note: 'Popovers, hovered cards', settings: stack(2, 4, 7, -2, 17, 0, '#12181F', 'out', false) },
  { id: 'lg', label: 'Large', group: 'Elevation', note: 'Menus, dialogs', settings: stack(2, 11, 20, -7, 19, 0, '#12181F', 'linear', false) },
  { id: 'xl', label: 'Extra large', group: 'Elevation', note: 'Large overlays', settings: stack(2, 22, 31, -8, 17, 0, '#12181F', 'linear', false) },
  { id: '2xl', label: 'Huge', group: 'Elevation', note: 'Screens in a mockup', settings: stack(1, 25, 50, -12, 25, 0, '#12181F', 'linear', false) },
  { id: 'dark-ui', label: 'On dark', group: 'Elevation', note: 'Panels on dark backgrounds', settings: stack(3, 23, 59, -12, 50, 0, '#000000', 'inout', false), ground: '#4A5663', card: '#65727F' },
  { id: 'crisp', label: 'Crisp', group: 'Crisp', note: 'Small raised parts', settings: stack(3, 6, 8, 0, 28, 0, '#12181F', 'linear', false) },
  { id: 'hairline', label: 'Hairline', group: 'Crisp', note: 'One sharp line under a card', settings: stack(1, 1, 0, 0, 7, 0, '#12181F', 'linear', false) },
  { id: 'outline', label: 'Outline', group: 'Crisp', note: 'Border made of shadow', settings: stack(1, 0, 0, 1, 8, 0, '#12181F', 'linear', false) },
  { id: 'card', label: 'Card', group: 'Crisp', note: 'Cards on white', settings: stack(3, 4, 6, 0, 21, 0, '#12181F', 'inout', false) },
  { id: 'raised', label: 'Raised', group: 'Crisp', note: 'Cards that can be dragged', settings: stack(4, 1, 2, 0, 49, 0, '#12181F', 'linear', false) },
  { id: 'dense', label: 'Dense', group: 'Crisp', note: 'Menus in compact tools', settings: stack(1, 2, 6, 0, 30, 0, '#12181F', 'linear', false) },
  { id: 'contact', label: 'Contact', group: 'Crisp', note: 'Object resting on a surface', settings: stack(1, 5, 5, -4, 45, 0, '#12181F', 'linear', false) },
  { id: 'edged-md', label: 'Edged', group: 'Crisp', note: 'Cards with a defined outline', settings: stack(1, 4, 8, 0, 14, 0, '#000000', 'linear', false, { edge: 12 }) },
  { id: 'floating', label: 'Floating', group: 'Floating', note: 'Hero cards and devices', settings: stack(6, 64, 80, -8, 26, 0, '#12181F', 'in', false) },
  { id: 'shelf', label: 'Shelf', group: 'Floating', note: 'Bars and trays that float over content', settings: stack(1, 20, 20, -8, 28, 0, '#12181F', 'linear', false) },
  { id: 'modal', label: 'Modal', group: 'Floating', note: 'Dialogs over content', settings: stack(1, 40, 80, 0, 24, 0, '#12181F', 'linear', false) },
  { id: 'dialog', label: 'Dialog', group: 'Floating', note: 'Wide, layered lift for large dialogs', settings: stack(5, 19, 109, -3, 30, 0, '#12181F', 'in', false) },
  { id: 'sheet', label: 'Sheet', group: 'Floating', note: 'Full-height panels and sheets', settings: stack(1, 56, 112, 0, 32, 0, '#12181F', 'linear', false) },
  { id: 'hero', label: 'Hero', group: 'Floating', note: 'Product shots, landing pages', settings: stack(3, 56, 114, -38, 48, 0, '#32325D', 'out', false) },
  { id: 'deep', label: 'Deep', group: 'Floating', note: 'Very high lift, large artboards', settings: stack(5, 130, 133, -16, 32, 0, '#12181F', 'in', false) },
  { id: 'levitate', label: 'Levitate', group: 'Floating', note: 'Object hovering, gap below', settings: stack(1, 48, 24, -24, 30, 0, '#12181F', 'linear', false) },
  { id: 'bottom', label: 'Bottom only', group: 'Directional', note: 'No shadow on the sides', settings: stack(1, 25, 20, -20, 45, 0, '#12181F', 'linear', false) },
  { id: 'upward', label: 'Upward', group: 'Directional', note: 'Bottom sheets, tab bars', settings: stack(3, 12, 36, 1, 18, 180, '#12181F', 'inout', false) },
  { id: 'leftward', label: 'Leftward', group: 'Directional', note: 'Drawer on the right', settings: stack(3, 12, 36, 1, 18, 90, '#12181F', 'inout', false) },
  { id: 'rightward', label: 'Rightward', group: 'Directional', note: 'Drawer or sidebar on the left', settings: stack(3, 12, 36, 1, 18, 270, '#12181F', 'inout', false) },
  { id: 'key-light', label: 'Key light', group: 'Directional', note: 'Natural light from upper left', settings: stack(1, 9, 8, 0, 38, 333, '#12181F', 'linear', false) },
  { id: 'corner', label: 'Lower right', group: 'Directional', note: 'Classic lower-right drop', settings: stack(2, 17, 24, 0, 24, 315, '#12181F', 'linear', false) },
  { id: 'long', label: 'Long', group: 'Directional', note: 'Low sun, posters', settings: stack(8, 120, 60, 0, 24, 315, '#12181F', 'inout', false) },
  { id: 'tinted', label: 'Tinted blue', group: 'Coloured', note: 'Cards on blue backgrounds', settings: stack(4, 38, 37, 0, 69, 333, '#3366CC', 'in', false), ground: '#D9E4F7', card: '#FFFFFF' },
  { id: 'brand', label: 'Brand lift', group: 'Coloured', note: 'Primary button in brand colour', settings: stack(2, 14, 28, -6, 50, 0, '#3366CC', 'linear', false), ground: '#F5F5F5', card: '#3366CC' },
  { id: 'midnight', label: 'Midnight', group: 'Coloured', note: 'Cool, wide, premium', settings: stack(1, 48, 100, 0, 15, 0, '#110C2E', 'linear', false) },
  { id: 'warm', label: 'Warm', group: 'Coloured', note: 'Cream and paper backgrounds', settings: stack(4, 24, 36, -4, 32, 0, '#7A4A1E', 'in', false), ground: '#F3EADB', card: '#FFFDF8' },
  { id: 'glow', label: 'Glow', group: 'Coloured', note: 'A lit card or button', settings: stack(3, 0, 48, 0, 60, 0, '#FFB020', 'linear', false) },
  { id: 'neon', label: 'Neon', group: 'Coloured', note: 'Signs on dark backgrounds', settings: stack(5, 0, 80, 4, 95, 0, '#FF2D95', 'in', false), ground: '#4A5663', card: '#65727F' },
  { id: 'backlight', label: 'Backlight', group: 'Coloured', note: 'Separation on dark or photo', settings: stack(2, 0, 40, 0, 40, 0, '#FFFFFF', 'linear', false), ground: '#7D8A96', card: '#65727F' },
  { id: 'focus', label: 'Focus ring', group: 'Coloured', note: 'Focused fields and buttons', settings: stack(1, 0, 0, 3, 30, 0, '#0366D6', 'linear', false) },
  { id: 'inner', label: 'Inner', group: 'Inset', note: 'A recessed panel', settings: stack(3, 8, 16, 0, 22, 0, '#12181F', 'out', true) },
  { id: 'input', label: 'Input', group: 'Inset', note: 'Text fields', settings: stack(1, 2, 4, 0, 5, 0, '#12181F', 'linear', true) },
  { id: 'well', label: 'Well', group: 'Inset', note: 'Sharp recessed slot, tracks', settings: stack(2, 1, 2, 0, 29, 0, '#12181F', 'out', true) },
  { id: 'pressed', label: 'Pressed', group: 'Inset', note: 'Active button', settings: stack(1, 3, 5, 0, 13, 0, '#12181F', 'linear', true) },
  { id: 'inner-line', label: 'Inner line', group: 'Inset', note: 'Edge for images and avatars', settings: stack(1, 0, 0, 1, 10, 0, '#12181F', 'linear', true) },
  { id: 'vignette', label: 'Vignette', group: 'Inset', note: 'Darkened photo edges', settings: stack(2, 0, 80, 0, 45, 0, '#12181F', 'linear', true) },
  { id: 'dome', label: 'Dome', group: 'Inset', note: 'Rounded, pillowy buttons', settings: stack(3, 14, 28, 0, 26, 180, '#12181F', 'linear', true) },
  { id: 'shine', label: 'Top shine', group: 'Inset', note: 'A light edge on coloured buttons', settings: stack(1, 1, 0, 0, 15, 0, '#FFFFFF', 'linear', true), ground: '#F5F5F5', card: '#3366CC' },
  { id: 'lip', label: 'Bottom lip', group: 'Inset', note: 'Button with a thin base edge', settings: stack(1, 1, 0, 0, 29, 180, '#12181F', 'linear', true) },
  { id: 'inner-glow', label: 'Inner glow', group: 'Inset', note: 'Lit from inside', settings: stack(2, 0, 32, 0, 60, 0, '#FFB020', 'linear', true) },
  { id: 'neu-pressed', label: 'Moulded in', group: 'Inset', note: 'The same, pressed in', settings: stack(1, 28.28, 60, 0, 15, 315, '#000000', 'linear', true, { highlight: 100 }), ground: '#E0E0E0', card: '#E0E0E0' },
  { id: 'letterpress', label: 'Letterpress', group: 'Inset', note: 'Stamped labels and icons', settings: stack(1, 1, 1, 0, 35, 0, '#12181F', 'linear', true, { highlight: 70 }), ground: '#F5F5F5', card: '#D5DADF' },
  { id: 'hard', label: 'Hard', group: 'Stylised', note: 'Flat offset, 4 px', settings: stack(1, 5.66, 0, 0, 100, 315, '#000000', 'linear', false) },
  { id: 'hard-xl', label: 'Hard XL', group: 'Stylised', note: 'Flat offset, 10 px', settings: stack(1, 14.14, 0, 0, 100, 315, '#000000', 'linear', false) },
  { id: 'keycap', label: 'Keycap', group: 'Stylised', note: 'Chunky 3D button base', settings: stack(1, 4, 0, 0, 100, 0, '#000000', 'linear', false) },
  { id: 'steps', label: 'Steps', group: 'Stylised', note: 'Three stepped bands, retro', settings: stack(3, 17, 0, 0, 60, 315, '#000000', 'linear', false) },
  { id: 'extrude', label: 'Extrude', group: 'Stylised', note: 'A block edge that fades out', settings: stack(8, 11.31, 0, 0, 100, 315, '#000000', 'linear', false) },
  { id: 'rings', label: 'Rings', group: 'Stylised', note: 'Three concentric rings', settings: stack(3, 0, 0, 12, 45, 0, '#12181F', 'linear', false) },
  { id: 'sticker', label: 'Sticker', group: 'Stylised', note: 'White die-cut border', settings: stack(1, 0, 0, 4, 100, 0, '#FFFFFF', 'linear', false), ground: '#AFBAC4', card: '#0B4F4A' },
  { id: 'neu-raised', label: 'Moulded', group: 'Stylised', note: 'Soft raised shapes on light grey', settings: stack(1, 28.28, 60, 0, 15, 315, '#000000', 'linear', false, { highlight: 100 }), ground: '#E0E0E0', card: '#E0E0E0' },
  { id: 'block', label: 'Block', group: 'Stylised', note: 'A solid block, 8 px deep', settings: stack(8, 11.31, 0, 0, 100, 315, '#000000', 'even', false) },
  { id: 'm3-1', label: 'Level 1', group: 'Material', note: 'Material: resting card', settings: stack(2, 1, 3, 0, 50, 0, '#12181F', 'out', false) },
  { id: 'm3-2', label: 'Level 2', group: 'Material', note: 'Material: menu', settings: stack(2, 3, 8, 1, 42, 0, '#12181F', 'in', false) },
  { id: 'm3-3', label: 'Level 3', group: 'Material', note: 'Material: dialog', settings: stack(3, 4, 10, 2, 36, 0, '#12181F', 'inout', false) },
  { id: 'm3-4', label: 'Level 4', group: 'Material', note: 'Material: hover', settings: stack(3, 6, 12, 2, 40, 0, '#12181F', 'inout', false) },
  { id: 'm3-5', label: 'Level 5', group: 'Material', note: 'Material: dragging', settings: stack(2, 12, 20, 2, 46, 0, '#12181F', 'in', false) },
  { id: 'm2-8', label: '8 dp', group: 'Material', note: 'Classic Material menu', settings: stack(2, 8, 16, 0, 37, 0, '#12181F', 'linear', false) },
  { id: 'm2-24', label: '24 dp', group: 'Material', note: 'Classic Material dialog', settings: stack(3, 26, 68, -1, 39, 0, '#12181F', 'linear', false) },
  { id: 'mould-small', label: 'Shallow', group: 'Moulded', note: 'A small raised control on light grey', settings: stack(1, 8, 16, 0, 16, 315, '#000000', 'linear', false, { highlight: 100 }), ground: '#E4E6E8', card: '#E4E6E8' },
  { id: 'mould-crisp', label: 'Crisp mould', group: 'Moulded', note: 'Raised, with a tighter edge', settings: stack(2, 14, 18, 0, 24, 315, '#3B4754', 'in', false, { highlight: 100 }), ground: '#DFE4E9', card: '#DFE4E9' },
  { id: 'mould-ivory', label: 'Ivory', group: 'Moulded', note: 'Warm raised shapes on cream', settings: stack(2, 20, 36, 0, 24, 315, '#8A6A3C', 'linear', false, { highlight: 90 }), ground: '#EFE7D8', card: '#EFE7D8' },
  { id: 'mould-sage', label: 'Sage', group: 'Moulded', note: 'Raised shapes on soft green', settings: stack(2, 20, 36, 0, 30, 315, '#3E5B45', 'linear', false, { highlight: 70 }), ground: '#D3DECF', card: '#D3DECF' },
  { id: 'mould-sky', label: 'Pale blue', group: 'Moulded', note: 'Raised shapes on pale blue', settings: stack(2, 20, 36, 0, 30, 315, '#34567D', 'linear', false, { highlight: 80 }), ground: '#D5E0EB', card: '#D5E0EB' },
  { id: 'mould-well', label: 'Hollow', group: 'Moulded', note: 'A small control pressed in', settings: stack(1, 7, 14, 0, 20, 315, '#000000', 'linear', true, { highlight: 100 }), ground: '#E4E6E8', card: '#E4E6E8' },
  { id: 'mould-well-ivory', label: 'Ivory hollow', group: 'Moulded', note: 'Pressed into cream', settings: stack(1, 10, 20, 0, 30, 315, '#8A6A3C', 'linear', true, { highlight: 90 }), ground: '#EFE7D8', card: '#EFE7D8' },
  { id: 'clay-apricot', label: 'Apricot', group: 'Clay', note: 'A puffy shape in warm orange', settings: stack(2, 26, 40, 0, 34, 330, '#9A4312', 'in', false, { clay: 70 }), ground: '#FBEFE3', card: '#F6A66B' },
  { id: 'clay-butter', label: 'Butter', group: 'Clay', note: 'A puffy shape in yellow', settings: stack(2, 26, 40, 0, 30, 330, '#8A6100', 'in', false, { clay: 70 }), ground: '#FBF5E1', card: '#F4CF62' },
  { id: 'clay-mint', label: 'Mint', group: 'Clay', note: 'A puffy shape in green', settings: stack(2, 26, 40, 0, 32, 330, '#14573F', 'in', false, { clay: 70 }), ground: '#E9F4EE', card: '#7CCBA4' },
  { id: 'clay-sky', label: 'Sky', group: 'Clay', note: 'A puffy shape in blue', settings: stack(2, 26, 40, 0, 34, 330, '#184B80', 'in', false, { clay: 70 }), ground: '#E8F1F9', card: '#7DB6E8' },
  { id: 'clay-tomato', label: 'Tomato', group: 'Clay', note: 'A strong, glossy red', settings: stack(2, 22, 34, 0, 40, 330, '#7A1710', 'in', false, { clay: 90 }), ground: '#FAEBE7', card: '#E4614C' },
  { id: 'clay-stone', label: 'Stone', group: 'Clay', note: 'Barely puffed, for white cards', settings: stack(3, 30, 48, 0, 20, 330, '#4C4A44', 'in', false, { clay: 35 }), ground: '#E9E7E2', card: '#F8F7F4' },
];

export interface LongPreset extends Preset {
  settings: LongSettings;
}

const long = (length: number, angle: number, color: string, opacity: number, fade: boolean): LongSettings => ({ length, angle, color, opacity, fade });

/** Shadows drawn as a shape of their own. */
export const LONG_PRESETS: LongPreset[] = [
  { id: 'long-fade', label: 'Fading', group: 'Cast', note: 'Lower right, thinning out', settings: long(320, 315, '#12181F', 28, true) },
  { id: 'long-icon', label: 'Flat icon', group: 'Cast', note: 'Runs past the edge of an icon tile', settings: long(800, 315, '#12181F', 18, false) },
  { id: 'long-short', label: 'Short', group: 'Cast', note: 'A flat shadow for buttons and marks', settings: long(64, 315, '#12181F', 22, false) },
  { id: 'long-evening', label: 'Evening', group: 'Cast', note: 'Low light from the left', settings: long(900, 285, '#4A2C17', 30, true) },
  { id: 'long-noon', label: 'Straight down', group: 'Cast', note: 'Light from right above', settings: long(240, 0, '#12181F', 26, true) },
  { id: 'long-rising', label: 'Rising', group: 'Cast', note: 'Lit from below', settings: long(360, 180, '#12181F', 24, true) },
  { id: 'long-slab', label: 'Slab', group: 'Solid', note: 'A solid block behind lettering', settings: long(28, 315, '#12181F', 100, false) },
  { id: 'long-poster', label: 'Poster red', group: 'Solid', note: 'Sign-painted depth in one colour', settings: long(72, 315, '#C8452E', 100, false) },
  { id: 'long-blue', label: 'Print blue', group: 'Solid', note: 'The same to the lower left', settings: long(56, 45, '#1F5FA8', 100, false) },
];

/** The id of the long shadow these settings are, or '' once one was changed by hand. */
export function longPresetOf(settings: LongSettings): string {
  const same = LONG_PRESETS.filter((p) => (Object.keys(p.settings) as Array<keyof LongSettings>).every((key) => p.settings[key] === settings[key]))[0];
  return same ? same.id : '';
}

/** Presets that are about shape, not colour. */
const isNeutral = (color: string) => color === '#12181F' || color === '#000000';

/** The id of the preset these settings are, or '' once one was changed by hand. A neutral preset keeps its name in another colour. */
export function shadowPresetOf(settings: ShadowSettings): string {
  const fits = (s: ShadowSettings, skip = '') => (Object.keys(s) as Array<keyof ShadowSettings>).every((key) => key === skip || String(s[key]).toUpperCase() === String(settings[key]).toUpperCase());
  const same = SHADOW_PRESETS.filter((p) => fits(p.settings))[0] || SHADOW_PRESETS.filter((p) => isNeutral(p.settings.color) && fits(p.settings, 'color'))[0];
  return same ? same.id : '';
}

/** What to stand the sample card on, so that light shadows and light edges can be seen. Empty for the plain stage. */
export function groundFor(settings: ShadowSettings): { ground?: string; card?: string } {
  const id = shadowPresetOf(settings);
  const preset = SHADOW_PRESETS.filter((p) => p.id === id)[0];
  if (preset) return { ground: preset.ground, card: preset.card };
  // Changed by hand: keep the ground of the preset it started from, which its colour gives away.
  const near = SHADOW_PRESETS.filter((p) => (settings.clay > 0 ? p.settings.clay > 0 : settings.highlight > 0 && p.settings.highlight > 0) && p.settings.color === settings.color && p.settings.inner === settings.inner)[0];
  if (near && settings.color !== '#000000') return { ground: near.ground, card: near.card };
  if (settings.clay > 0) return { ground: '#EDEBE6', card: '#E9B48A' };
  if (settings.highlight > 0) return { ground: '#E0E0E0', card: '#E0E0E0' };
  return {};
}
