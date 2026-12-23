// Shapes that cross the bridge between the sandbox and the UI. Plain JSON plus Uint8Array.

/** Which box an export uses: everything painted (shadows and outside strokes included) or the layer's own frame. */
export type Bounds = 'render' | 'box';

export interface LayerInfo {
  id: string;
  name: string;
  /** Size in px of a 1x export. */
  width: number;
  height: number;
  /** Top-left corner on the canvas, for reading order. */
  x: number;
  y: number;
  page: string;
}

export interface LayerList {
  layers: LayerInfo[];
  /** Selected layers left out because they have no area or nothing visible. */
  skipped: number;
  /** True when the file's colour profile is Display P3. Raster exports are converted to sRGB. */
  p3: boolean;
}

export interface ExportedFile {
  bytes: Uint8Array;
  /** The layer's name, for file naming. */
  name: string;
  /** Byte length of `bytes`. */
  size: number;
  /** Pixel size of the export. For SVG and PDF this is the layer size in px. */
  width: number;
  height: number;
  /** The scale used after the 4096 px cap. */
  scale: number;
}

/** One run of text with a single style, as read from a Figma text layer. Sizes are in px. */
export interface TextRun {
  text: string;
  family: string;
  /** Figma's style name: "Regular", "SemiBold Italic". */
  style: string;
  size: number;
  /** "RRGGBB", no hash. */
  color: string;
  /** 0 to 1. */
  alpha: number;
  letterSpacing: number;
  /** Line height in px, or null for the font's own. */
  lineHeight: number | null;
  underline: boolean;
  strike: boolean;
  /** Whether the run's paragraph is a list item. */
  list: 'none' | 'bullet' | 'number';
  /** List nesting level, 1 for a top-level item. 0 outside lists. */
  indent: number;
}

/** A text layer placed on its frame. x and y are the top-left of the unrotated box, relative to the frame. */
export interface TextBox {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees clockwise around the box centre. */
  rotation: number;
  align: 'left' | 'center' | 'right' | 'justify';
  valign: 'top' | 'middle' | 'bottom';
  /** False for auto-width text, which never wraps. */
  wrap: boolean;
  paragraphSpacing: number;
  runs: TextRun[];
}

export interface SlideExport extends ExportedFile {
  /** Width and height of the frame in px, the space the text boxes are measured in. */
  frameWidth: number;
  frameHeight: number;
  texts: TextBox[];
  /** Text layers left in the picture because a text box cannot show them (gradient fills, flipped layers). */
  keptAsPixels: number;
}
