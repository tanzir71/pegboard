// The neutral shape tokens take between the sandbox (which reads Figma) and the UI (which formats files).
// Everything here is plain JSON so it can cross postMessage.
import type { RGBA } from '@ofp/shared';

export type TokenType = 'color' | 'number' | 'string' | 'boolean';

export type TokenValue =
  | { kind: 'color'; color: RGBA }
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }
  /** A reference to another variable, by collection name and variable name. */
  | { kind: 'alias'; collection: string; name: string };

export interface Token {
  /** Figma's slash path: "surface/bg". */
  name: string;
  type: TokenType;
  description: string;
  /** Figma variable scopes, for example ["CORNER_RADIUS"]. Used to pick units and Tailwind namespaces. */
  scopes: string[];
  /** One value per mode id. A mode can be missing when its alias target could not be read. */
  values: Record<string, TokenValue>;
}

export interface TokenMode {
  id: string;
  name: string;
}

export interface TokenCollection {
  id: string;
  name: string;
  modes: TokenMode[];
  defaultModeId: string;
  tokens: Token[];
}

export interface TextStyleToken {
  name: string;
  fontFamily: string;
  fontStyle: string;
  fontWeight: number;
  fontSize: number;
  /** A CSS value: "24px", "150%" or "normal". */
  lineHeight: string;
  /** A CSS value: "0.5px", "0.02em" or "0". */
  letterSpacing: string;
}

export interface TokenSet {
  collections: TokenCollection[];
  textStyles: TextStyleToken[];
}

export interface CollectionSummary {
  id: string;
  name: string;
  modes: string[];
  count: number;
}

export interface TokenSummary {
  collections: CollectionSummary[];
  textStyles: number;
}

const WEIGHTS: Array<[RegExp, number]> = [
  [/thin|hairline/i, 100],
  [/extra\s*light|ultra\s*light/i, 200],
  [/semi\s*bold|demi\s*bold/i, 600],
  [/extra\s*bold|ultra\s*bold/i, 800],
  [/light/i, 300],
  [/medium/i, 500],
  [/black|heavy/i, 900],
  [/bold/i, 700],
];

/** "SemiBold Italic" -> 600. Unknown style names read as regular. */
export function weightFromStyle(style: string): number {
  for (const [pattern, weight] of WEIGHTS) if (pattern.test(style)) return weight;
  return 400;
}
