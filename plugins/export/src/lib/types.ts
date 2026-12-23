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
  /** The page's place in the file, so sets that span pages keep the file's order. */
  pageAt?: number;
  /** The section the layer sits in, for bookmarks. */
  section?: string;
  /** Two sections can have the same name. */
  sectionId?: string;
}

export interface LayerList {
  layers: LayerInfo[];
  /** Layers left out because they have no area or nothing visible. */
  skipped: number;
  /** Ids a saved export asks for that are no longer in the file. */
  missing?: string[];
  /** The one selected layer, when it is only a holder of frames: "use the frames inside it" is worth offering. */
  inside?: { id: string; name: string; count: number };
  /** Frames a rule passed over because Place made them. */
  placed?: number;
  /** The page that is open. */
  at?: { id: string; name: string };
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
  /** The scale used after the size limit. */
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
