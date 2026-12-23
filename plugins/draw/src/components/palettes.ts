// The palettes the chart panel offers: Figma's chart colours first, then the sets that ship with the chart model.
import { PALETTES, type Palette } from '../lib/chartLayout';

// These are colours of chart marks on the canvas, the person's own content, so they are written as values.
// They match the kit's --data-1 to --data-6 in the light theme, and stay the same whatever theme the panel is in.
export const FIGMA_PALETTE: Palette = { id: 'figma', label: 'Figma', colors: ['#0D99FF', '#9747FF', '#14AE5C', '#FFCD29', '#FF24BD', '#F24822'] };

export const CHART_PALETTES: Palette[] = [FIGMA_PALETTE].concat(PALETTES);
