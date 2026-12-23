// Built-in data for Populate. Everything comes from a seeded generator, so the same seed and row
// always give the same values, and a row is coherent: the email belongs to the name and the company.
import type { Source } from './fields';
import { COMPANIES, ENDINGS, FIRST_NAMES, JOB_TITLES, LAST_NAMES, OBJECTS, PLACES, STREETS, STREET_KINDS, SUBJECTS, VERBS } from './words';

export type GeneratorId =
  | 'fullName'
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'company'
  | 'jobTitle'
  | 'city'
  | 'country'
  | 'address'
  | 'phone'
  | 'date'
  | 'time'
  | 'price'
  | 'number'
  | 'percentage'
  | 'sentence'
  | 'paragraph'
  | 'uuid';

export interface GeneratorDef {
  id: GeneratorId;
  label: string;
  /** Layer names (as field keys) that pick this generator without being asked. */
  aliases: string[];
}

export const GENERATORS: ReadonlyArray<GeneratorDef> = [
  { id: 'fullName', label: 'Full name', aliases: ['fullname', 'name', 'person', 'author', 'user', 'customer', 'contact'] },
  { id: 'firstName', label: 'First name', aliases: ['firstname', 'first', 'givenname', 'forename'] },
  { id: 'lastName', label: 'Last name', aliases: ['lastname', 'last', 'surname', 'familyname'] },
  { id: 'email', label: 'Email', aliases: ['email', 'mail', 'emailaddress'] },
  { id: 'company', label: 'Company', aliases: ['company', 'organisation', 'organization', 'org', 'employer', 'business', 'client'] },
  { id: 'jobTitle', label: 'Job title', aliases: ['jobtitle', 'job', 'title', 'role', 'position'] },
  { id: 'city', label: 'City', aliases: ['city', 'town'] },
  { id: 'country', label: 'Country', aliases: ['country', 'nation'] },
  { id: 'address', label: 'Street address', aliases: ['streetaddress', 'address', 'street'] },
  { id: 'phone', label: 'Phone', aliases: ['phone', 'phonenumber', 'tel', 'telephone', 'mobile'] },
  { id: 'date', label: 'Date', aliases: ['date', 'day', 'joined', 'created', 'updated', 'due', 'duedate'] },
  { id: 'time', label: 'Time', aliases: ['time', 'hour'] },
  { id: 'price', label: 'Price', aliases: ['price', 'amount', 'cost', 'total', 'revenue'] },
  { id: 'number', label: 'Number', aliases: ['number', 'count', 'quantity', 'qty', 'num'] },
  { id: 'percentage', label: 'Percentage', aliases: ['percentage', 'percent', 'pct', 'rate', 'change'] },
  { id: 'sentence', label: 'Sentence', aliases: ['sentence', 'description', 'subtitle', 'summary', 'caption'] },
  { id: 'paragraph', label: 'Paragraph', aliases: ['paragraph', 'body', 'text', 'bio', 'about', 'copy'] },
  { id: 'uuid', label: 'UUID', aliases: ['uuid', 'id', 'guid'] },
];

export type DateFormat = 'iso' | 'dmy' | 'mdy' | 'slash' | 'us';

export interface GenerateOptions {
  dateFormat: DateFormat;
  clock: '24' | '12';
  /** Written in front of prices: "$", "€", "USD ". */
  currency: string;
}

export const DEFAULT_GENERATE: GenerateOptions = { dateFormat: 'dmy', clock: '24', currency: '$' };

/** The generator a layer name asks for, or null. */
export function matchGenerator(key: string): GeneratorId | null {
  for (const g of GENERATORS) if (g.aliases.indexOf(key) !== -1) return g.id;
  return null;
}

/** A small, fast seeded generator (mulberry32). Returns numbers from 0 up to, not including, 1. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One seed per row, so row 40 does not depend on how many values rows 0 to 39 drew. */
export function rowSeed(seed: number, row: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul((row | 0) + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TLDS = ['com', 'co', 'io'];
const AREA_CODES = ['212', '312', '415', '503', '617', '720', '808', '917'];
const DAY_MS = 86400000;
/** Dates fall in the two years from here. Fixed, so a seed gives the same date on any day. */
const DATE_BASE = Date.UTC(2025, 0, 1);

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));

