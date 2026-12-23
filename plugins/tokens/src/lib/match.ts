// Matching for the Rebind tool: which variable, if any, a raw colour or number on a layer should be bound to.
import type { RGB, RGBA } from '@ofp/shared';
import { scopesFor } from './scopes';

/** Where a solid paint sits. Frames, components and sections are "frame"; everything else that is not text is "shape". */
export type ColorUse = 'frame' | 'shape' | 'text' | 'stroke';
export type NumberUse = 'radius' | 'gap' | 'padding';

export interface ColorCandidate {
  id: string;
  name: string;
  /** The variable's value in its collection's default mode, aliases followed. */
  color: RGBA;
  scopes: string[];
}

export interface NumberCandidate {
  id: string;
  name: string;
  value: number;
  scopes: string[];
}

const COLOR_SCOPE: Record<ColorUse, string> = { frame: 'FRAME_FILL', shape: 'SHAPE_FILL', text: 'TEXT_FILL', stroke: 'STROKE_COLOR' };
const NUMBER_SCOPE: Record<NumberUse, string> = { radius: 'CORNER_RADIUS', gap: 'GAP', padding: 'GAP' };

const has = (scopes: ReadonlyArray<string>, scope: string) => scopes.indexOf(scope) !== -1;

/** Whether Figma's own picker would offer a colour variable with these scopes for this kind of paint. */
export function scopeAllowsColor(scopes: ReadonlyArray<string>, use: ColorUse): boolean {
  if (has(scopes, 'ALL_SCOPES')) return true;
  if (use !== 'stroke' && has(scopes, 'ALL_FILLS')) return true;
  return has(scopes, COLOR_SCOPE[use]);
}

/**
 * Whether a number variable may be bound to this property. A variable scoped to everything is still held back
 * when its name clearly says it is for something else: "font-size/base" is not offered for padding.
 */
export function scopeAllowsNumber(scopes: ReadonlyArray<string>, use: NumberUse, name: string): boolean {
  if (has(scopes, NUMBER_SCOPE[use])) return true;
  if (!has(scopes, 'ALL_SCOPES')) return false;
  const guess = scopesFor('number', name);
  return has(guess, 'ALL_SCOPES') || has(guess, NUMBER_SCOPE[use]);
}

const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);

/** The largest gap between two colours on any one channel, in steps of 255. 0 means the same hex code. */
export function channelDistance(a: RGB, b: RGB): number {
  return Math.max(Math.abs(byte(a.r) - byte(b.r)), Math.abs(byte(a.g) - byte(b.g)), Math.abs(byte(a.b) - byte(b.b)));
}

/** Fewer scopes means a more deliberate choice by whoever set the variable up. */
function breadth(scopes: ReadonlyArray<string>): number {
  return has(scopes, 'ALL_SCOPES') ? 100 : scopes.length;
}

export interface ColorMatch {
  candidate: ColorCandidate;
  distance: number;
  /** The variable carries the transparency, so the paint's own opacity goes to 100% when it is bound. */
  foldOpacity: boolean;
  /** How many other variables matched just as well. */
  alike: number;
}

/**
 * The best variable for a solid paint, or null. `tolerance` is the allowed channel distance (0 = exact).
 * An opaque variable matches on colour alone and leaves the paint's opacity as it is. A translucent variable
 * matches only a paint whose opacity equals the variable's alpha.
 */
export function matchColor(color: RGB, opacity: number, use: ColorUse, candidates: ReadonlyArray<ColorCandidate>, tolerance: number): ColorMatch | null {
  let best: ColorMatch | null = null;
  let bestRank = Infinity;
  let alike = 0;
  for (const candidate of candidates) {
    if (!scopeAllowsColor(candidate.scopes, use)) continue;
    const distance = channelDistance(color, candidate.color);
    if (distance > tolerance) continue;
    const translucent = candidate.color.a < 0.999;
    if (translucent && Math.abs(byte(opacity) - byte(candidate.color.a)) > tolerance) continue;
    // Closest colour first, then the narrower scope. Later candidates only win when strictly better.
    const rank = distance * 1000 + breadth(candidate.scopes);
    if (rank < bestRank) {
      best = { candidate, distance, foldOpacity: translucent, alike: 0 };
      bestRank = rank;
      alike = 0;
    } else if (rank === bestRank) {
      alike++;
    }
  }
  if (best) best.alike = alike;
  return best;
}

export interface NumberMatch {
  candidate: NumberCandidate;
  alike: number;
}

/** The variable whose value equals this number and whose scopes allow the property, or null. Zero never matches. */
export function matchNumber(value: number, use: NumberUse, candidates: ReadonlyArray<NumberCandidate>): NumberMatch | null {
  if (!(value > 0)) return null;
  let best: NumberCandidate | null = null;
  let bestRank = Infinity;
  let alike = 0;
  for (const candidate of candidates) {
    if (Math.abs(candidate.value - value) > 1e-4) continue;
    if (!scopeAllowsNumber(candidate.scopes, use, candidate.name)) continue;
    // A variable scoped to this property beats one scoped to everything; among those, a name that says so wins.
    const named = has(scopesFor('number', candidate.name), NUMBER_SCOPE[use]) ? 0 : 1;
    const rank = breadth(candidate.scopes) * 10 + named;
    if (rank < bestRank) {
      best = candidate;
      bestRank = rank;
      alike = 0;
    } else if (rank === bestRank) {
      alike++;
    }
  }
  return best ? { candidate: best, alike } : null;
}
