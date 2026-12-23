// Colours: tells near-duplicates apart, counts uses, and works out what a paint becomes. No Figma API in here.
import { hexToRgb } from '@ofp/shared';

export type ColorPlace = 'fill' | 'stroke' | 'text' | 'effect' | 'gradient';
export const COLOR_PLACES: ReadonlyArray<ColorPlace> = ['fill', 'text', 'stroke', 'effect', 'gradient'];

/** One colour and where it is used. Opacity is left out: a colour at 40% is still that colour. */
export interface ColorUse {
  hex: string;
  /** Fills, strokes, text runs, effects and gradient stops that have it. */
  uses: number;
  /** Layers with at least one of them. */
  layers: number;
  places: Partial<Record<ColorPlace, number>>;
  /** Uses that come from a style or a variable. */
  linked: number;
  /** Uses inside instances that follow the main component. */
  followed: number;
  /** Names of the styles and variables it comes from. */
  names: string[];
}

export interface Lab {
  l: number;
  a: number;
  b: number;
}

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** A colour in OKLab, where distance is close to the difference people see. */
export function toLab(hex: string): Lab {
  const rgb = hexToRgb(hex) || { r: 0, g: 0, b: 0 };
  const r = linear(rgb.r);
  const g = linear(rgb.g);
  const b = linear(rgb.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** How far two colours are apart, 0 for the same and 100 for black and white. */
export function distance(a: Lab, b: Lab): number {
  return Math.sqrt((a.l - b.l) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2) * 100;
}

export interface ColorGroup<T> {
  /** The most used colour, which the others are close to. */
  lead: T;
  near: T[];
}

/**
 * Put colours that look alike together. The most used colour of each group leads, and everything in the group
 * is within the tolerance of it, so a long run of small steps never ends up as one group.
 */
export function groupNear<T extends { hex: string; uses: number }>(colors: ReadonlyArray<T>, tolerance: number): Array<ColorGroup<T>> {
  const sorted = colors.slice().sort((a, b) => b.uses - a.uses || (a.hex < b.hex ? -1 : 1));
  const groups: Array<ColorGroup<T> & { lab: Lab }> = [];
  for (const color of sorted) {
    const lab = toLab(color.hex);
    let best: (ColorGroup<T> & { lab: Lab }) | null = null;
    let least = tolerance;
    if (tolerance > 0) {
      for (const group of groups) {
        const d = distance(lab, group.lab);
        if (d <= least) {
          least = d;
          best = group;
        }
      }
    }
    if (best) best.near.push(color);
    else groups.push({ lead: color, near: [], lab });
  }
  return groups.map((group) => ({ lead: group.lead, near: group.near }));
}

/** A tally that is filled while the layers are read. */
export function colorTally(): { add(hex: string, place: ColorPlace, layer: string, about: { linked: boolean; followed: boolean; name?: string }): void; list(): ColorUse[] } {
  const byHex = new Map<string, ColorUse & { last: string }>();
  return {
    add(hex, place, layer, about) {
      let use = byHex.get(hex);
      if (!use) {
        use = { hex, uses: 0, layers: 0, places: {}, linked: 0, followed: 0, names: [], last: '' };
        byHex.set(hex, use);
      }
      use.uses++;
      use.places[place] = (use.places[place] || 0) + 1;
      // Layers are read one after the other, so comparing with the last one is enough.
      if (use.last !== layer) {
        use.last = layer;
        use.layers++;
      }
      if (about.linked) use.linked++;
      if (about.followed) use.followed++;
      if (about.name && use.names.indexOf(about.name) === -1) use.names.push(about.name);
    },
    list() {
      const out: ColorUse[] = [];
      byHex.forEach((use) => {
        const { last: _last, ...rest } = use;
        out.push(rest);
      });
      return out.sort((a, b) => b.uses - a.uses || (a.hex < b.hex ? -1 : 1));
    },
  };
}

/** What a colour becomes. */
export type ColorTarget = { kind: 'color'; hex: string } | { kind: 'style'; id: string; hex: string; opacity: number } | { kind: 'variable'; id: string; hex: string; opacity: number };

export interface ColorChange {
  from: string;
  to: ColorTarget;
}

/** Find what a colour becomes. A colour that would stay itself is not a change. */
export function changeMap(changes: ReadonlyArray<ColorChange>): (hex: string) => ColorTarget | undefined {
  const map: Record<string, ColorTarget> = {};
  for (const change of changes) {
    const from = change.from.toUpperCase();
    if (change.to.kind === 'color' && change.to.hex.toUpperCase() === from) continue;
    map[from] = change.to;
  }
  return (hex) => map[hex];
}

/** Two colours that trade places. */
export function swapChanges(a: string, b: string): ColorChange[] {
  return [
    { from: a, to: { kind: 'color', hex: b } },
    { from: b, to: { kind: 'color', hex: a } },
  ];
}
