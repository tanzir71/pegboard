// What a chart is made of before it is drawn: named groups of plain marks. The preview turns a scene into SVG and the
// sandbox turns the same scene into layers, so both always show the same chart. Bottom group first.
export type Anchor = 'start' | 'middle' | 'end';
export type Baseline = 'top' | 'middle' | 'bottom';

export interface RectMark {
  kind: 'rect';
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  opacity?: number;
  /** Corner radii: top left, top right, bottom right, bottom left. */
  r?: [number, number, number, number];
}

export interface LineMark {
  kind: 'line';
  name: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  weight: number;
  dash?: number[];
  cap?: 'round';
}

/** Path data with one space between every command and number, the form Figma reads. */
export interface PathMark {
  kind: 'path';
  name: string;
  d: string;
  fill?: string;
  opacity?: number;
  stroke?: string;
  weight?: number;
  dash?: number[];
  /** Holes cut out where the path runs the other way. */
  hole?: boolean;
}

export interface DotMark {
  kind: 'dot';
  name: string;
  cx: number;
  cy: number;
  r: number;
  fill: string;
  opacity?: number;
  /** A ring in the colour of the ground, so a dot stays readable on a line or on another dot. */
  ring?: string;
}

/** Part of a circle. Angles are radians, clockwise from 3 o'clock. `inner` is the hole as a share of the radius. */
export interface ArcMark {
  kind: 'arc';
  name: string;
  cx: number;
  cy: number;
  r: number;
  inner: number;
  start: number;
  end: number;
  fill: string;
  opacity?: number;
}

export interface TextMark {
  kind: 'text';
  text: string;
  x: number;
  y: number;
  size: number;
  weight: 400 | 500;
  color: string;
  anchor: Anchor;
  baseline: Baseline;
}

export type Mark = RectMark | LineMark | PathMark | DotMark | ArcMark | TextMark;

export interface MarkGroup {
  name: string;
  marks: Mark[];
}

export interface Scene {
  name: string;
  width: number;
  height: number;
  background: string | null;
  groups: MarkGroup[];
  /** Things about the data or the settings that change what the chart says. Shown as warnings. */
  notes: string[];
  /** Small things worth a line of text, such as labels that did not fit. */
  hints: string[];
  /** "24 bars", for the footer. */
  count: string;
}

export const countMarks = (scene: Scene): number => scene.groups.reduce((sum, g) => sum + g.marks.length, 0);
