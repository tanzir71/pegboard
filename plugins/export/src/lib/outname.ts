// The name of a file made from many frames. A saved export fills it in again on every run, so a date or a run
// number keeps an older file from being written over.
import { fileBase, fillPattern } from './paths';

export const OUT_TOKENS = ['name', 'file', 'page', 'section', 'date', 'time', 'count', 'run'] as const;

export const OUT_TOKEN_HINT: Record<(typeof OUT_TOKENS)[number], string> = {
  name: 'The first frame',
  file: 'The Figma file',
  page: 'The Figma page of the first frame',
  section: 'The section of the first frame',
  date: 'Today, such as 2026-12-23',
  time: 'Now, such as 14-05',
  count: 'How many frames',
  run: 'Which run of a saved export this is',
};

export interface OutValues {
  name: string;
  file: string;
  page: string;
  section: string;
  count: number;
  /** 1 for the first run. */
  run: number;
  now: Date;
}

const two = (n: number) => String(n).padStart(2, '0');

/** 2026-12-23, in the time zone of the machine. */
export const dateText = (now: Date): string => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;

/** A file name without extension that is safe on every system. An empty pattern takes the first frame's name. */
export function outName(pattern: string, values: OutValues): string {
  const { now } = values;
  const filled = fillPattern(pattern.trim() === '' ? '{name}' : pattern, {
    name: values.name,
    file: values.file,
    page: values.page,
    section: values.section,
    date: dateText(now),
    time: `${two(now.getHours())}-${two(now.getMinutes())}`,
    count: String(values.count),
    run: String(values.run),
  });
  return fileBase(filled, values.name, 'frames');
}

/** Tokens in a pattern that mean nothing here. */
export function unknownOutTokens(pattern: string): string[] {
  const found: string[] = pattern.match(/\{[^{}]*\}/g) || [];
  return found.filter((token, i) => (OUT_TOKENS as ReadonlyArray<string>).indexOf(token.slice(1, -1)) === -1 && found.indexOf(token) === i);
}
