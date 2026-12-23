// Every look the Filters tool ships. A look is only a stack of filters, so any of them can be opened up and changed.
// Sizes in pixels are set for an image 1200 px on its long side, and grow or shrink with the image.
import { createFilter, mixOf, numberOf, REFERENCE_SIDE, refit, specOf, textOf, withMix, type BlendMode, type Filter, type FilterKind, type ParamValue } from '../lib/filters';
import type { Preset } from './preset';

export { REFERENCE_SIDE };

/** A look is a ready-made stack. Settings a step leaves out keep the filter's own starting value. */
export interface Look extends Preset {
  stack: Array<[FilterKind, Record<string, ParamValue>?, { blend?: BlendMode; opacity?: number }?]>;
}

export const LOOKS: Look[] = [
  { id: 'none', label: 'None', group: 'Everyday', note: 'Reset; the three everyday sliders at rest', stack: [['brightness', { amount: 0 }], ['contrast', { amount: 0 }], ['saturation', { amount: 0 }]] },
  { id: 'warm', label: 'Warm', group: 'Everyday', note: 'Friendlier lifestyle shots', stack: [['temperature', { amount: 35 }], ['saturation', { amount: 12 }], ['contrast', { amount: 8 }]] },
  { id: 'cool', label: 'Cool', group: 'Everyday', note: 'Tech, clinical, calm', stack: [['temperature', { amount: -35 }], ['contrast', { amount: 8 }]] },
  { id: 'vivid', label: 'Vivid', group: 'Everyday', note: 'Product, food, travel punch', stack: [['saturation', { amount: 40 }], ['contrast', { amount: 15 }]] },
  { id: 'vivid-warm', label: 'Vivid warm', group: 'Everyday', note: 'Food, summer campaigns', stack: [['temperature', { amount: 30 }], ['saturation', { amount: 40 }], ['contrast', { amount: 15 }]] },
  { id: 'vivid-cool', label: 'Vivid cool', group: 'Everyday', note: 'Sea, sky, sport', stack: [['temperature', { amount: -30 }], ['saturation', { amount: 40 }], ['contrast', { amount: 15 }]] },
  { id: 'dramatic', label: 'Dramatic', group: 'Everyday', note: 'Hero shots, architecture', stack: [['exposure', { stops: -0.4 }], ['contrast', { amount: 26 }], ['saturation', { amount: -20 }]] },
  { id: 'bright', label: 'Bright', group: 'Everyday', note: 'Airy interiors, light layouts', stack: [['exposure', { stops: 0.6 }], ['contrast', { amount: -5 }], ['saturation', { amount: 10 }]] },
  { id: 'muted', label: 'Muted', group: 'Everyday', note: 'Photos that sit behind interface elements', stack: [['saturation', { amount: -45 }], ['contrast', { amount: -6 }]] },
  { id: 'moody', label: 'Moody', group: 'Everyday', note: 'Dark editorial, night menus', stack: [['exposure', { stops: -0.8 }], ['temperature', { amount: -12 }], ['saturation', { amount: -25 }], ['contrast', { amount: 8 }]] },
  { id: 'crisp', label: 'Crisp', group: 'Everyday', note: 'Soft or resized screenshots and photos', stack: [['sharpen', { amount: 90 }], ['contrast', { amount: 10 }], ['saturation', { amount: 8 }]] },
  { id: 'moonlight', label: 'Moonlight', group: 'Everyday', note: 'Turning a day shot to night', stack: [['exposure', { stops: -1.4 }], ['saturation', { amount: -40 }], ['temperature', { amount: -70 }], ['contrast', { amount: 6 }]] },
  { id: 'open-shadows', label: 'Open shadows', group: 'Everyday', note: 'Backlit photos and dark faces', stack: [['tone', { shadows: 55, highlights: -25 }], ['vibrance', { amount: 25 }]] },
  { id: 'clear-air', label: 'Clear air', group: 'Everyday', note: 'Hazy views, city and mountains', stack: [['dehaze', { amount: 65 }], ['vibrance', { amount: 15 }]] },
  { id: 'punchy-detail', label: 'Punchy detail', group: 'Everyday', note: 'Texture, food, architecture', stack: [['clarity', { amount: 70, radius: 14 }], ['curves', { all: '0,0;60,44;190,212;255,255' }]] },
  { id: 'soft-focus', label: 'Soft focus', group: 'Everyday', note: 'Weddings, beauty, dreamy covers', stack: [['bloom', { amount: 70, radius: 30, level: 40 }], ['fade', { amount: 20, ink: '#4A3D4A', mute: 10 }]] },
  { id: 'auto-fix', label: 'Auto fix', group: 'Everyday', note: 'Dull or tinted phone photos', stack: [['whitebalance', { amount: 70 }], ['autolevels', { amount: 80 }]] },
  { id: 'deep-sky', label: 'Deep sky', group: 'Everyday', note: 'Travel shots with a pale sky', stack: [['selective', { range: 'blue', saturation: 80, light: -45, width: 70 }], ['clarity', { amount: 25 }]] },
  { id: 'fade', label: 'Fade', group: 'Film', note: 'Quiet, low-contrast backgrounds', stack: [['contrast', { amount: -22 }], ['brightness', { amount: 8 }], ['saturation', { amount: -25 }]] },
  { id: 'matte', label: 'Matte', group: 'Film', note: 'Editorial portraits with lifted blacks and clean whites', stack: [['contrast', { amount: -18 }], ['exposure', { stops: 0.4 }], ['saturation', { amount: -8 }]] },
  { id: 'portrait', label: 'Portrait', group: 'Film', note: 'People; gentle and slightly warm', stack: [['exposure', { stops: 0.3 }], ['contrast', { amount: -5 }], ['temperature', { amount: 12 }], ['saturation', { amount: -10 }]] },
  { id: 'sun-faded', label: 'Sun-faded', group: 'Film', note: 'Nostalgic lifestyle', stack: [['sepia', { amount: 22 }], ['exposure', { stops: 0.3 }], ['contrast', { amount: -10 }], ['saturation', { amount: -25 }], ['temperature', { amount: 12 }]] },
  { id: 'pastel', label: 'Pastel', group: 'Film', note: 'Beauty, spring, soft branding', stack: [['hue', { degrees: -20 }], ['contrast', { amount: -7 }], ['saturation', { amount: -15 }], ['exposure', { stops: 0.6 }]] },
  { id: 'sunlit', label: 'Sunlit', group: 'Film', note: 'Bright vintage colour', stack: [['exposure', { stops: 0.3 }], ['hue', { degrees: -10 }], ['sepia', { amount: 30 }], ['saturation', { amount: 60 }]] },
  { id: 'earthy', label: 'Earthy', group: 'Film', note: 'Outdoor, craft, coffee', stack: [['sepia', { amount: 25 }], ['exposure', { stops: -0.2 }], ['contrast', { amount: -3 }], ['saturation', { amount: 50 }]] },
  { id: 'golden', label: 'Golden hour', group: 'Film', note: 'Late-sun warmth', stack: [['exposure', { stops: 0.2 }], ['temperature', { amount: 65 }], ['saturation', { amount: 10 }], ['contrast', { amount: -4 }]] },
  { id: 'aged', label: 'Aged', group: 'Film', note: 'Strong 1960s print', stack: [['sepia', { amount: 50 }], ['contrast', { amount: 21 }]] },
  { id: 'bleach', label: 'Bleach bypass', group: 'Film', note: 'Gritty film-poster look', stack: [['saturation', { amount: -60 }], ['contrast', { amount: 30 }], ['exposure', { stops: 0.2 }]] },
  { id: 'old-print', label: 'Old print', group: 'Film', note: 'Album photo, yellowed paper', stack: [['sepia', { amount: 45 }], ['temperature', { amount: 20 }], ['contrast', { amount: -20 }], ['exposure', { stops: 0.3 }]] },
  { id: 'teal-orange', label: 'Teal orange', group: 'Film', note: 'Cinematic grade', stack: [['contrast', { amount: 10 }], ['saturation', { amount: 10 }], ['duotone', { amount: 30, dark: '#003B4A', light: '#FFC38A' }]] },
  { id: 'cross-process', label: 'Cross-process', group: 'Film', note: 'Blue shadows, yellow lights', stack: [['contrast', { amount: 20 }], ['saturation', { amount: 25 }], ['duotone', { amount: 30, dark: '#12206B', light: '#F3F08A' }]] },
  { id: 'rose-wash', label: 'Rose wash', group: 'Film', note: '1970s pink cast', stack: [['contrast', { amount: 6 }], ['exposure', { stops: 0.3 }], ['saturation', { amount: 30 }], ['duotone', { amount: 30, dark: '#F36ABC', light: '#FFFFFF' }]] },
  { id: 'blue-wash', label: 'Blue wash', group: 'Film', note: 'Blue shadows on bright colour', stack: [['exposure', { stops: 0.3 }], ['saturation', { amount: 60 }], ['duotone', { amount: 30, dark: '#0044CC', light: '#FFFFFF' }]] },
  { id: 'tinted-fade', label: 'Tinted fade', group: 'Film', note: 'Faded blacks with a teal cast', stack: [['contrast', { amount: -12 }], ['exposure', { stops: 0.4 }], ['saturation', { amount: -15 }], ['duotone', { amount: 35, dark: '#1F4E5A', light: '#FFF1D6' }]] },
  { id: 'snapshot', label: 'Snapshot', group: 'Film', note: 'Instant-camera mood', stack: [['contrast', { amount: -8 }], ['exposure', { stops: 0.3 }], ['temperature', { amount: 18 }], ['saturation', { amount: -10 }], ['grain', { amount: 16, size: 1 }], ['vignette', { amount: 30, start: 55 }]] },
  { id: 'toy-camera', label: 'Toy camera', group: 'Film', note: 'Plastic-lens colour', stack: [['contrast', { amount: 22 }], ['saturation', { amount: 30 }], ['duotone', { amount: 20, dark: '#0E2A3A', light: '#FFF0A8' }], ['vignette', { amount: 70, start: 55 }]] },
  { id: 'light-leak', label: 'Light leak', group: 'Film', note: 'Analogue covers and playlists', stack: [['fade', { amount: 30, ink: '#3A2A3E', mute: 10 }], ['leak', { amount: 90, size: 70 }], ['grain', { amount: 16 }]] },
  { id: 'red-halo', label: 'Red halo', group: 'Film', note: 'Street and night scenes', stack: [['curves', { all: '0,8;60,48;190,214;255,250' }], ['halation', { amount: 100, radius: 24, level: 60 }], ['grain', { amount: 18 }]] },
  { id: 'scuffed', label: 'Scuffed film', group: 'Film', note: 'Found footage, history', stack: [['fade', { amount: 45, ink: '#30302A', mute: 45 }], ['dust', { dust: 90, scratches: 90, hairs: 80 }], ['grain', { amount: 26 }]] },
  { id: 'red-leaves', label: 'Red leaves', group: 'Film', note: 'Gardens and landscapes turned unreal', stack: [['infrared', { film: 'pink', reach: 80 }], ['contrast', { amount: 8 }]] },
  { id: 'white-leaves', label: 'White leaves', group: 'Film', note: 'Dreamlike parks and forests', stack: [['infrared', { film: 'white', reach: 85 }], ['bloom', { amount: 30, level: 70 }]] },
  { id: 'violet-gold', label: 'Violet and gold', group: 'Film', note: 'Evening portraits, music', stack: [['splittone', { dark: '#4C1FA8', light: '#FFC46B', amount: 85 }]] },
  { id: 'sunbeams', label: 'Sunbeams', group: 'Film', note: 'Woods, windows, mornings', stack: [['temperature', { amount: 18 }], ['rays', { amount: 85, streaks: 75 }]] },
  { id: 'sea-mist', label: 'Sea mist', group: 'Film', note: 'Calm backgrounds with depth', stack: [['dehaze', { amount: -75 }], ['balance', { sr: -30, sg: 5, sb: 20, mr: -20, mg: 5, mb: 15, hr: -5, hg: 5, hb: 10 }]] },
  { id: 'mono', label: 'Mono', group: 'Black and white', note: 'Default black and white', stack: [['greyscale', { amount: 100 }], ['contrast', { amount: 18 }]] },
  { id: 'silver', label: 'Silver', group: 'Black and white', note: 'Soft, bright greys', stack: [['greyscale', { amount: 100 }], ['exposure', { stops: 0.4 }], ['contrast', { amount: -8 }]] },
  { id: 'noir', label: 'Noir', group: 'Black and white', note: 'High-contrast drama', stack: [['greyscale', { amount: 100 }], ['exposure', { stops: -0.4 }], ['contrast', { amount: 42 }]] },
  { id: 'faded-mono', label: 'Faded mono', group: 'Black and white', note: 'Black and white behind text', stack: [['greyscale', { amount: 100 }], ['contrast', { amount: -28 }], ['exposure', { stops: 0.3 }]] },
  { id: 'high-key', label: 'High key', group: 'Black and white', note: 'Near-white backgrounds, cut-outs', stack: [['greyscale', { amount: 100 }], ['exposure', { stops: 1.2 }], ['contrast', { amount: 6 }]] },
  { id: 'low-key', label: 'Low key', group: 'Black and white', note: 'Dark hero sections with light text', stack: [['greyscale', { amount: 100 }], ['exposure', { stops: -1.4 }], ['contrast', { amount: 12 }]] },
  { id: 'sepia', label: 'Sepia', group: 'Black and white', note: 'Heritage, archive', stack: [['sepia', { amount: 100 }], ['contrast', { amount: -4 }]] },
  { id: 'selenium', label: 'Selenium', group: 'Black and white', note: 'Fine-art print, purple-brown', stack: [['contrast', { amount: 12 }], ['duotone', { dark: '#1A1218', light: '#EFE9EC' }]] },
  { id: 'warm-tone', label: 'Warm tone', group: 'Black and white', note: 'Warm darkroom paper', stack: [['contrast', { amount: 8 }], ['duotone', { dark: '#1F170F', light: '#F8EDDA' }]] },
  { id: 'cool-tone', label: 'Cool tone', group: 'Black and white', note: 'Clean corporate black and white', stack: [['contrast', { amount: 10 }], ['duotone', { dark: '#0F1822', light: '#E9F0F5' }]] },
  { id: 'copper', label: 'Copper', group: 'Black and white', note: 'Subtle toned black and white', stack: [['greyscale'], ['contrast', { amount: 10 }], ['duotone', { amount: 50, dark: '#2A0F06', light: '#FFD9BE' }]] },
  { id: 'pushed-film', label: 'Pushed film', group: 'Black and white', note: 'Gritty reportage', stack: [['greyscale'], ['contrast', { amount: 30 }], ['grain', { amount: 35, size: 1 }]] },
  { id: 'dark-sky', label: 'Dark sky', group: 'Black and white', note: 'Landscapes with dramatic skies', stack: [['greyscale', { lens: 'red' }], ['contrast', { amount: 18 }]] },
  { id: 'infrared-mono', label: 'Infrared mono', group: 'Black and white', note: 'Trees and clouds with bite', stack: [['infrared', { film: 'mono', reach: 85 }], ['grain', { amount: 18 }]] },
  { id: 'silver-glow', label: 'Silver glow', group: 'Black and white', note: 'Romantic portraits', stack: [['greyscale', { amount: 100 }], ['bloom', { amount: 75, radius: 40, level: 45 }], ['levels', { black: 30, mid: 0.85, white: 250 }]] },
  { id: 'wet-plate', label: 'Wet plate', group: 'Black and white', note: 'Antique portraits', stack: [['greyscale', { amount: 100, lens: 'blue' }], ['tiltshift', { radius: 14, shape: 'round', cx: 50, cy: 50, size: 45, fade: 50 }], ['dust', { dust: 70, scratches: 30, hairs: 40, tone: 'both' }], ['splittone', { dark: '#3A2412', light: '#E8D2A8', amount: 45 }], ['vignette', { amount: 75, start: 35 }]] },
  { id: 'duotone', label: 'Plum gold', group: 'Duotone', note: 'Brand-neutral default pair', stack: [['duotone', { dark: '#2B1C27', light: '#EBCE87' }]] },
  { id: 'duo-neon', label: 'Neon', group: 'Duotone', note: 'Music, events', stack: [['contrast', { amount: 12 }], ['duotone', { dark: '#23278A', light: '#00FF36' }]] },
  { id: 'duo-sunset', label: 'Sunset', group: 'Duotone', note: 'Festival, summer', stack: [['contrast', { amount: 12 }], ['duotone', { dark: '#6A1B9A', light: '#FFD166' }]] },
  { id: 'duo-mint', label: 'Mint', group: 'Duotone', note: 'Wellness, fintech', stack: [['contrast', { amount: 12 }], ['duotone', { dark: '#0B3D91', light: '#B9FBC0' }]] },
  { id: 'duo-pink', label: 'Candy', group: 'Duotone', note: 'Social, youth', stack: [['contrast', { amount: 12 }], ['duotone', { dark: '#1A1A6E', light: '#FF9EC4' }]] },
  { id: 'duo-acid', label: 'Acid', group: 'Duotone', note: 'Streetwear, tech launch', stack: [['contrast', { amount: 15 }], ['duotone', { dark: '#111111', light: '#D4FF3A' }]] },
  { id: 'duo-red', label: 'Red cream', group: 'Duotone', note: 'Posters, campaigns', stack: [['contrast', { amount: 15 }], ['duotone', { dark: '#B3121D', light: '#FFF1E3' }]] },
  { id: 'duo-darkroom', label: 'Darkroom', group: 'Duotone', note: 'Safelight red on black', stack: [['contrast', { amount: 12 }], ['duotone', { dark: '#0A0000', light: '#FF3B2F' }]] },
  { id: 'duo-ember', label: 'Teal ember', group: 'Duotone', note: 'Film-poster teal and orange', stack: [['contrast', { amount: 12 }], ['duotone', { dark: '#00363F', light: '#FFB07C' }]] },
  { id: 'duo-ultraviolet', label: 'Ultraviolet', group: 'Duotone', note: 'Night life, gaming', stack: [['contrast', { amount: 12 }], ['duotone', { dark: '#1C0B4B', light: '#FF6AD5' }]] },
  { id: 'duo-forest', label: 'Forest', group: 'Duotone', note: 'Sustainability, outdoors', stack: [['contrast', { amount: 10 }], ['duotone', { dark: '#0E2F22', light: '#E8E3C4' }]] },
  { id: 'sunrise', label: 'Sunrise wash', group: 'Duotone', note: 'Covers with a gradient over the photo', stack: [['greyscale', { amount: 100 }], ['overlay', { fill: 'three', a: '#3B1C8C', b: '#F0476B', c: '#FFC857', angle: 90 }, { blend: 'HARD_LIGHT', opacity: 80 }]] },
  { id: 'aurora', label: 'Aurora wash', group: 'Duotone', note: 'Tech and event headers', stack: [['greyscale', { amount: 100 }], ['overlay', { fill: 'three', a: '#07C8A8', b: '#3A6BFF', c: '#A23BFF', angle: 20 }, { blend: 'OVERLAY', opacity: 90 }]] },
  { id: 'halftone', label: 'Halftone', group: 'Print', note: 'Default dot screen', stack: [['halftone', { size: 8, angle: 45, ink: '#12181F', paper: '#FFFFFF' }]] },
  { id: 'newsprint', label: 'Newsprint', group: 'Print', note: 'Editorial, zine', stack: [['contrast', { amount: 15 }], ['exposure', { stops: 0.2 }], ['halftone', { size: 5, angle: 45, ink: '#2B2A28', paper: '#E8E1D0' }]] },
  { id: 'billboard', label: 'Big dots', group: 'Print', note: 'Big graphic headers', stack: [['contrast', { amount: 12 }], ['halftone', { size: 24, angle: 45, ink: '#000000', paper: '#FFFFFF' }]] },
  { id: 'pop-dots', label: 'Pop dots', group: 'Print', note: 'Comic and pop posters', stack: [['contrast', { amount: 20 }], ['halftone', { size: 14, angle: 75, ink: '#E5007E', paper: '#FFE800' }]] },
  { id: 'ink-pink', label: 'Pink ink', group: 'Print', note: 'One-colour zine print with grain', stack: [['contrast', { amount: 15 }], ['dither', { method: 'floyd', tones: 'mono', levels: 2, size: 2 }], ['duotone', { dark: '#FF48B0', light: '#F8F4EA' }]] },
  { id: 'ink-blue', label: 'Blue ink', group: 'Print', note: 'One-colour zine print with dots', stack: [['contrast', { amount: 12 }], ['halftone', { size: 6, angle: 45, ink: '#0075BF', paper: '#F8F4EA' }]] },
  { id: 'ink-green', label: 'Green ink', group: 'Print', note: 'Second dotted ink at another angle', stack: [['contrast', { amount: 12 }], ['halftone', { size: 6, angle: 75, ink: '#00A75C', paper: '#F8F4EA' }]] },
  { id: 'ink-two', label: 'Two inks', group: 'Print', note: 'Two-colour print from one image', stack: [['contrast', { amount: 10 }], ['dither', { method: 'floyd', tones: 'mono', levels: 2, size: 2 }], ['duotone', { dark: '#002184', light: '#FF48B0' }]] },
  { id: 'photocopy', label: 'Photocopy', group: 'Print', note: 'Punk flyers, office-copier trend', stack: [['greyscale', { amount: 100 }], ['exposure', { stops: 0.5 }], ['contrast', { amount: 48 }], ['sharpen', { amount: 120 }], ['dither', { method: 'floyd', tones: 'mono', levels: 3, size: 1 }], ['duotone', { dark: '#1B1B1D', light: '#F4F3EF' }]] },
  { id: 'receipt', label: 'Receipt', group: 'Print', note: 'Thermal receipt graphics', stack: [['greyscale', { amount: 100 }], ['contrast', { amount: 14 }], ['sharpen', { amount: 80 }], ['dither', { method: 'floyd', tones: 'mono', levels: 2, size: 3 }], ['duotone', { dark: '#2C2933', light: '#F6F4EE' }]] },
  { id: 'cyanotype', label: 'Cyanotype', group: 'Print', note: 'Botanical, craft, art print', stack: [['contrast', { amount: 14 }], ['duotone', { dark: '#003153', light: '#F1F4EE' }]] },
  { id: 'blueprint', label: 'Blueprint', group: 'Print', note: 'Line drawings and plans on white', stack: [['greyscale', { amount: 100 }], ['sharpen', { amount: 100 }], ['invert'], ['contrast', { amount: 12 }], ['duotone', { dark: '#1B4B9B', light: '#F2F7FF' }]] },
  { id: 'linocut', label: 'Linocut', group: 'Print', note: 'Block print, badges', stack: [['blur', { radius: 3 }], ['threshold', { level: 48 }], ['duotone', { dark: '#1C1A19', light: '#F3EBDC' }]] },
  { id: 'three-tone', label: 'Three tone', group: 'Print', note: 'Flat three-colour poster', stack: [['blur', { radius: 2 }], ['greyscale', { amount: 100 }], ['contrast', { amount: 10 }], ['posterise', { levels: 3 }], ['duotone', { dark: '#1D2B53', light: '#F6E7C8' }]] },
  { id: 'colour-halftone', label: 'Colour dots', group: 'Print', note: 'Comic, magazine print', stack: [['saturation', { amount: 15 }], ['halftone', { size: 8, inks: 'cmyk' }]] },
  { id: 'engraving', label: 'Engraving', group: 'Print', note: 'Banknote, editorial portrait', stack: [['contrast', { amount: 8 }], ['halftone', { size: 7, shape: 'line', ink: '#1F1B16', paper: '#F3EBDC' }]] },
  { id: 'risograph', label: 'Risograph', group: 'Print', note: 'Zines and gig posters', stack: [['riso']] },
  { id: 'riso-three', label: 'Riso, 3 inks', group: 'Print', note: 'Brighter spot-colour prints', stack: [['riso', { inks: 'three', a: '#FF5C8A', b: '#0078BF', c: '#FFE000', grain: 45, offset: 6 }]] },
  { id: 'stipple', label: 'Stipple', group: 'Print', note: 'Editorial spot drawings', stack: [['stipple']] },
  { id: 'crosshatch', label: 'Crosshatch', group: 'Print', note: 'Pen drawings, book pages', stack: [['crosshatch']] },
  { id: 'banknote', label: 'Banknote', group: 'Print', note: 'Portraits, finance, certificates', stack: [['engraving']] },
  { id: 'woodcut', label: 'Woodcut', group: 'Print', note: 'Labels, craft, folk tales', stack: [['woodcut']] },
  { id: 'spiral-line', label: 'Spiral line', group: 'Print', note: 'Record sleeves, one-line portraits', stack: [['spiral']] },
  { id: 'morning-paper', label: 'Morning paper', group: 'Print', note: 'Headlines and old news', stack: [['newspaper', { age: 70 }]] },
  { id: 'copy-shop', label: 'Copy shop', group: 'Print', note: 'Punk flyers, collages', stack: [['photocopy']] },
  { id: 'off-register', label: 'Off register', group: 'Print', note: 'Cheap comics, loud posters', stack: [['misregister', { distance: 14 }], ['saturation', { amount: 25 }], ['paper', { amount: 35 }]] },
  { id: 'diamond-screen', label: 'Diamond screen', group: 'Print', note: 'Halftone with a sharper edge', stack: [['halftone', { size: 11, angle: 45, shape: 'diamond', ink: '#3B1B6E', paper: '#FFF6EC' }]] },
  { id: 'fold-out', label: 'Fold-out poster', group: 'Print', note: 'Street posters that have travelled', stack: [['misregister', { distance: 5 }], ['fade', { amount: 35, ink: '#3A3440', mute: 15 }], ['creases', { amount: 80, across: 3, down: 3 }]] },
  { id: 'dither', label: 'Dither', group: 'Screen and retro', note: 'Default 1-bit look', stack: [['dither']] },
  { id: 'one-bit', label: '1-bit grid', group: 'Screen and retro', note: 'Early desktop pattern look', stack: [['contrast', { amount: 10 }], ['dither', { method: 'bayer4', tones: 'mono', levels: 2, size: 3 }]] },
  { id: 'desktop', label: 'Classic desktop', group: 'Screen and retro', note: 'Early computer art, with clean blacks and whites', stack: [['dither', { method: 'atkinson', tones: 'mono', levels: 2, size: 3 }]] },
  { id: 'handheld', label: 'Handheld', group: 'Screen and retro', note: '8-bit game look', stack: [['contrast', { amount: 8 }], ['dither', { method: 'bayer4', tones: 'mono', levels: 4, size: 5 }], ['gradientmap', { count: 4, c1: '#0F380F', c2: '#306230', c3: '#8BAC0F', c4: '#9BBC0F' }]] },
  { id: 'green-screen', label: 'Green screen', group: 'Screen and retro', note: 'Terminal, hacker, dev tools', stack: [['exposure', { stops: -0.4 }], ['contrast', { amount: 15 }], ['dither', { method: 'bayer8', tones: 'mono', levels: 2, size: 2 }], ['duotone', { dark: '#041204', light: '#33FF33' }]] },
  { id: 'amber-screen', label: 'Amber screen', group: 'Screen and retro', note: 'Warm terminal', stack: [['exposure', { stops: -0.4 }], ['contrast', { amount: 15 }], ['dither', { method: 'bayer8', tones: 'mono', levels: 2, size: 2 }], ['duotone', { dark: '#140B00', light: '#FFB000' }]] },
  { id: 'four-colour', label: '4-colour PC', group: 'Screen and retro', note: 'Early PC games', stack: [['contrast', { amount: 10 }], ['dither', { method: 'bayer4', tones: 'mono', levels: 4, size: 4 }], ['gradientmap', { count: 4, c1: '#000000', c2: '#FF55FF', c3: '#55FFFF', c4: '#FFFFFF' }]] },
  { id: 'eight-colour', label: '8 colours', group: 'Screen and retro', note: 'Home-computer colour', stack: [['saturation', { amount: 30 }], ['dither', { method: 'bayer4', tones: 'colour', levels: 2, size: 4 }]] },
  { id: 'sixty-four', label: '64 colours', group: 'Screen and retro', note: 'Console-era colour', stack: [['saturation', { amount: 20 }], ['dither', { method: 'bayer4', tones: 'colour', levels: 4, size: 4 }]] },
  { id: 'colour-dither', label: 'Colour dither', group: 'Screen and retro', note: 'Speckled full-colour print', stack: [['saturation', { amount: 20 }], ['dither', { method: 'floyd', tones: 'colour', levels: 2, size: 2 }]] },
  { id: 'led-board', label: 'LED board', group: 'Screen and retro', note: 'Transit signs, scoreboards', stack: [['contrast', { amount: 12 }], ['invert'], ['halftone', { size: 12, angle: 0, ink: '#FF5A1F', paper: '#0B0B0C' }]] },
  { id: 'e-paper', label: 'E-paper', group: 'Screen and retro', note: 'Reader screens, calm tech', stack: [['dither', { method: 'floyd', tones: 'mono', levels: 4, size: 2 }], ['duotone', { dark: '#2E2E2C', light: '#D9D8D0' }]] },
  { id: 'pixel-art', label: 'Pixel art', group: 'Screen and retro', note: 'Game-style avatars and icons', stack: [['pixelate', { size: 10 }], ['saturation', { amount: 25 }], ['posterise', { levels: 6 }]] },
  { id: 'heat-map', label: 'Heat map', group: 'Screen and retro', note: 'Thermal-camera look', stack: [['contrast', { amount: 12 }], ['gradientmap', { count: 5, c1: '#05051E', c2: '#5A108F', c3: '#D9306B', c4: '#FF9A2E', c5: '#FFF7C2' }]] },
  { id: 'tape', label: 'Tape', group: 'Screen and retro', note: 'Home video, played once too often', stack: [['blur', { radius: 2 }], ['saturation', { amount: 25 }], ['contrast', { amount: -8 }], ['shift', { distance: 5 }], ['scanlines', { amount: 18, size: 4 }], ['grain', { amount: 14, size: 1 }]] },
  { id: 'tube-tv', label: 'Tube TV', group: 'Screen and retro', note: 'Glass screen with visible lines', stack: [['exposure', { stops: 0.5 }], ['saturation', { amount: 20 }], ['contrast', { amount: 8 }], ['scanlines', { amount: 45, size: 4 }], ['vignette', { amount: 45, start: 55 }]] },
  { id: 'soft-one-bit', label: 'Soft 1-bit', group: 'Screen and retro', note: 'Even dots with no pattern', stack: [['dither', { method: 'blue', levels: 2, size: 2 }]] },
  { id: 'press-dots', label: 'Press dots', group: 'Screen and retro', note: '1-bit pictures that print well', stack: [['dither', { method: 'cluster', levels: 2, size: 2 }]] },
  { id: 'pocket-console', label: 'Pocket console', group: 'Screen and retro', note: 'Four greens, chunky dots', stack: [['dither', { method: 'bayer4', tones: 'palette', palette: 'pocket', size: 5 }]] },
  { id: 'home-computer', label: 'Home computer', group: 'Screen and retro', note: 'Sixteen odd colours from a loading screen', stack: [['dither', { method: 'bayer8', tones: 'palette', palette: 'home', size: 4 }]] },
  { id: 'arcade', label: 'Arcade', group: 'Screen and retro', note: 'Game art in twelve colours', stack: [['dither', { method: 'sierra', tones: 'palette', palette: 'arcade', size: 5 }]] },
  { id: 'red-black', label: 'Red and black', group: 'Screen and retro', note: 'Two inks on cream', stack: [['dither', { method: 'stucki', tones: 'palette', palette: 'ink', size: 3 }]] },
  { id: 'terminal', label: 'Terminal', group: 'Screen and retro', note: 'Hacker scenes, code talks', stack: [['ascii', { size: 13, set: 'symbols', ink: '#4DFF88', paper: '#07120B', contrast: 140 }]] },
  { id: 'typewriter', label: 'Typewriter', group: 'Screen and retro', note: 'Pictures made of letters', stack: [['ascii', { size: 12, set: 'letters', ink: '#26221E', paper: '#F3ECDD' }]] },
  { id: 'ones-and-zeros', label: 'Ones and zeros', group: 'Screen and retro', note: 'Data, security, networks', stack: [['ascii', { size: 14, set: 'binary', from: 'picture', paper: '#0B0F1A', bold: 130 }]] },
  { id: 'arcade-monitor', label: 'Arcade monitor', group: 'Screen and retro', note: 'Curved glass and glowing lines', stack: [['pixelate', { size: 4 }], ['crt', { size: 8, lines: 70, mask: 55, curve: 55, glow: 70 }]] },
  { id: 'home-video', label: 'Home video', group: 'Screen and retro', note: 'Rented films, childhood tapes', stack: [['vhs', { amount: 80, bleed: 36, jitter: 7 }]] },
  { id: 'stadium', label: 'Stadium lights', group: 'Screen and retro', note: 'Sport, concerts, scoreboards', stack: [['leds', { size: 13 }]] },
  { id: 'thermal', label: 'Thermal', group: 'Screen and retro', note: 'Science, sport, night operations', stack: [['thermal']] },
  { id: 'night-vision', label: 'Night vision', group: 'Screen and retro', note: 'Surveillance and wildlife', stack: [['nightvision']] },
  { id: 'broken-signal', label: 'Broken signal', group: 'Screen and retro', note: 'Music, horror, tech launches', stack: [['glitch', { amount: 70, shift: 120, split: 18, blocks: 60 }]] },
  { id: 'pixel-melt', label: 'Pixel melt', group: 'Screen and retro', note: 'Album art, digital decay', stack: [['pixelsort', { low: 15, high: 88, length: 420 }]] },
  { id: 'posterise', label: 'Posterise', group: 'Stylise', note: 'Flat colour bands', stack: [['posterise', { levels: 4 }]] },
  { id: 'pop-art', label: 'Pop art', group: 'Stylise', note: 'Loud screen-print colour', stack: [['blur', { radius: 2 }], ['saturation', { amount: 100 }], ['contrast', { amount: 25 }], ['posterise', { levels: 2 }]] },
  { id: 'mosaic', label: 'Mosaic', group: 'Stylise', note: 'Hiding faces or details; abstract blocks. Not safe for passwords or text', stack: [['pixelate', { size: 32 }]] },
  { id: 'negative', label: 'Negative', group: 'Stylise', note: 'Inverted colour', stack: [['invert']] },
  { id: 'x-ray', label: 'X-ray', group: 'Stylise', note: 'Medical, science, inverted mood', stack: [['greyscale', { amount: 100 }], ['invert'], ['contrast', { amount: 18 }], ['duotone', { dark: '#050B14', light: '#DCEBF5' }]] },
  { id: 'threshold', label: 'Threshold', group: 'Stylise', note: 'Pure black and white shapes for tracing', stack: [['threshold', { level: 50 }]] },
  { id: 'gritty', label: 'Gritty', group: 'Stylise', note: 'Sport, rock, hard texture', stack: [['sharpen', { amount: 200 }], ['contrast', { amount: 28 }], ['saturation', { amount: -45 }]] },
  { id: 'backdrop', label: 'Backdrop', group: 'Stylise', note: 'Dark blur behind white text', stack: [['blur', { radius: 16 }], ['exposure', { stops: -1 }], ['saturation', { amount: 10 }]] },
  { id: 'frosted', label: 'Frosted', group: 'Stylise', note: 'Light blur behind dark text or glass panels', stack: [['blur', { radius: 28 }], ['exposure', { stops: 0.6 }], ['saturation', { amount: 25 }]] },
  { id: 'hue-flip', label: 'Hue flip', group: 'Stylise', note: 'Surreal opposite colours', stack: [['hue', { degrees: 180 }], ['saturation', { amount: 20 }]] },
  { id: 'glitch', label: 'Glitch', group: 'Stylise', note: 'Music, tech, gaming', stack: [['contrast', { amount: 12 }], ['shift', { distance: 16 }]] },
  { id: 'solar', label: 'Solarised', group: 'Stylise', note: 'Darkroom accident, surreal portraits', stack: [['solarise']] },
  { id: 'scan', label: 'Scan', group: 'Stylise', note: 'Medical, packaging, see-through products', stack: [['xray', { depth: 75 }]] },
  { id: 'relief', label: 'Relief', group: 'Stylise', note: 'Plaster, coins, embossed paper', stack: [['emboss']] },
  { id: 'oil', label: 'Oil paint', group: 'Paint and pen', note: 'Portraits and landscapes, painted', stack: [['oil']] },
  { id: 'thick-oil', label: 'Thick oil', group: 'Paint and pen', note: 'Bold strokes, seen from afar', stack: [['oil', { size: 20, relief: 90, vivid: 65 }]] },
  { id: 'watercolour', label: 'Watercolour', group: 'Paint and pen', note: 'Stationery, travel, children\'s books', stack: [['watercolour']] },
  { id: 'pale-wash', label: 'Pale wash', group: 'Paint and pen', note: 'Soft backgrounds with a painted edge', stack: [['watercolour', { size: 14, light: 85, edges: 80, paper: 80 }]] },
  { id: 'pencil', label: 'Pencil', group: 'Paint and pen', note: 'Sketchbooks, concepts', stack: [['pencil']] },
  { id: 'crayon', label: 'Coloured pencil', group: 'Paint and pen', note: 'School, picnic, handmade', stack: [['pencil', { from: 'colour', shade: 90, dark: 45 }]] },
  { id: 'cartoon', label: 'Cartoon', group: 'Paint and pen', note: 'Comics, avatars, stickers', stack: [['cartoon']] },
  { id: 'ink-outline', label: 'Ink outline', group: 'Paint and pen', note: 'Colouring pages and icons', stack: [['edges']] },
  { id: 'chalkboard', label: 'Chalkboard', group: 'Paint and pen', note: 'Menus and lessons', stack: [['edges', { ink: '#F2F0E6', paper: '#24332C', amount: 80, size: 3 }], ['paper', { amount: 45, soak: 0, tint: '#E9EFE6' }]] },
  { id: 'neon-lines', label: 'Neon lines', group: 'Paint and pen', note: 'Nightlife, games, synth music', stack: [['neon']] },
  { id: 'on-canvas', label: 'On canvas', group: 'Paint and pen', note: 'Gallery prints', stack: [['oil', { size: 5, relief: 30, vivid: 25 }], ['canvas']] },
  { id: 'fluted-glass', label: 'Fluted glass', group: 'Glass and lens', note: 'Headers with a hint of the photo', stack: [['fluted']] },
  { id: 'wide-ribs', label: 'Wide ribs', group: 'Glass and lens', note: 'Bold vertical bands', stack: [['fluted', { size: 96, amount: 75, shine: 50, shape: 'prism' }]] },
  { id: 'shower-door', label: 'Shower door', group: 'Glass and lens', note: 'Privacy, mystery, bathrooms', stack: [['frosted', { amount: 26, size: 3, soft: 60 }]] },
  { id: 'glass-blocks', label: 'Glass blocks', group: 'Glass and lens', note: 'Eighties walls, interiors', stack: [['glassblocks']] },
  { id: 'shattered', label: 'Shattered', group: 'Glass and lens', note: 'Crime, drama, sport', stack: [['shatter']] },
  { id: 'bokeh', label: 'Bokeh', group: 'Glass and lens', note: 'Backdrops with round lights', stack: [['lens', { radius: 26, boost: 85 }]] },
  { id: 'miniature', label: 'Miniature', group: 'Glass and lens', note: 'Streets and crowds as toys', stack: [['tiltshift', { radius: 34 }], ['saturation', { amount: 35 }], ['contrast', { amount: 8 }]] },
  { id: 'rush', label: 'Rush', group: 'Glass and lens', note: 'Speed, action, sales', stack: [['zoom', { amount: 40 }]] },
  { id: 'panning', label: 'Panning shot', group: 'Glass and lens', note: 'Cars, runners, cities', stack: [['motion', { distance: 90 }]] },
  { id: 'prism', label: 'Prism edges', group: 'Glass and lens', note: 'Fashion, music, dream scenes', stack: [['aberration', { amount: 42, clear: 0 }], ['bloom', { amount: 40 }]] },
  { id: 'wide-lens', label: 'Fisheye', group: 'Glass and lens', note: 'Skate, action, small rooms', stack: [['fisheye', { amount: 85 }]] },
  { id: 'fade-out', label: 'Blurred foot', group: 'Glass and lens', note: 'Room for a caption at the bottom', stack: [['progressive', { radius: 70, start: 40 }]] },
  { id: 'ceramic-tiles', label: 'Ceramic tiles', group: 'Pieces', note: 'Swimming pools, kitchens', stack: [['tiles']] },
  { id: 'honeycomb', label: 'Honeycomb', group: 'Pieces', note: 'Tech, science, honey', stack: [['hexagons']] },
  { id: 'low-poly', label: 'Low poly', group: 'Pieces', note: 'Game art, wallpapers', stack: [['triangles']] },
  { id: 'stained-glass', label: 'Stained glass', group: 'Pieces', note: 'Windows, tales, holidays', stack: [['stainedglass']] },
  { id: 'cross-stitch', label: 'Cross stitch', group: 'Pieces', note: 'Craft, folk, gifts', stack: [['crossstitch']] },
  { id: 'toy-bricks', label: 'Toy bricks', group: 'Pieces', note: 'Play, children, nostalgia', stack: [['bricks']] },
  { id: 'kaleidoscope', label: 'Kaleidoscope', group: 'Warped', note: 'Patterns from any picture', stack: [['kaleidoscope']] },
  { id: 'little-planet', label: 'Little planet', group: 'Warped', note: 'Skylines and wide views', stack: [['polar']] },
  { id: 'twins', label: 'Twins', group: 'Warped', note: 'Symmetry from one half', stack: [['mirror']] },
  { id: 'swirl', label: 'Swirl', group: 'Warped', note: 'Dizzy covers, ice cream', stack: [['twirl']] },
  { id: 'drop', label: 'Drop', group: 'Warped', note: 'Water, sound, calm', stack: [['ripple']] },
  { id: 'melted', label: 'Melted', group: 'Warped', note: 'Surreal, liquid portraits', stack: [['liquid', { amount: 170, size: 220, detail: 3 }]] },
  { id: 'sliced', label: 'Sliced', group: 'Warped', note: 'Collage, fashion, time passing', stack: [['slitscan']] },
  { id: 'stretched', label: 'Stretched', group: 'Warped', note: 'Posters with a clean side for text', stack: [['stretch']] },
];

