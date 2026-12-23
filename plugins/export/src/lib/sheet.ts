// Page sizes and print marks. One px of a Figma frame is one point (1/72 inch) on the page.
import { rgb, type PDFDocument, type PDFImage, type PDFPage } from 'pdf-lib';
import { containRect } from './scale';

export interface Size {
  width: number;
  height: number;
}

/** How large the pages are: each frame's own size, all like the first frame, or a paper size turned to suit the frame. */
export type SheetSize = 'frame' | 'first' | 'a4' | 'letter' | 'wide';

const PAPER: Record<'a4' | 'letter' | 'wide', Size> = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
  // 16:9 at the size PowerPoint uses.
  wide: { width: 960, height: 540 },
};

/** The page a frame goes on. */
export function sheetFor(kind: SheetSize, frame: Size, first: Size): Size {
  if (kind === 'frame') return frame;
  if (kind === 'first') return first;
  const paper = PAPER[kind];
  if (kind === 'wide') return paper;
  const lying = frame.width > frame.height;
  return lying ? { width: paper.height, height: paper.width } : paper;
}

export const sameSize = (a: Size, b: Size): boolean => Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/** Scales the page's content and links to fit a sheet, in the middle, and returns the scale. Point 0, 0 stays where it is. */
export function fitPage(page: PDFPage, sheet: Size): number {
  const box = page.getMediaBox();
  if (sameSize(box, sheet)) return 1;
  const place = containRect(box.width, box.height, sheet.width, sheet.height);
  const k = place.width / box.width;
  page.scaleContent(k, k);
  page.scaleAnnotations(k, k);
  page.setMediaBox(box.x * k - place.x, box.y * k - place.y, sheet.width, sheet.height);
  return k;
}

export const mm = (value: number): number => (value * 72) / 25.4;

export interface PrintMarks {
  /** Width of the bleed in points. */
  bleed: number;
  /** True when the outer edge of the frame already is the bleed and gets cut off. */
  included: boolean;
  /** Crop marks at the corners, outside the bleed. */
  marks: boolean;
}

/** Room for a crop mark: the gap to the bleed and the line itself. */
const MARK_GAP = 3;
const MARK_LENGTH = 15;

/** Pictures of the mirrored edges, for a frame that stops at the cut. Top and bottom include the corners. */
export interface BleedEdges {
  top: PDFImage;
  right: PDFImage;
  bottom: PDFImage;
  left: PDFImage;
}

/** Sets the page's cut and bleed boxes and draws crop marks. The content does not move. */
export function addPrintMarks(page: PDFPage, print: PrintMarks, edges?: BleedEdges): void {
  const frame = page.getMediaBox();
  const { bleed } = print;
  const cut = print.included
    ? { x: frame.x + bleed, y: frame.y + bleed, width: frame.width - 2 * bleed, height: frame.height - 2 * bleed }
    : { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
  if (!(cut.width > 0 && cut.height > 0)) throw new Error('The bleed is wider than the frame.');
  const outer = { x: cut.x - bleed, y: cut.y - bleed, width: cut.width + 2 * bleed, height: cut.height + 2 * bleed };
  if (!print.included && edges && bleed > 0) {
    page.drawImage(edges.top, { x: outer.x, y: cut.y + cut.height, width: outer.width, height: bleed });
    page.drawImage(edges.bottom, { x: outer.x, y: outer.y, width: outer.width, height: bleed });
    page.drawImage(edges.left, { x: outer.x, y: cut.y, width: bleed, height: cut.height });
    page.drawImage(edges.right, { x: cut.x + cut.width, y: cut.y, width: bleed, height: cut.height });
  }
  const room = print.marks ? MARK_GAP + MARK_LENGTH + 3 : 0;
  page.setMediaBox(outer.x - room, outer.y - room, outer.width + 2 * room, outer.height + 2 * room);
  page.setCropBox(outer.x - room, outer.y - room, outer.width + 2 * room, outer.height + 2 * room);
  page.setBleedBox(outer.x, outer.y, outer.width, outer.height);
  page.setTrimBox(cut.x, cut.y, cut.width, cut.height);
  if (!print.marks) return;
  const line = (x1: number, y1: number, x2: number, y2: number) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.25, color: rgb(0, 0, 0) });
  const near = bleed + MARK_GAP;
  const far = near + MARK_LENGTH;
  for (const x of [cut.x, cut.x + cut.width]) {
    line(x, cut.y - near, x, cut.y - far);
    line(x, cut.y + cut.height + near, x, cut.y + cut.height + far);
  }
  for (const y of [cut.y, cut.y + cut.height]) {
    line(cut.x - near, y, cut.x - far, y);
    line(cut.x + cut.width + near, y, cut.x + cut.width + far, y);
  }
}

/** Embeds the four edge pictures of one page. */
export async function embedEdges(doc: PDFDocument, jpegs: Record<keyof BleedEdges, Uint8Array>): Promise<BleedEdges> {
  const [top, right, bottom, left] = await Promise.all([jpegs.top, jpegs.right, jpegs.bottom, jpegs.left].map((b) => doc.embedJpg(b)));
  return { top, right, bottom, left };
}
