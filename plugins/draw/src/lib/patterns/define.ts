// What a pattern is: its name and group, the measures it listens to, its own colours, and a function that draws one cell.
import type { Cell } from './marks';

/** Start value, smallest, largest, and step (1 when left out). */
export type Range = readonly [number, number, number, number?];

export interface Measures {
  /** Distance between repeats, in px. */
  tile: number;
  /** Size of each mark, in px. */
  mark: number;
  /** Line thickness, in px. */
  stroke: number;
  /** Room between shapes that would otherwise touch, in px. */
  gap: number;
  /** Seeded random numbers from 0 up to 1. */
  rand: () => number;
}

export type MeasureKey = 'tile' | 'mark' | 'stroke' | 'gap';

export interface PatternDef {
  id: string;
  label: string;
  group: string;
  /** Other words people may search for. */
  tags?: string;
  /** The background, then one to three inks. */
  colors: readonly string[];
  uses: Partial<Record<MeasureKey, Range>>;
  /** Drawn from a seed, so there is another one to shuffle to. */
  seeded?: boolean;
  /** The angle it starts at. */
  turn?: number;
  /** No colour lies on top of another, so all shapes of one colour can be a single layer. */
  loose?: boolean;
  cell: (m: Measures) => Cell;
}

// Colours the patterns start in. They are content on the canvas, not plugin UI.
export const C = {
  white: '#FFFFFF',
  paper: '#FAF6EE',
  cream: '#F6EBD9',
  sand: '#E7D6B9',
  ink: '#1F2933',
  navy: '#17284A',
  indigo: '#2B4570',
  denim: '#5B7DA6',
  sky: '#BCD7E6',
  mist: '#E8EEF2',
  teal: '#1F7A78',
  sea: '#7DB8AE',
  mint: '#CFE5DA',
  forest: '#2F5D50',
  sage: '#9DB39A',
  olive: '#7C8045',
  mustard: '#E2A72E',
  butter: '#F6D98B',
  orange: '#EE8434',
  coral: '#EB6A4E',
  brick: '#B4452F',
  clay: '#C77B58',
  blush: '#F0CBBC',
  rose: '#D98880',
  wine: '#6E2C3E',
  cocoa: '#5A3E32',
  tan: '#B98E62',
  stone: '#B9B4A7',
  grey: '#7B8490',
} as const;