/** The filters of a look, with pixel sizes fitted to an image whose long side is `side`. */
export function buildLook(look: Look, side = REFERENCE_SIDE): Filter[] {
  const stack = look.stack.map(([kind, values, mix], i) => {
    const filter = createFilter(kind, i + 1);
    return withMix({ ...filter, values: { ...filter.values, ...values } }, mix);
  });
  return refit(stack, REFERENCE_SIDE, side);
}

const same = (a: Filter, b: Filter) => {
  const [m, n] = [mixOf(a), mixOf(b)];
  return a.kind === b.kind && a.on === b.on && m.blend === n.blend && m.opacity === n.opacity && specOf(a.kind).params.every((p) => (p.type === 'range' ? numberOf(a, p.key) === numberOf(b, p.key) : textOf(a, p.key).toUpperCase() === textOf(b, p.key).toUpperCase()));
};

/** The id of the look this stack is, or '' once anything was changed by hand. */
export function lookOf(stack: Filter[], side = REFERENCE_SIDE): string {
  for (const look of LOOKS) {
    const built = buildLook(look, side);
    if (built.length === stack.length && built.every((f, i) => same(f, stack[i]))) return look.id;
  }
  return '';
}

/** A stack fitted to a picture of another size. A look stays that look, free of rounding on the way. */
export function fitStack(stack: Filter[], from: number, to: number): Filter[] {
  if (from === to) return stack;
  const id = lookOf(stack, from);
  const look = id ? LOOKS.filter((item) => item.id === id)[0] : undefined;
  return look ? buildLook(look, to) : refit(stack, from, to);
}
