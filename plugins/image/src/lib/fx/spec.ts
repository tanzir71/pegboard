// What an effect is made of: its name, the group it is filed under, its settings, and the work it does on pixels.
import type { BlendMode } from './blend';
import type { Pass } from '../pass';

export type ParamValue = number | string;

export interface RangeParam {
  type: 'range';
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  initial: number;
  suffix?: string;
}

export interface ColourParam {
  type: 'colour';
  key: string;
  label: string;
  initial: string;
}

export interface ChoiceParam {
  type: 'choice';
  key: string;
  label: string;
  options: Array<{ value: string; label: string }>;
  initial: string;
}

/** Points of a tone curve, kept as text: "0,0;128,150;255,255". */
export interface CurveParam {
  type: 'curve';
  key: string;
  label: string;
  initial: string;
}

/** Two to `max` colours, kept as text: "#000000,#FFFFFF". */
export interface ColoursParam {
  type: 'colours';
  key: string;
  label: string;
  initial: string;
  max: number;
}

export type ParamSpec = RangeParam | ColourParam | ChoiceParam | CurveParam | ColoursParam;

/** The groups of the picker, in its order. */
export const GROUPS = ['Adjust', 'Colour', 'Light', 'Blur', 'Print', 'Mosaic', 'Screen', 'Texture', 'Distort', 'Stylise'] as const;
export type FilterGroup = (typeof GROUPS)[number];

/** The settings of one effect in a stack, read safely. */
export interface Settings {
  /** A number, held inside its range. */
  n(key: string): number;
  /** A colour, a choice, a curve or a list of colours. */
  t(key: string): string;
  /** A size given in pixels of the full image, in pixels of the copy being worked on. */
  px(key: string): number;
  /** The size of the copy next to the full image. Below 1 for a preview. */
  scale: number;
}

export interface Effect {
  label: string;
  group: FilterGroup;
  /** Other words people look for it by. */
  words?: string;
  params: ParamSpec[];
  /** How it starts out on top of the picture, for the few effects that would hide it otherwise. */
  mix?: { blend: BlendMode; opacity: number };
  /** Which settings matter right now. All of them when left out. */
  shows?(s: Settings, key: string): boolean;
  /** The work, ready to run in pieces. The pass writes into `data`, and may hold copies of it. */
  make(data: Uint8ClampedArray, width: number, height: number, s: Settings): Pass;
}

export const range = (key: string, label: string, min: number, max: number, initial: number, suffix = '', step = 1): RangeParam => ({ type: 'range', key, label, min, max, step, initial, suffix });
export const colour = (key: string, label: string, initial: string): ColourParam => ({ type: 'colour', key, label, initial });
export const choice = (key: string, label: string, options: Array<[string, string]>): ChoiceParam => ({ type: 'choice', key, label, initial: options[0][0], options: options.map(([value, text]) => ({ value, label: text })) });
export const curve = (key: string, label: string, initial: string): CurveParam => ({ type: 'curve', key, label, initial });
export const colours = (key: string, label: string, initial: string, max: number): ColoursParam => ({ type: 'colours', key, label, initial, max });

/** A number that picks one of many random arrangements. The panel shows it with a dice. */
export const seed = (initial = 1): RangeParam => range('seed', 'Variation', 0, 999, initial);
export const centre = (): RangeParam[] => [range('cx', 'Centre across', 0, 100, 50, '%'), range('cy', 'Centre down', 0, 100, 50, '%')];

/** Keeps the names of the effects in a table while checking each one. */
export const effects = <K extends string>(table: Record<K, Effect>): Record<K, Effect> => table;
