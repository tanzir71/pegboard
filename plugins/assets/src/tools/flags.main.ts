// Flags and logos, sandbox side: the same insert as Icons. Flags and full-colour logos keep the colours in their SVG.
import { insertSvg, type InsertParams, type InsertResult } from '../sandbox/place';

export const flagsHandlers = {
  /** Inserts one flag or brand mark into the selected frame, beside the last insert, or at the centre of the view. */
  'flags.insert': (p: InsertParams): InsertResult => insertSvg(p),
};
