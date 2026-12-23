import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { sniff } from './image';
import { PRODUCER, buildPdf, pdfFileName, startPdf } from './pdf';

/** A one-page PDF like the one Figma returns for a frame. */
async function framePdf(width: number, height: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([width, height]);
  page.drawRectangle({ x: 10, y: 10, width: width - 20, height: height - 20 });
  return doc.save();
}

/**
 * The smallest file a JPEG reader accepts for its header: start marker, a quantisation table segment,
 * a baseline frame header with the size and three components, and the end marker. pdf-lib embeds JPEG data as it
 * is and only reads this header.
 */
function jpegHeader(width: number, height: number): Uint8Array {
  const dqt = [0xff, 0xdb, 0x00, 0x43, 0x00, ...new Array<number>(64).fill(1)];
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0];
  return new Uint8Array([0xff, 0xd8, ...dqt, ...sof, 0xff, 0xd9]);
}

describe('startPdf', () => {
  it('copies exported PDFs page by page and keeps their sizes', async () => {
    const pdf = await startPdf({ title: 'Deck', author: 'Ada' });
    expect(await pdf.add({ kind: 'pdf', bytes: await framePdf(1920, 1080) })).toBe(1);
    expect(await pdf.add({ kind: 'pdf', bytes: await framePdf(390, 844) })).toBe(1);
    expect(pdf.pageCount()).toBe(2);
    const out = await pdf.finish();
    expect(sniff(out)).toBe('pdf');
    const back = await PDFDocument.load(out);
    expect(back.getPageCount()).toBe(2);
    expect(back.getPage(0).getSize()).toEqual({ width: 1920, height: 1080 });
    expect(back.getPage(1).getSize()).toEqual({ width: 390, height: 844 });
  });

  it('writes the title, author and producer', async () => {
    const out = await buildPdf([{ kind: 'pdf', bytes: await framePdf(100, 100) }], { title: '  Q3 review ', author: 'Design team' });
    const back = await PDFDocument.load(out, { updateMetadata: false });
    expect(back.getTitle()).toBe('Q3 review');
    expect(back.getAuthor()).toBe('Design team');
    expect(back.getProducer()).toBe(PRODUCER);
    expect(back.getCreator()).toBe(PRODUCER);
  });

  it('leaves title and author out when they are empty', async () => {
    const out = await buildPdf([{ kind: 'pdf', bytes: await framePdf(100, 100) }], { title: '', author: ' ' });
    const back = await PDFDocument.load(out, { updateMetadata: false });
    expect(back.getTitle()).toBeUndefined();
    expect(back.getAuthor()).toBeUndefined();
  });

  it('places a JPEG edge to edge on a page of the frame size in points', async () => {
    const jpg = jpegHeader(2880, 1800);
    const pdf = await startPdf({ title: '', author: '' });
    await pdf.add({ kind: 'jpg', bytes: jpg, width: 1440, height: 900 });
    expect(pdf.pageSizes()).toEqual([{ width: 1440, height: 900 }]);
    const out = await pdf.finish();
    const back = await PDFDocument.load(out);
    expect(back.getPage(0).getSize()).toEqual({ width: 1440, height: 900 });

    // The image is stored once, as JPEG (DCTDecode), at its pixel size, with the bytes untouched.
    const images = back.context
      .enumerateIndirectObjects()
      .map(([, obj]) => obj)
      .filter((obj): obj is PDFRawStream => obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'));
    expect(images).toHaveLength(1);
    expect(images[0].dict.get(PDFName.of('Filter'))).toBe(PDFName.of('DCTDecode'));
    expect(String(images[0].dict.get(PDFName.of('Width')))).toBe('2880');
    expect(String(images[0].dict.get(PDFName.of('Height')))).toBe('1800');
    expect(String(images[0].dict.get(PDFName.of('ColorSpace')))).toBe('/DeviceRGB');
    expect(Array.from(images[0].contents)).toEqual(Array.from(jpg));
  });

  it('reads a JPEG that sits inside a larger buffer', async () => {
    const jpg = jpegHeader(64, 32);
    const padded = new Uint8Array(jpg.length + 10);
    padded.set(jpg, 5);
    const pdf = await startPdf({ title: '', author: '' });
    expect(await pdf.add({ kind: 'jpg', bytes: padded.subarray(5, 5 + jpg.length), width: 64, height: 32 })).toBe(1);
  });

  it('mixes both kinds and reports progress', async () => {
    const seen: number[] = [];
    const out = await buildPdf(
      [
        { kind: 'pdf', bytes: await framePdf(800, 600) },
        { kind: 'jpg', bytes: jpegHeader(800, 600), width: 800, height: 600 },
        { kind: 'pdf', bytes: await framePdf(800, 600) },
      ],
      { title: 'Mixed', author: '' },
      (done) => seen.push(done),
    );
    expect(seen).toEqual([1, 2, 3]);
    expect((await PDFDocument.load(out)).getPageCount()).toBe(3);
  });

  it('explains bad input', async () => {
    const pdf = await startPdf({ title: '', author: '' });
    await expect(pdf.add({ kind: 'pdf', bytes: new Uint8Array([1, 2, 3]) })).rejects.toThrow('Figma returned a PDF that could not be read.');
    await expect(pdf.add({ kind: 'jpg', bytes: jpegHeader(10, 10), width: 0, height: 10 })).rejects.toThrow('A page needs a width and a height.');
  });
});

describe('pdfFileName', () => {
  it('uses the title, then the first frame, then a default', () => {
    expect(pdfFileName('Q3 review', '01 Cover')).toBe('Q3 review.pdf');
    expect(pdfFileName('  ', '01 Cover')).toBe('01 Cover.pdf');
    expect(pdfFileName('', '')).toBe('frames.pdf');
  });
  it('removes characters a file name cannot hold', () => {
    expect(pdfFileName('Deck: v2 / final?', '')).toBe('Deck- v2 - final.pdf');
  });
});
