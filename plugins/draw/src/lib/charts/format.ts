// How numbers are written on a chart: in full, short (1.2k), as a percentage or as money.
import { formatNumber, type Ticks } from '../scale';

export type NumberStyle = 'auto' | 'full' | 'short' | 'percent' | 'money' | 'moneyShort';

export interface NumberFormat {
  style: NumberStyle;
  /** For money: "$", "€", "kr". */
  symbol: string;
  /** How many decimals, or null to work it out from the numbers. */
  decimals: number | null;
}

/** What stood around the numbers in the data: "$42" or "12%". Auto keeps it. */
export interface Unit {
  before: string;
  after: string;
}

export const NO_UNIT: Unit = { before: '', after: '' };
export const DEFAULT_FORMAT: NumberFormat = { style: 'auto', symbol: '$', decimals: null };
export const SYMBOLS = ['$', '€', '£', '¥', '₹', 'kr', 'CHF', '৳'];

/** The sign or percent mark that most numbers in a column carry. */
export function readUnit(cells: ReadonlyArray<string>): Unit {
  let filled = 0;
  const before: Record<string, number> = {};
  let percent = 0;
  for (const raw of cells) {
    const cell = raw.trim();
    if (cell === '') continue;
    filled++;
    const sign = /^[-\u2212]?\s*([$€£¥₹৳])/.exec(cell);
    if (sign) before[sign[1]] = (before[sign[1]] || 0) + 1;
    if (/\d\s*%$/.test(cell)) percent++;
  }
  if (filled === 0) return NO_UNIT;
  if (percent * 2 > filled) return { before: '', after: '%' };
  for (const sign of Object.keys(before)) if (before[sign] * 2 > filled) return { before: sign, after: '' };
  return NO_UNIT;
}

const trim = (text: string) => (text.indexOf('.') === -1 ? text : text.replace(/0+$/, '').replace(/\.$/, ''));

/** 1234 is "1.2k", 1850000 is "1.85M". */
export function shorten(value: number, decimals: number | null): string {
  const size = Math.abs(value);
  const units: Array<[number, string]> = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'k'],
  ];
  for (let i = 0; i < units.length; i++) {
    const [by, letter] = units[i];
    // 999,950 rounds up to 1M, not to 1000k.
    if (size < by * 0.99995) continue;
    const n = value / by;
    return (decimals === null ? trim(formatNumber(n, Math.abs(n) >= 100 ? 0 : by >= 1e6 && Math.abs(n) < 10 ? 2 : 1)) : formatNumber(n, decimals)) + letter;
  }
  return decimals === null ? plain(value) : formatNumber(value, decimals);
}

/** Whole numbers stay whole. Fractions keep as many decimals as they need, two at most. */
function plain(value: number): string {
  if (Math.round(value) === value) return formatNumber(value, 0);
  const size = Math.abs(value);
  return trim(formatNumber(value, size >= 100 ? 1 : size >= 0.1 ? 2 : 3));
}

function affix(style: NumberStyle, symbol: string, unit: Unit): Unit {
  if (style === 'percent') return { before: '', after: '%' };
  // A word such as "kr" or "CHF" keeps a space, a sign does not.
  if (style === 'money' || style === 'moneyShort') return { before: /[A-Za-z]$/.test(symbol) ? `${symbol} ` : symbol, after: '' };
  return style === 'auto' ? unit : NO_UNIT;
}

/** "-$4" rather than "$-4", with a real minus sign. */
function dress(text: string, unit: Unit): string {
  const negative = text.charAt(0) === '-';
  return (negative ? '\u2212' : '') + unit.before + (negative ? text.slice(1) : text) + unit.after;
}

/** A number written beside its mark. */
export function writeValue(value: number, format: NumberFormat, unit: Unit = NO_UNIT): string {
  const short = format.style === 'short' || format.style === 'moneyShort' || (format.style === 'auto' && Math.abs(value) >= 1e6);
  const text = short ? shorten(value, format.decimals) : format.decimals === null ? plain(value) : formatNumber(value, format.decimals);
  return dress(text, affix(format.style, format.symbol, unit));
}

/** A number on an axis. All of one axis share a style, so "0, 5k, 10k" and never "0, 5,000, 10k". */
export function writeTick(value: number, ticks: Ticks, format: NumberFormat, unit: Unit = NO_UNIT): string {
  const top = Math.max(Math.abs(ticks.min), Math.abs(ticks.max));
  const mark = affix(format.style, format.symbol, unit);
  const short = format.style === 'short' || format.style === 'moneyShort' || (format.style === 'auto' && top >= 1e4);
  if (!short || top < 1e3) return dress(formatNumber(value, format.decimals === null ? ticks.decimals : Math.max(ticks.decimals, format.decimals)), mark);
  if (value === 0) return dress('0', mark);
  const [by, letter]: [number, string] = top >= 1e9 ? [1e9, 'B'] : top >= 1e6 ? [1e6, 'M'] : [1e3, 'k'];
  const need = Math.max(0, -Math.floor(Math.log10(ticks.step / by) + 1e-9));
  return dress(formatNumber(value / by, Math.min(3, need)) + letter, mark);
}

/** A part of a whole, 0 to 1: "8.4%" under ten, "42%" above. */
export function writeShare(share: number, decimals: number | null = null): string {
  const percent = share * 100;
  if (decimals !== null) return `${formatNumber(percent, decimals)}%`;
  if (percent > 0 && percent < 0.1) return '<0.1%';
  return `${percent < 10 ? trim(formatNumber(percent, 1)) : formatNumber(percent, 0)}%`;
}
