// Artwork from Figma as clean inline SVG: no fixed size, ids that cannot clash with the next icon's, and one colour
// written as currentColor so the icon follows the text around it.
import { num, parseXml, type Xml } from '@ofp/shared';
import type { El, Markup } from './markup';

const PAINTS = ['fill', 'stroke', 'stop-color', 'flood-color', 'color'];
const NO_COLOUR = /^(none|transparent|inherit|currentcolor|url\(.*)$/i;
const DROPPED = ['xmlns', 'xmlns:xlink', 'width', 'height', 'class', 'version'];

/** parseXml drops prefixes and refuses a doctype-free oddity here and there. Null when the text is not an SVG. */
export function readSvg(source: string): Xml | null {
  try {
    const root = parseXml(source.trim());
    return root.name === 'svg' ? root : null;
  } catch (_e) {
    return null;
  }
}

const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000' };
const canonical = (colour: string): string => {
  const c = (NAMED[colour.toLowerCase()] || colour).trim().toLowerCase();
  return /^#[0-9a-f]{3}$/.test(c) ? `#${c.slice(1).split('').map((x) => x + x).join('')}` : c;
};

/** The one colour an icon is drawn in, or null when it has several, a gradient, a picture, or none. */
export function singleColour(root: Xml): string | null {
  const seen: string[] = [];
  let mixed = false;
  const visit = (node: Xml, hidden: boolean) => {
    if (/gradient$/i.test(node.name) || node.name === 'image' || node.name === 'pattern') mixed = true;
    // What a mask or a clip is painted with is never seen.
    const quiet = hidden || node.name === 'mask' || node.name === 'clipPath' || node.name === 'filter';
    if (!quiet) {
      for (const attr of PAINTS) {
        const value = node.attrs[attr];
        if (value === undefined || NO_COLOUR.test(value)) continue;
        const c = canonical(value);
        if (seen.indexOf(c) === -1) seen.push(c);
      }
    }
    node.children.forEach((c) => visit(c, quiet));
  };
  visit(root, false);
  return !mixed && seen.length === 1 ? seen[0] : null;
}

/** A clip that is only the whole picture. Figma adds one to every icon in a frame, and an SVG clips to its own box anyway. */
function wholeClips(root: Xml): string[] {
  const box = (root.attrs.viewBox || '').split(/[\s,]+/).map(Number);
  const out: string[] = [];
  const visit = (node: Xml) => {
    const only = node.children[0];
    if (node.name === 'clipPath' && node.attrs.id && node.children.length === 1 && only.name === 'rect' && !only.attrs.transform && !only.attrs.rx) {
      if (Number(only.attrs.width) === box[2] && Number(only.attrs.height) === box[3] && !Number(only.attrs.x) && !Number(only.attrs.y)) out.push(node.attrs.id);
    }
    node.children.forEach(visit);
  };
  visit(root);
  return out;
}

function withoutClips(node: Xml, clips: string[]): Xml {
  if (clips.length === 0) return node;
  const attrs = { ...node.attrs };
  if (attrs['clip-path'] && clips.some((id) => attrs['clip-path'] === `url(#${id})`)) delete attrs['clip-path'];
  const children = node.children.filter((c) => !(c.name === 'clipPath' && clips.indexOf(c.attrs.id) !== -1)).map((c) => withoutClips(c, clips));
  return { ...node, attrs, children: children.filter((c) => !(c.name === 'defs' && c.children.length === 0)) };
}

/** Artwork as Figma exports it. The picture can start before the layer does, for example by half of a centred stroke. */
export interface Artwork {
  svg: string;
  /** How far inside the picture the layer's own corner is. Worked out from the sizes when missing. */
  dx?: number;
  dy?: number;
}

/** Ids in the code start with this, so a component can make them its own. */
export const ID_PATTERN = /art-\d+/;

let serial = 0;
/** Ids start again for every piece of code, so the same layers always give the same text. */
export function resetSvgIds(): void {
  serial = 0;
}

/** An inline SVG element at the size the design draws it, plus the colour it should inherit when it has only one. */
export function svgElement(art: Artwork, width: number, height: number): { el: El; color: string | null } {
  const source = art.svg;
  const read = readSvg(source);
  const root = read ? withoutClips(read, wholeClips(read)) : null;
  const empty: El = { t: 'el', tag: 'svg', attrs: [['viewBox', `0 0 ${num(width)} ${num(height)}`]], decls: [], children: [], notes: [], layer: null };
  if (!root) return { el: empty, color: null };
  const color = singleColour(root);
  const ids: Record<string, string> = {};
  const findIds = (node: Xml) => {
    if (node.attrs.id !== undefined) {
      // Only ids something points at are worth keeping.
      const used = source.indexOf(`#${node.attrs.id})`) !== -1 || source.indexOf(`"#${node.attrs.id}"`) !== -1;
      if (used) ids[node.attrs.id] = `art-${++serial}`;
    }
    node.children.forEach(findIds);
  };
  findIds(root);

  const fix = (name: string, value: string, hidden: boolean): string => {
    if (!hidden && color !== null && PAINTS.indexOf(name) !== -1 && !NO_COLOUR.test(value)) return 'currentColor';
    return value.replace(/url\(#([^)]+)\)/g, (all, id: string) => (ids[id] ? `url(#${ids[id]})` : all)).replace(/^#(.+)$/, (all, id: string) => (/href$/.test(name) && ids[id] ? `#${ids[id]}` : all));
  };
  const convert = (node: Xml, hidden: boolean): El => {
    const quiet = hidden || node.name === 'mask' || node.name === 'clipPath' || node.name === 'filter';
    const attrs: Array<[string, string]> = [];
    for (const name of Object.keys(node.attrs)) {
      if (name === 'id') {
        if (ids[node.attrs.id]) attrs.push(['id', ids[node.attrs.id]]);
      } else if (name.indexOf('xmlns') !== 0) attrs.push([name === 'xlink:href' ? 'href' : name, fix(name, node.attrs[name], quiet)]);
    }
    const children: Markup[] = node.children.map((c) => convert(c, quiet));
    if (node.text.trim() !== '') children.push({ t: 'text', value: node.text.trim() });
    return { t: 'el', tag: node.name, attrs, decls: [], children, notes: [], layer: null };
  };
  const el = convert(root, false);
  // The picture can reach past the layer, for example by half of a centred stroke. Show it at the layer's own scale and let it overflow.
  const box = (root.attrs.viewBox || '').split(/[\s,]+/).map(Number);
  const own = box.length === 4 && box.every(isFinite) ? box : [0, 0, Number(root.attrs.width) || width, Number(root.attrs.height) || height];
  const spillX = own[2] - width;
  const spillY = own[3] - height;
  const spills = Math.abs(spillX) > 0.5 || Math.abs(spillY) > 0.5;
  const view = spills && width > 0 && height > 0 ? [own[0] + (art.dx === undefined ? spillX / 2 : art.dx), own[1] + (art.dy === undefined ? spillY / 2 : art.dy), width, height] : own;
  const kept = el.attrs.filter((a) => DROPPED.indexOf(a[0]) === -1 && a[0] !== 'viewBox' && a[0] !== 'style');
  el.attrs = ([['viewBox', view.map((v) => num(v)).join(' ')]] as El['attrs']).concat(kept);
  if (spills) el.attrs.push(['overflow', 'visible']);
  return { el, color: color === null ? null : color.toUpperCase() };
}
