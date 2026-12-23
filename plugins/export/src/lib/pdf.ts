// Builds one PDF from many frames with pdf-lib. A page is either a PDF exported by Figma (copied as it is, so
// vectors stay vectors) or a JPEG drawn across a page of the frame's size.
import { PDFDocument, type PDFPage } from 'pdf-lib';
import { protectPdf } from './pdfcrypt';
import { shrinkImages, type ShrinkRequest, type ShrinkResult } from './pdfimages';
import { addBookmarks, addLinks, copyLinks, dropLinks, fixFrameLinks, shareDuplicates, type Bookmark, type FrameSpot, type Jump, type PageLink } from './pdfparts';
import { collectTags } from './pdftags';
import { addPrintMarks, embedEdges, fitPage, type BleedEdges, type PrintMarks, type Size } from './sheet';

/** Full quality as Figma writes it, the same with smaller pictures, or every page flattened to one picture. */
export type PdfMode = 'vector' | 'smaller' | 'flat';

export type PdfPageSource =
  /** A PDF file exported from one frame. All of its pages are copied. */
  | { kind: 'pdf'; bytes: Uint8Array }
  /** A JPEG placed edge to edge on a page of `width` by `height` points. `linksFrom` is a PDF of the same frame. */
  | { kind: 'jpg'; bytes: Uint8Array; width: number; height: number; linksFrom?: Uint8Array };

export interface PdfMeta {
  title: string;
  author: string;
}

export const PRODUCER = 'Pegboard Export';

/** What the design knows about one page's links and Figma's own PDF does not. */
export interface PageLinks {
  /** Links from text to other frames, in reading order. */
  jumps: ReadonlyArray<Jump>;
  /** Prototype hotspots. Figma leaves these out of its PDFs. */
  hotspots: ReadonlyArray<PageLink>;
}

export interface PdfFinish {
  bookmarks?: ReadonlyArray<Bookmark>;
  /** One entry a page. 'none' takes every link out, web links too. Leave out to remove no link and add none. */
  links?: { pages: ReadonlyArray<PageLinks | null>; pageOfNode: (id: string) => number | null } | 'none';
  password?: string;
}

export interface PdfBuilder {
  /** Adds the source and returns how many pages it added. */
  add(source: PdfPageSource): Promise<number>;
  pageCount(): number;
  /** Width and height in points of every page so far. */
  pageSizes(): Array<{ width: number; height: number }>;
  /** Fits a page's content onto a sheet of another size. */
  fit(page: number, sheet: Size): void;
  /** Adds bleed and crop marks. `edges` are JPEGs of the mirrored edges, for frames that stop at the cut. */
  print(page: number, marks: PrintMarks, edges?: Record<keyof BleedEdges, Uint8Array>): Promise<void>;
  /** Makes the pictures in the file smaller. `density` is the pixels kept for each point of the page. */
  shrink(density: number, encode: (picture: ShrinkRequest) => Promise<Uint8Array | null>, stopped?: () => boolean): Promise<ShrinkResult>;
  finish(options?: PdfFinish): Promise<Uint8Array>;
}

// pdf-lib reads JPEG headers from the start of the underlying buffer, so hand it bytes that own their buffer.
const own = (bytes: Uint8Array): Uint8Array => (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice());

async function read(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(own(bytes), { updateMetadata: false });
  } catch (_err) {
    throw new Error('Figma returned a PDF that could not be read.');
  }
}

export async function startPdf(meta: PdfMeta): Promise<PdfBuilder> {
  const doc = await PDFDocument.create();
  const title = meta.title.trim();
  const author = meta.author.trim();
  if (title) doc.setTitle(title, { showInWindowTitleBar: true });
  if (author) doc.setAuthor(author);
  doc.setCreator(PRODUCER);
  doc.setProducer(PRODUCER);
  const tags = collectTags(doc);
  const pageAt = (index: number): PDFPage => doc.getPages()[index];
  const spots: FrameSpot[] = [];
  /** Remembers where the frames of the pages added last sit, before anything is scaled. */
  const noteSpots = () => {
    for (const page of doc.getPages().slice(spots.length)) {
      const box = page.getMediaBox();
      spots.push({ left: box.x, top: box.y + box.height, scale: 1 });
    }
  };

  return {
    async add(source) {
      if (source.kind === 'pdf') {
        const count = tags.addPages(await read(source.bytes));
        noteSpots();
        return count;
      }
      if (!(source.width > 0) || !(source.height > 0)) throw new Error('A page needs a width and a height.');
      const image = await doc.embedJpg(own(source.bytes));
      const page = doc.addPage([source.width, source.height]);
      page.drawImage(image, { x: 0, y: 0, width: source.width, height: source.height });
      if (source.linksFrom) copyLinks(doc, page, (await read(source.linksFrom)).getPage(0));
      noteSpots();
      return 1;
    },
    pageCount: () => doc.getPageCount(),
    pageSizes: () => doc.getPages().map((p) => p.getSize()),
    fit(page, sheet) {
      const k = fitPage(pageAt(page), sheet);
      const spot = spots[page];
      spots[page] = { left: spot.left * k, top: spot.top * k, scale: spot.scale * k };
    },
    async print(page, marks, edges) {
      addPrintMarks(pageAt(page), marks, edges ? await embedEdges(doc, edges) : undefined);
    },
    async shrink(density, encode, stopped) {
      // One copy of each picture first, so a logo on forty pages is encoded once.
      await shareDuplicates(doc);
      return shrinkImages(doc, density, encode, stopped);
    },
    async finish(options = {}) {
      const { links } = options;
      if (links === 'none') {
        for (const page of doc.getPages()) dropLinks(doc, page);
      } else if (links) {
        doc.getPages().forEach((page, i) => {
          const own = links.pages[i];
          fixFrameLinks(doc, page, own ? own.jumps : [], links.pageOfNode);
          if (own) addLinks(doc, page, spots[i], own.hotspots);
        });
      }
      tags.finish();
      if (options.bookmarks) addBookmarks(doc, options.bookmarks);
      await shareDuplicates(doc);
      if (options.password) {
        await protectPdf(doc, options.password);
        return doc.save({ useObjectStreams: false });
      }
      return doc.save();
    },
  };
}

/** All sources into one file, in order. `onPage` is called after each source with how many are done. */
export async function buildPdf(sources: ReadonlyArray<PdfPageSource>, meta: PdfMeta, onPage?: (done: number) => void): Promise<Uint8Array> {
  const builder = await startPdf(meta);
  let done = 0;
  for (const source of sources) {
    await builder.add(source);
    done++;
    if (onPage) onPage(done);
  }
  return builder.finish();
}
