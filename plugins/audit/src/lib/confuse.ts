// Which colours of a frame stop being tellable apart under a simulation.
import { hexToRgb, rgbToHex, type RGB } from '@ofp/shared';
import { deltaE2000, rgbToLab } from './perceptual';

/** One colour used in the frame, and the layers that use it. */
export interface FrameColour {
  hex: string;
  /** How many layers use it. `ids` stops at a cap, this does not. */
  layers: number;
  ids: string[];
  /** The first few layer names, for telling two hex codes apart. */
  names: string[];
}

export interface FrameColours {
  colours: FrameColour[];
  /** Colours beyond the ones listed. */
  more: number;
}

export interface ConfusedPair {
  a: FrameColour;
  b: FrameColour;
  /** Distance as drawn and as simulated, CIEDE2000. */
  before: number;
  after: number;
  /** The two colours as simulated. */
  aSeen: string;
  bSeen: string;
  /** 'merge' looks like one colour; 'close' can still be told apart side by side. */
  level: 'merge' | 'close';
}

/** Colours closer than this to begin with are shades of one colour, not a pair that carries meaning. */
export const DISTINCT = 12;
export const MERGE = 5;
export const CLOSE = 10;

/** Pairs that are clearly different as drawn and are not under the simulation, the worst first. */
export function confusedPairs(colours: ReadonlyArray<FrameColour>, simulate: (c: RGB) => RGB): ConfusedPair[] {
  const items: Array<{ colour: FrameColour; lab: ReturnType<typeof rgbToLab>; seen: string; seenLab: ReturnType<typeof rgbToLab> }> = [];
  for (const colour of colours) {
    const rgb = hexToRgb(colour.hex);
    if (!rgb) continue;
    const seen = simulate({ r: rgb.r, g: rgb.g, b: rgb.b });
    items.push({ colour, lab: rgbToLab(rgb), seen: rgbToHex(seen), seenLab: rgbToLab(seen) });
  }
  const out: ConfusedPair[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const before = deltaE2000(items[i].lab, items[j].lab);
      if (before < DISTINCT) continue;
      const after = deltaE2000(items[i].seenLab, items[j].seenLab);
      // Close only counts when the simulation caused it: two light greys that were near anyway are not news.
      const level = after <= MERGE ? 'merge' : after <= CLOSE && after <= before * 0.6 ? 'close' : null;
      if (level) out.push({ a: items[i].colour, b: items[j].colour, before, after, aSeen: items[i].seen, bSeen: items[j].seen, level });
    }
  }
  return out.sort((p, q) => p.after - q.after || q.before - p.before);
}

/** Every layer behind a pair, each id once. */
export function pairLayers(pair: Pick<ConfusedPair, 'a' | 'b'>): string[] {
  return Array.from(new Set(pair.a.ids.concat(pair.b.ids)));
}