export function groupThousands(n: number): string {
  const s = String(Math.abs(Math.trunc(n)));
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ',';
    out += s[i];
  }
  return n < 0 ? `-${out}` : out;
}

export function formatDate(time: number, format: DateFormat): string {
  const d = new Date(time);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  if (format === 'iso') return `${y}-${pad2(m + 1)}-${pad2(day)}`;
  if (format === 'dmy') return `${day} ${MONTHS[m]} ${y}`;
  if (format === 'mdy') return `${MONTHS[m]} ${day}, ${y}`;
  if (format === 'slash') return `${pad2(day)}/${pad2(m + 1)}/${y}`;
  return `${pad2(m + 1)}/${pad2(day)}/${y}`;
}

export function formatTime(hour: number, minute: number, clock: '24' | '12'): string {
  if (clock === '24') return `${pad2(hour)}:${pad2(minute)}`;
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}:${pad2(minute)} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function formatPrice(cents: number, currency: string): string {
  return `${currency}${groupThousands(Math.floor(cents / 100))}.${pad2(cents % 100)}`;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Every generator's value for one row. Values are drawn in a fixed order, so each one is stable on its own. */
export function generateRow(seed: number, row: number, options: GenerateOptions = DEFAULT_GENERATE): Record<GeneratorId, string> {
  const rand = mulberry32(rowSeed(seed, row));
  const int = (max: number) => Math.floor(rand() * max);
  const pick = <T>(list: ReadonlyArray<T>): T => list[int(list.length)];
  const sentence = () => `${pick(SUBJECTS)} ${pick(VERBS)} ${pick(OBJECTS)} ${pick(ENDINGS)}.`;

  const firstName = pick(FIRST_NAMES);
  const lastName = pick(LAST_NAMES);
  const company = pick(COMPANIES);
  const tld = pick(TLDS);
  const jobTitle = pick(JOB_TITLES);
  const place = pick(PLACES);
  const address = `${int(940) + 12} ${pick(STREETS)} ${pick(STREET_KINDS)}`;
  const phone = `(${pick(AREA_CODES)}) 555-01${pad2(int(100))}`;
  const date = formatDate(DATE_BASE + int(730) * DAY_MS, options.dateFormat);
  const time = formatTime(int(24), int(60), options.clock);
  // Squaring the draw makes small amounts more common than large ones, as in real lists.
  const price = formatPrice(Math.floor(Math.pow(rand(), 2) * 499900) + 100, options.currency);
  const number = groupThousands(Math.floor(Math.pow(rand(), 2) * 9999) + 1);
  const percentage = `${int(101)}%`;
  const one = sentence();

  let hex = '';
  for (let i = 0; i < 32; i++) hex += '0123456789abcdef'[int(16)];
  const variant = '89ab'[parseInt(hex[16], 16) % 4];
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`;

  // The paragraph draws a varying number of values, so it goes last.
  const lines: string[] = [];
  const count = 3 + int(3);
  for (let i = 0; i < count; i++) lines.push(sentence());

  return {
    fullName: `${firstName} ${lastName}`,
    firstName,
    lastName,
    email: `${slug(firstName)}.${slug(lastName)}@${slug(company)}.${tld}`,
    company,
    jobTitle,
    city: place[0],
    country: place[1],
    address,
    phone,
    date,
    time,
    price,
    number,
    percentage,
    sentence: one,
    paragraph: lines.join(' '),
    uuid,
  };
}

/** The generators as sources a layer can be filled from, picked by layer name through their aliases. */
export function generatorSources(): Source[] {
  return GENERATORS.map((g) => ({ id: g.id, label: g.label, keys: g.aliases }));
}

/** Rows that never run out: row n is the same for the same seed and options. */
export function generatorRows(seed: number, options: GenerateOptions = DEFAULT_GENERATE): (index: number) => Record<string, string> {
  return (index) => generateRow(seed, index, options);
}

/** A fresh seed for "shuffle". Kept short so it is easy to write down and reuse. */
export function randomSeed(random: () => number = Math.random): number {
  return Math.floor(random() * 9000) + 1000;
}
