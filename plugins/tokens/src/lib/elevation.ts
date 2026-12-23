// Shadow scales for effect styles. Each level is a tight shadow for the edge and a wide one for the lift.
import type { RGB } from '@ofp/shared';
import { sizeName } from './scales';
import type { ShadowSpec } from './stylespec';

export type ShadowLook = 'soft' | 'crisp' | 'long' | 'glow' | 'ring';

export const SHADOW_LOOKS: Array<{ id: ShadowLook; label: string }> = [
  { id: 'soft', label: 'Soft' },
  { id: 'crisp', label: 'Crisp' },
  { id: 'long', label: 'Long' },
  { id: 'glow', label: 'Glow' },
  { id: 'ring', label: 'Outlined' },
];

export interface ElevationOptions {
  look: ShadowLook;
  /** 3 to 8. */
  levels: number;
  /** Opacity of the wide shadow at the middle level, 0 to 100. */
  strength: number;
  color: RGB;
}

export interface ElevationLevel {
  name: string;
  shadows: ShadowSpec[];
}

const px = (v: number) => (v < 4 ? Math.round(v * 2) / 2 : Math.round(v));
const share = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;

export function elevationScale(options: ElevationOptions): ElevationLevel[] {
  const count = Math.min(8, Math.max(3, Math.round(options.levels)));
  const middle = Math.min(2, count - 2);
  const { r, g, b } = options.color;
  const shadow = (x: number, y: number, blur: number, spread: number, alpha: number): ShadowSpec => ({ inner: false, x, y: px(y), blur: px(blur), spread: Math.round(spread * 2) / 2, color: { r, g, b, a: share(alpha) }, bind: {} });
  const out: ElevationLevel[] = [];
  for (let i = 0; i < count; i++) {
    // The offset grows by about 1.9 a level: 1, 2, 4, 7, 13, 25.
    const y = Math.pow(1.9, i);
    const a = options.strength / 100;
    // Higher layers cast wider, slightly stronger shadows.
    const wide = a * (0.75 + 0.1 * i);
    let shadows: ShadowSpec[];
    if (options.look === 'crisp') shadows = [shadow(0, y * 0.75, y * 0.75, 0, wide * 1.5)];
    else if (options.look === 'long') shadows = [shadow(0, y * 0.5, y, 0, a * 0.5), shadow(0, y * 2.5, y * 4, -y * 0.8, wide * 1.3)];
    else if (options.look === 'glow') shadows = [shadow(0, 0, y * 2.5 + 2, 0, wide * 1.4), shadow(0, 0, y * 0.75 + 1, 0, a * 0.5)];
    else if (options.look === 'ring') shadows = [shadow(0, 0, 0, 1, a * 0.7), shadow(0, y, y * 2, -y * 0.2, wide * 0.8)];
    else shadows = [shadow(0, y * 0.4, y * 0.8, 0, a * 0.6), shadow(0, y, y * 3, 0, wide)];
    out.push({ name: sizeName(i - middle) === 'base' ? 'md' : sizeName(i - middle), shadows });
  }
  return out;
}
