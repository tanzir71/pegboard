// Icons, sandbox side: turns the SVG the panel fetched into a vector layer on the canvas.
import { insertSvg, type InsertParams, type InsertResult } from '../sandbox/place';

export const iconsHandlers = {
  /** Inserts one icon into the selected frame, beside the last insert, or at the centre of the view. */
  'icons.insert': (p: InsertParams): InsertResult => insertSvg(p),
};
