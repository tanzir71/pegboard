// What pdf-lib leaves out when many one-frame PDFs become one file: bookmarks, links between the pages, and storing
// a picture or font that several pages use only once.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNull, PDFNumber, PDFObjectCopier, PDFRef, PDFStream, PDFString, type PDFDocument, type PDFObject, type PDFPage } from 'pdf-lib';

export interface Bookmark {
  title: string;
  /** Page to open, counted from 0. */
  page: number;
  children?: ReadonlyArray<Bookmark>;
}

const countAll = (marks: ReadonlyArray<Bookmark>): number => marks.reduce((n, m) => n + 1 + countAll(m.children || []), 0);

/** Writes the bookmark tree, unfolded, and has readers open the file with it showing. Marks for missing pages are skipped. */
export function addBookmarks(doc: PDFDocument, marks: ReadonlyArray<Bookmark>): void {
  const { context } = doc;
  const pages = doc.getPages();
  const keep = (list: ReadonlyArray<Bookmark>): Bookmark[] =>
    list.filter((m) => m.page >= 0 && m.page < pages.length).map((m) => ({ title: m.title, page: m.page, children: keep(m.children || []) }));
  const wanted = keep(marks);
  if (wanted.length === 0) return;

  const root = context.nextRef();
  const write = (list: ReadonlyArray<Bookmark>, parent: PDFRef): { First: PDFRef; Last: PDFRef } => {
    const refs = list.map(() => context.nextRef());
    list.forEach((mark, i) => {
      const children = mark.children || [];
      context.assign(
        refs[i],
        context.obj({
          Title: PDFHexString.fromText(mark.title),
          Parent: parent,
          Prev: refs[i - 1],
          Next: refs[i + 1],
          // The top of the page, at the zoom the reader already has.
          Dest: topOf(pages[mark.page]) as [PDFRef],
          ...(children.length > 0 ? { ...write(children, refs[i]), Count: countAll(children) } : {}),
        }),
      );
    });
    return { First: refs[0], Last: refs[refs.length - 1] };
  };
  context.assign(root, context.obj({ Type: 'Outlines', ...write(wanted, root), Count: countAll(wanted) }));
  doc.catalog.set(PDFName.of('Outlines'), root);
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

export interface PageLink {
  /** Where a click works, in px from the frame's top-left corner. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** A web or mail address, or another page of this file counted from 0. */
  to: { url: string } | { page: number };
}

/** Only addresses a reader opens safely. A link typed without a scheme is taken as a web address. */
export function linkAddress(raw: string): string | null {
  const text = raw.trim();
  const url = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : /^[^\s/]+\.[^\s/]{2,}/.test(text) ? `https://${text}` : '';
  if (!/^(https?|mailto|tel):/i.test(url)) return null;
  try {
    // A PDF stores addresses as plain ASCII, which is what this returns.
    return new URL(url).href;
  } catch (_err) {
    return null;
  }
}

/** A link from one frame to another, as read from the design. Figma's PDF keeps only the target's name. */
export interface Jump {
  /** The target layer's name. */
  name: string;
  /** Page of this file the target is on, or null when it is not in the file. */
  page: number | null;
}

const isLink = (annotation: PDFObject | undefined): annotation is PDFDict => annotation instanceof PDFDict && annotation.lookup(PDFName.of('Subtype')) === PDFName.of('Link');

function textOf(dict: PDFDict | undefined, key: string): string {
  const value = dict && dict.lookup(PDFName.of(key));
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : '';
}

/** The node id in a link to a Figma file: "12:34". */
export function figmaNodeId(url: string): string | null {
  if (!/^https?:\/\/([a-z0-9-]+\.)*figma\.com\//i.test(url)) return null;
  const match = /[?&]node-id=([^&#]+)/.exec(url);
  return match ? decodeURIComponent(match[1]).replace('-', ':') : null;
}

const topOf = (page: PDFPage) => [page.ref, 'XYZ', PDFNull, PDFNull, PDFNull];

export interface LinkFix {
  /** Links that now jump to a page of this file. */
  jumps: number;
  /** Links removed because their target is not in this file. They would open the design file, or nothing. */
  dropped: number;
}

/**
 * Figma writes a link to another frame as an empty address or as the address of the design file. This points those
 * links at the page the frame became. Web links stay as they are.
 */
export function fixFrameLinks(doc: PDFDocument, page: PDFPage, jumps: ReadonlyArray<Jump>, pageOfNode: (id: string) => number | null): LinkFix {
  const pages = doc.getPages();
  const annotations = page.node.Annots();
  const result: LinkFix = { jumps: 0, dropped: 0 };
  if (!annotations) return result;
  const open = jumps.slice();
  const kept: PDFObject[] = [];
  for (let i = 0; i < annotations.size(); i++) {
    const annotation = annotations.lookup(i);
    if (!isLink(annotation)) {
      kept.push(annotations.get(i));
      continue;
    }
    const action = annotation.lookup(PDFName.of('A'));
    const url = textOf(action instanceof PDFDict ? action : undefined, 'URI');
    const node = figmaNodeId(url);
    let target = node ? pageOfNode(node) : null;
    let toFrame = target !== null;
    if (!toFrame && (url === '' || node)) {
      const at = open.findIndex((jump) => jump.name === textOf(annotation, 'Contents'));
      if (at !== -1) {
        target = open.splice(at, 1)[0].page;
        toFrame = true;
      }
    }
    if (target !== null && pages[target]) {
      annotation.delete(PDFName.of('A'));
      annotation.set(PDFName.of('Dest'), doc.context.obj(topOf(pages[target]) as Parameters<typeof doc.context.obj>[0]));
      result.jumps++;
    } else if (toFrame || url === '') {
      // The tags of the page can still point at the link, so it is emptied and not only taken off the page.
      annotation.delete(PDFName.of('A'));
      result.dropped++;
      continue;
    }
    kept.push(annotations.get(i));
  }
  if (kept.length > 0) page.node.set(PDFName.of('Annots'), doc.context.obj(kept));
  else page.node.delete(PDFName.of('Annots'));
  return result;
}

/** Takes every link off a page, with the addresses they led to: Figma writes the address of the design file in some. */
export function dropLinks(doc: PDFDocument, page: PDFPage): void {
  const annotations = page.node.Annots();
  if (!annotations) return;
  const kept: PDFObject[] = [];
  const actions: PDFRef[] = [];
  for (let i = 0; i < annotations.size(); i++) {
    const annotation = annotations.lookup(i);
    if (!isLink(annotation)) {
      kept.push(annotations.get(i));
      continue;
    }
    const action = annotation.get(PDFName.of('A'));
    if (action instanceof PDFRef) actions.push(action);
    // The tags of the page can still point at the link, so it is emptied and not only taken off the page.
    for (const key of ['A', 'Dest', 'Contents']) annotation.delete(PDFName.of(key));
  }
  for (const action of actions) doc.context.delete(action);
  if (kept.length > 0) page.node.set(PDFName.of('Annots'), doc.context.obj(kept));
  else page.node.delete(PDFName.of('Annots'));
}

/** Where a frame sits on its page: the page position of its top-left corner, and points for each px. */
export interface FrameSpot {
  left: number;
  top: number;
  scale: number;
}

/** Adds links to a page, for the prototype hotspots Figma leaves out. Returns how many were added. */
export function addLinks(doc: PDFDocument, page: PDFPage, spot: FrameSpot, links: ReadonlyArray<PageLink>): number {
  const { context } = doc;
  const pages = doc.getPages();
  const old = page.node.Annots();
  const all: PDFObject[] = old ? old.asArray().slice() : [];
  let added = 0;
  for (const link of links) {
    let does: Record<string, unknown>;
    if ('url' in link.to) {
      const url = linkAddress(link.to.url);
      if (!url) continue;
      // Brackets and backslashes would end the string early.
      does = { A: { Type: 'Action', S: 'URI', URI: PDFString.of(url.replace(/[\\()]/g, (c) => `\\${c}`)) } };
    } else {
      if (!pages[link.to.page]) continue;
      does = { Dest: topOf(pages[link.to.page]) };
    }
    const left = spot.left + link.x * spot.scale;
    const top = spot.top - link.y * spot.scale;
    // No visible frame around the link, and no change of colour on a click.
    const annotation = { Type: 'Annot', Subtype: 'Link', Rect: [left, top - link.height * spot.scale, left + link.width * spot.scale, top], Border: [0, 0, 0], H: 'N', F: 4, ...does };
    all.push(context.register(context.obj(annotation as Parameters<typeof context.obj>[0])));
    added++;
  }
  if (added > 0) page.node.set(PDFName.of('Annots'), context.obj(all));
  return added;
}

/** Copies the links of `from` onto a page that is only a picture of it. Figma knows where each linked word sits. */
export function copyLinks(doc: PDFDocument, page: PDFPage, from: PDFPage): void {
  const annotations = from.node.Annots();
  const own = page.node.Annots();
  const all: PDFObject[] = own ? own.asArray().slice() : [];
  for (let i = 0; annotations && i < annotations.size(); i++) {
    const annotation = annotations.lookup(i);
    if (!isLink(annotation)) continue;
    const copy = PDFObjectCopier.for(from.doc.context, doc.context).copy(annotation);
    copy.delete(PDFName.of('StructParent'));
    all.push(doc.context.register(copy));
  }
  if (all.length > 0) page.node.set(PDFName.of('Annots'), doc.context.obj(all));
}

/** Objects that stay separate even when they look the same: pages, what sits on one page, and layers that toggle. */
const NEVER_SHARED = ['Page', 'Pages', 'Catalog', 'Annot', 'Outlines', 'OCG', 'OCMD', 'StructElem', 'StructTreeRoot'];

function shareable(object: PDFObject): boolean {
  // Colour spaces ([/ICCBased ...]) and lists of numbers such as letter widths. Any other list belongs to one owner.
  if (object instanceof PDFArray) return object.size() > 0 && (object.get(0) instanceof PDFName || object.asArray().every((v) => v instanceof PDFNumber));
  const dict = object instanceof PDFStream ? object.dict : object;
  if (!(dict instanceof PDFDict)) return false;
  const name = (key: string) => String(dict.get(PDFName.of(key)) || '').slice(1);
  return NEVER_SHARED.indexOf(name('Type')) === -1 && ['Link', 'Widget'].indexOf(name('Subtype')) === -1;
}

/** A quick 32-bit checksum. Two streams with the same one are still compared byte by byte. */
function checksum(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return h >>> 0;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Keeps one copy of every picture, font and graphics state that is in the file more than once, and points everything
 * at it. Frames exported one by one each bring their own copy of a shared logo or background. Returns how many
 * copies were dropped.
 */
export async function shareDuplicates(doc: PDFDocument): Promise<number> {
  await doc.flush();
  const { context } = doc;
  /** A dropped object and the one that stands in for it. */
  const stand = new Map<PDFRef, PDFRef>();
  const now = (ref: PDFRef): PDFRef => {
    let r = ref;
    for (let next = stand.get(r); next; next = stand.get(r)) r = next;
    return r;
  };
  const text = (value: PDFObject | undefined): string => {
    if (value instanceof PDFRef) return now(value).toString();
    if (value instanceof PDFDict) {
      return `<<${value
        .entries()
        .filter(([key]) => key !== PDFName.of('Length'))
        .map(([key, entry]) => `${key.toString()} ${text(entry)}`)
        .sort()
        .join(' ')}>>`;
    }
    if (value instanceof PDFArray) return `[${value.asArray().map(text).join(' ')}]`;
    return String(value);
  };

  const contents = new Map<PDFRef, Uint8Array>();
  const sums = new Map<PDFRef, number>();
  const candidates = context.enumerateIndirectObjects().filter(([, object]) => shareable(object));
  for (const [ref, object] of candidates) {
    if (!(object instanceof PDFStream)) continue;
    contents.set(ref, object.getContents());
    sums.set(ref, checksum(object.getContents()));
  }
  // Two fonts match only once the files inside them do, so go round again until nothing new matches.
  for (let found = true; found; ) {
    found = false;
    const first = new Map<string, PDFRef[]>();
    for (const [ref, object] of candidates) {
      if (stand.has(ref)) continue;
      const bytes = contents.get(ref);
      const key = object instanceof PDFStream ? `${text(object.dict)}#${bytes ? bytes.length : 0}#${sums.get(ref)}` : text(object);
      const others = first.get(key) || [];
      const twin = others.find((o) => !bytes || sameBytes(bytes, contents.get(o) as Uint8Array));
      if (twin) {
        stand.set(ref, twin);
        found = true;
      } else {
        first.set(key, others.concat(ref));
      }
    }
  }
  if (stand.size === 0) return 0;

  const seen = new Set<PDFObject>();
  const point = (value: PDFObject): PDFObject => {
    if (value instanceof PDFRef) return now(value);
    if (seen.has(value)) return value;
    if (value instanceof PDFDict) {
      seen.add(value);
      for (const [key, entry] of value.entries()) value.set(key, point(entry));
    } else if (value instanceof PDFArray) {
      seen.add(value);
      for (let i = 0; i < value.size(); i++) value.set(i, point(value.get(i)));
    } else if (value instanceof PDFStream) {
      point(value.dict);
    }
    return value;
  };
  stand.forEach((_twin, ref) => context.delete(ref));
  for (const [, object] of context.enumerateIndirectObjects()) point(object);
  return stand.size;
}
