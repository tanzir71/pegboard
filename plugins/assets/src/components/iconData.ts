// Reads the icon service's batch answer (GET /<prefix>.json?icons=a,b,c), so a page of previews takes one request
// per set instead of one per icon. The service limits how many requests a person may make in a short time.
import { hexToRgb, rgbToHex } from '@ofp/shared';
import { ICONIFY_HOST, parseIconId } from '../lib/iconify';
import { sanitizeSvg } from '../lib/svg';

/** Icon names in one request. Keeps the URL well under the length servers accept. */
export const BATCH = 48;

export interface Batch {
  prefix: string;
  names: string[];
}

/** Groups ids by set, in requests of at most `size` names. Ids that are not valid icon names are left out. */
export function batchIds(ids: ReadonlyArray<string>, size = BATCH): Batch[] {
  const open = new Map<string, Batch>();
  const out: Batch[] = [];
  for (const id of ids) {
    const ref = parseIconId(id);
    if (!ref) continue;
    let batch = open.get(ref.prefix);
    if (!batch || batch.names.length >= size) {
      batch = { prefix: ref.prefix, names: [] };
      open.set(ref.prefix, batch);
      out.push(batch);
    }
    batch.names.push(ref.name);
  }
  return out;
}

export function batchUrl(batch: Batch): string {
  return `${ICONIFY_HOST}/${batch.prefix}.json?icons=${batch.names.join(',')}`;
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number) => (typeof v === 'number' && isFinite(v) ? v : fallback);
const short = (v: number) => String(Math.round(v * 1000) / 1000);

/**
 * One SVG per asked name, 1em tall with currentColor intact, as the service's own .svg files are.
 * null: the service has no such icon. Missing from the answer: drawn turned or flipped, so ask for its .svg instead.
 */
export function readBatch(json: unknown, batch: Batch): Record<string, string | null> {
  if (!isRecord(json) || !isRecord(json.icons)) throw new Error('The icon service sent an answer this plugin cannot read.');
  const icons = json.icons;
  const aliases = isRecord(json.aliases) ? json.aliases : {};
  const out: Record<string, string | null> = {};
  for (const name of batch.names) {
    const chain: Json[] = [];
    let at = name;
    // An alias names its parent, which may be an alias too.
    for (let i = 0; i < 5 && !isRecord(icons[at]) && isRecord(aliases[at]); i++) {
      const alias = aliases[at] as Json;
      chain.push(alias);
      at = String(alias.parent);
    }
    const icon = icons[at];
    if (!isRecord(icon) || typeof icon.body !== 'string') {
      out[name] = null;
      continue;
    }
    chain.push(icon);
    if (chain.some((part) => part.rotate || part.hFlip || part.vFlip)) continue;
    const pick = (key: string, fallback: number) => chain.reduceRight((value, part) => num(part[key], value), num(json[key], fallback));
    const width = pick('width', 16);
    const height = pick('height', 16);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${short(width / height)}em" height="1em" viewBox="${pick('left', 0)} ${pick('top', 0)} ${width} ${height}">${icon.body}</svg>`;
    out[name] = sanitizeSvg(svg);
  }
  return out;
}

/** A preview made ready to insert: `height` px tall, the width following its shape, with currentColor replaced when a colour is given. */
export function sizedSvg(svg: string, options: { height: number; color?: string }): string {
  const box = /\sviewBox="([^"]+)"/.exec(svg);
  const parts = box ? box[1].trim().split(/[\s,]+/).map(Number) : [];
  const ratio = parts.length === 4 && parts[2] > 0 && parts[3] > 0 ? parts[2] / parts[3] : 1;
  const open = /^<svg[^>]*>/.exec(svg);
  if (!open) return svg;
  const head = open[0].replace(/\swidth="[^"]*"/, ` width="${short(options.height * ratio)}"`).replace(/\sheight="[^"]*"/, ` height="${options.height}"`);
  const sized = head + svg.slice(open[0].length);
  const rgb = options.color ? hexToRgb(options.color) : null;
  return rgb ? sized.replace(/currentColor/g, rgbToHex({ r: rgb.r, g: rgb.g, b: rgb.b })) : sized;
}
