// Every effect beyond the first set, by name.
import { BLUR } from './blur';
import { DISTORT } from './distort';
import { LIGHT } from './light';
import { MOSAIC } from './mosaic';
import { PRINT } from './print';
import { SCREEN } from './screen';
import type { Effect } from './spec';
import { STYLISE } from './stylise';
import { TEXTURE } from './texture';
import { TONE } from './tone';

export type EffectKind =
  | keyof typeof TONE
  | keyof typeof LIGHT
  | keyof typeof BLUR
  | keyof typeof PRINT
  | keyof typeof MOSAIC
  | keyof typeof SCREEN
  | keyof typeof TEXTURE
  | keyof typeof DISTORT
  | keyof typeof STYLISE;

export const EFFECTS: Record<EffectKind, Effect> = { ...TONE, ...LIGHT, ...BLUR, ...PRINT, ...MOSAIC, ...SCREEN, ...TEXTURE, ...DISTORT, ...STYLISE };
