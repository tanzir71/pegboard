// One finished code: the grid, the room for a logo, and a verdict on whether it can be scanned.
import { encodeQr, type Level, type QrResult } from './qr';
import { placeLogo, type LogoPlace, type LogoStyle } from './qrCover';

export interface Code {
  qr: QrResult;
  place: LogoPlace | null;
  /** `logo` when it hides more than the code can repair. */
  problem: '' | 'empty' | 'long' | 'logo';
}

/** With a logo the code always gets the highest recovery level, whatever is chosen. */
export function makeCode(text: string, level: Level, logo: { aspect: number; style: LogoStyle } | null): Code {
  const qr = encodeQr(text, logo ? 'H' : level);
  if (qr.error !== '') return { qr, place: null, problem: text === '' ? 'empty' : 'long' };
  const place = logo ? placeLogo(qr.count, logo.aspect, logo.style) : null;
  return { qr, place, problem: place && place.used > 1 ? 'logo' : '' };
}
