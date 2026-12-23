// Emoji, sandbox side: places one emoji as a vector layer.
import { insertSvg, type InsertParams, type InsertResult } from '../sandbox/place';

export const emojiHandlers = {
  'emoji.insert': (p: InsertParams): InsertResult => insertSvg(p),
};
