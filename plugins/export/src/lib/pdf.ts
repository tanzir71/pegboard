// Builds one PDF from many frames with pdf-lib. A page is either a PDF exported by Figma (copied as it is, so
// vectors stay vectors) or a JPEG drawn across a page of the frame's size.
import { PDFDocument } from 'pdf-lib';
import { fileBase } from './paths';

export type PdfMode = 'vector' | 'compact';

export type PdfPageSource =
  /** A PDF file exported from one frame. All of its pages are copied. */
  | { kind: 'pdf'; bytes: Uint8Array }
  /** A JPEG placed edge to edge on a page of `width` by `height` points. */
  | { kind: 'jpg'; bytes: Uint8Array; width: number; height: number };

export interface PdfMeta {
  title: string;
  author: string;
}

export const PRODUCER = 'Pegboard Export';

export interface PdfBuilder {
  /** Adds the source and returns how many pages it added. */
  add(source: PdfPageSource): Promise<number>;
  pageCount(): number;
  /** Width and height in points of every page so far. */
  pageSizes(): Array<{ width: number; height: number }>;
  finish(): Promise<Uint8Array>;
}

// pdf-lib reads JPEG headers from the start of the underlying buffer, so hand it bytes that own their buffer.
const own = (bytes: Uint8Array): Uint8Array => (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice());

export async function startPdf(meta: PdfMeta): Promise<PdfBuilder> {
  const doc = await PDFDocument.create();
  const title = meta.title.trim();
  const author = meta.author.trim();
  if (title) doc.setTitle(title);
  if (author) doc.setAuthor(author);
  doc.setCreator(PRODUCER);
  doc.setProducer(PRODUCER);

  return {
    async add(source) {
      if (source.kind === 'pdf') {
        let from: PDFDocument;
        try {
          from = await PDFDocument.load(own(source.bytes));
        } catch (_err) {
          throw new Error('Figma returned a PDF that could not be read.');
        }
        const pages = await doc.copyPages(from, from.getPageIndices());
        for (const page of pages) doc.addPage(page);
        return pages.length;
      }
      if (!(source.width > 0) || !(source.height > 0)) throw new Error('A page needs a width and a height.');
      const image = await doc.embedJpg(own(source.bytes));
      const page = doc.addPage([source.width, source.height]);
      page.drawImage(image, { x: 0, y: 0, width: source.width, height: source.height });
      return 1;
    },
    pageCount: () => doc.getPageCount(),
    pageSizes: () => doc.getPages().map((p) => p.getSize()),
    finish: () => doc.save(),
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

/** The name of the saved file: the title when there is one, otherwise the first frame's name. */
export function pdfFileName(title: string, firstFrame: string): string {
  return `${fileBase(title, firstFrame, 'frames')}.pdf`;
}
