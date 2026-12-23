// A small XML reader for the parts of Office files. Names lose their prefix (a:off becomes off): the same thing has
// another prefix in files that Keynote, Google or LibreOffice wrote. Attributes keep theirs.

export interface Xml {
  name: string;
  attrs: Record<string, string>;
  children: Xml[];
  /** The text directly inside. */
  text: string;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(raw: string): string {
  if (raw.indexOf('&') === -1) return raw;
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole, entity: string) => {
    if (entity[0] !== '#') return NAMED[entity] ?? whole;
    const code = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

const local = (name: string): string => name.slice(name.indexOf(':') + 1);

/**
 * The next piece, only ever at the place the last one ended. No piece can run over a "<", so a damaged part is refused
 * at once. Searching on from there would take minutes for a few thousand characters.
 */
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!(?:[^<>[]|\[[^\]]*\])*>|<\/([^\s<>]+)\s*>|<([^\s/<>]+)(?=[\s/>])((?:[^<>"']|"[^"<]*"|'[^'<]*')*)>|([^<]+)/y;
const DAMAGED = 'A part of this file is damaged.';
const ATTRIBUTE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

export function parseXml(source: string): Xml {
  const top: Xml = { name: '', attrs: {}, children: [], text: '' };
  const open: Xml[] = [top];
  let at = 0;
  while (at < source.length) {
    TOKEN.lastIndex = at;
    const found = TOKEN.exec(source);
    if (!found) throw new Error(DAMAGED);
    at = TOKEN.lastIndex;
    const [, cdata, end, start, rest, text] = found;
    const parent = open[open.length - 1];
    if (cdata !== undefined) parent.text += cdata;
    else if (text !== undefined) parent.text += decode(text);
    else if (end !== undefined) {
      if (open.length < 2 || parent.name !== local(end)) throw new Error(DAMAGED);
      open.pop();
    } else if (start !== undefined) {
      const closed = rest.endsWith('/');
      const attrs: Record<string, string> = {};
      ATTRIBUTE.lastIndex = 0;
      for (let a = ATTRIBUTE.exec(rest); a; a = ATTRIBUTE.exec(rest)) attrs[a[1]] = decode(a[2] ?? a[3]);
      const node: Xml = { name: local(start), attrs, children: [], text: '' };
      parent.children.push(node);
      if (!closed) open.push(node);
    }
  }
  if (open.length !== 1 || top.children.length === 0) throw new Error(DAMAGED);
  return top.children[0];
}

/** The first child of that name, or the one at the end of a path of names. */
export function xmlChild(node: Xml | undefined, ...path: string[]): Xml | undefined {
  let at = node;
  for (const name of path) at = at?.children.find((c) => c.name === name);
  return at;
}

export const xmlAll = (node: Xml | undefined, name: string): Xml[] => (node ? node.children.filter((c) => c.name === name) : []);

/** An attribute with a prefix, by its own name: "r:embed" for "embed". */
export function xmlLinked(node: Xml | undefined, name: string): string {
  if (!node) return '';
  const key = Object.keys(node.attrs).find((k) => k.endsWith(`:${name}`));
  return key ? node.attrs[key] : '';
}

/** Everything of that name at any depth. */
export function xmlDeep(node: Xml | undefined, name: string, out: Xml[] = []): Xml[] {
  for (const c of node ? node.children : []) {
    if (c.name === name) out.push(c);
    xmlDeep(c, name, out);
  }
  return out;
}

export function xmlNumber(node: Xml | undefined, attr: string, fallback = 0): number {
  const value = Number(node?.attrs[attr] ?? NaN);
  return Number.isFinite(value) ? value : fallback;
}
