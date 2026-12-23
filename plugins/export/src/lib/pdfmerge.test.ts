// The whole path from Figma's one-frame files to the joined file.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFString, type PDFPage } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { figmaPdf } from './figmapdf.fixture';
import { startPdf } from './pdf';
import { drawnObjects, placedImages, type ShrinkRequest } from './pdfimages';
import { mm, sheetFor } from './sheet';

const name = (key: string) => PDFName.of(key);
const at = (dict: PDFDict, key: string) => dict.lookup(name(key));
const links = (page: PDFPage): PDFDict[] => {
  const all = page.node.Annots();
  return all ? all.asArray().map((_, i) => all.lookup(i, PDFDict)) : [];
};
const rect = (annotation: PDFDict) => (at(annotation, 'Rect') as PDFArray).asArray().map((n) => Math.round((n as PDFNumber).asNumber() * 100) / 100);
const META = { title: 'Proposal', author: '' };
/** Not a real photo: the tests only look at which bytes end up where. */
const jpeg = (size: number, seed = 1) => new Uint8Array(size).map((_, i) => (i * 31 + seed * 17) & 255);

describe('links between frames', () => {
  async function linked() {
    const first = await figmaPdf({
      width: 300,
      height: 200,
      text: 'Contents',
      links: [
        { contents: 'https://example.com/a', url: 'https://example.com/a', rect: [10, 170, 60, 184] },
        { contents: 'Pricing', url: '', rect: [70, 170, 120, 184] },
        { contents: 'Old draft', url: '', rect: [130, 170, 180, 184] },
        { contents: 'Pricing', url: 'https://www.figma.com/design/k/File?node-id=5-6', rect: [190, 170, 240, 184] },
      ],
    });
    const pdf = await startPdf(META);
    await pdf.add({ kind: 'pdf', bytes: first });
    await pdf.add({ kind: 'pdf', bytes: await figmaPdf({ width: 300, height: 200, text: 'Pricing' }) });
    return pdf;
  }

  it('turns them into page jumps, keeps web links and drops links that lead nowhere', async () => {
    const pdf = await linked();
    const bytes = await pdf.finish({
      links: {
        pages: [{ jumps: [{ name: 'Pricing', page: 1 }, { name: 'Old draft', page: null }], hotspots: [{ x: 20, y: 50, width: 100, height: 40, to: { page: 1 } }] }, null],
        pageOfNode: (id) => (id === '5:6' ? 1 : null),
      },
    });
    const doc = await PDFDocument.load(bytes);
    const target = doc.getPage(1).ref.toString();
    const found = links(doc.getPage(0));
    expect(found.length).toBe(4);
    expect((at(at(found[0], 'A') as PDFDict, 'URI') as PDFString).decodeText()).toBe('https://example.com/a');
    for (const jump of found.slice(1)) {
      expect(String(at(jump, 'Dest'))).toContain(target);
      expect(at(jump, 'A')).toBeUndefined();
    }
    // Hotspots are measured from the frame's top-left corner, a page from its bottom-left.
    expect(rect(found[3])).toEqual([20, 110, 120, 150]);
  });

  it('leaves no link and no address in the file when links are off', async () => {
    const pdf = await linked();
    const bytes = await pdf.finish({ links: 'none' });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPages().map((p) => links(p).length)).toEqual([0, 0]);
    // The tags still know the link objects, so every object of the file is looked at.
    const left = doc.context.enumerateIndirectObjects().map(([, object]) => String(object)).join('\n');
    expect(left).not.toMatch(/example\.com|figma\.com|\/URI/);
  });

  it('empties the links that lead nowhere', async () => {
    const pdf = await linked();
    const doc = await PDFDocument.load(await pdf.finish({ links: { pages: [{ jumps: [{ name: 'Pricing', page: null }, { name: 'Pricing', page: null }], hotspots: [] }, null], pageOfNode: () => null } }));
    const left = doc.context.enumerateIndirectObjects().map(([, object]) => String(object)).join('\n');
    expect(left).toContain('example.com');
    expect(left).not.toContain('figma.com');
  });

  it('moves hotspots along when the frame is fitted on another page size', async () => {
    const pdf = await linked();
    pdf.fit(0, { width: 600, height: 600 });
    const doc = await PDFDocument.load(
      await pdf.finish({ links: { pages: [{ jumps: [], hotspots: [{ x: 0, y: 0, width: 300, height: 200, to: { page: 1 } }] }], pageOfNode: () => null } }),
    );
    const page = doc.getPage(0);
    expect(page.getMediaBox()).toEqual({ x: 0, y: -100, width: 600, height: 600 });
    const found = links(page);
    expect(rect(found[found.length - 1])).toEqual([0, 0, 600, 400]);
    // Figma's own links are scaled with the page.
    expect(rect(found[0])).toEqual([20, 340, 120, 368]);
  });

  it('gives a flattened page the links of the frame', async () => {
    const pdf = await startPdf(META);
    // The smallest JPEG header pdf-lib accepts: it reads the size from the frame marker.
    const picture = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 10, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
    const links1 = [{ contents: 'https://example.com', url: 'https://example.com', rect: [10, 170, 60, 184] as [number, number, number, number] }];
    await pdf.add({ kind: 'jpg', bytes: picture, width: 300, height: 200, linksFrom: await figmaPdf({ width: 300, height: 200, text: 'x', links: links1 }) });
    const doc = await PDFDocument.load(await pdf.finish());
    expect(links(doc.getPage(0)).map(rect)).toEqual([[10, 170, 60, 184]]);
  });
});

describe('screen reader tags', () => {
  it('joins the tags of every frame and keeps them pointing at their own page', async () => {
    const pdf = await startPdf(META);
    const web = [{ contents: 'https://example.com', url: 'https://example.com', rect: [0, 0, 10, 10] as [number, number, number, number] }];
    await pdf.add({ kind: 'pdf', bytes: await figmaPdf({ width: 300, height: 200, text: 'One', links: web }) });
    await pdf.add({ kind: 'pdf', bytes: await figmaPdf({ width: 300, height: 200, text: 'Two', links: web }) });
    const bytes = await pdf.finish();
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    const root = at(doc.catalog, 'StructTreeRoot') as PDFDict;
    const kids = at(root, 'K') as PDFArray;
    expect(kids.size()).toBe(2);
    for (const i of [0, 1]) {
      const document = kids.lookup(i, PDFDict);
      expect(document.lookup(name('P'))).toBe(root);
      const paragraph = (at(document, 'K') as PDFArray).lookup(0, PDFDict);
      const span = (at(paragraph, 'K') as PDFArray).lookup(0, PDFDict);
      expect((at(span, 'ActualText') as PDFString).decodeText()).toBe(i === 0 ? 'One' : 'Two');
      expect(span.get(name('Pg'))).toBe(doc.getPage(i).ref);
      expect((at(doc.getPage(i).node, 'StructParents') as PDFNumber).asNumber()).toBe(i * 2);
      expect((at(links(doc.getPage(i))[0], 'StructParent') as PDFNumber).asNumber()).toBe(i * 2 + 1);
    }
    const nums = at(at(root, 'ParentTree') as PDFDict, 'Nums') as PDFArray;
    expect([0, 2, 4, 6].map((i) => nums.lookup(i, PDFNumber).asNumber())).toEqual([0, 1, 2, 3]);
    expect((at(root, 'ParentTreeNextKey') as PDFNumber).asNumber()).toBe(4);
    expect((at(doc.catalog, 'Lang') as PDFString).decodeText()).toBe('en');
    // The other files' own trees are not dragged along.
    expect(doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && at(o, 'Type') === name('StructTreeRoot')).length).toBe(1);
  });
});

describe('smaller pictures', () => {
  const photo = { width: 2000, height: 1000, shownWidth: 200, shownHeight: 100 };

  it('reads where a picture is drawn, through nested saves and text', () => {
    const content = Uint8Array.from('q 2 0 0 2 5 5 cm (a \\) Do) Tj /P <</MCID 0>> BDC q 10 0 0 20 1 1 cm /X1 Do Q EMC Q /X2 Do', (c) => c.charCodeAt(0));
    expect(drawnObjects(content)).toEqual([
      { name: 'X1', matrix: [20, 0, 0, 40, 7, 7] },
      { name: 'X2', matrix: [1, 0, 0, 1, 0, 0] },
    ]);
  });

  it('asks once for a photo two frames share, at the size it is shown', async () => {
    const pdf = await startPdf(META);
    const bytes = await figmaPdf({ width: 300, height: 200, text: 'x', photo: { ...photo, jpeg: jpeg(60000) } });
    await pdf.add({ kind: 'pdf', bytes });
    await pdf.add({ kind: 'pdf', bytes });
    const asked: ShrinkRequest[] = [];
    const result = await pdf.shrink(2, async (picture) => {
      asked.push(picture);
      return jpeg(9000, 2);
    });
    expect(asked.map((a) => [a.kind, a.width, a.height, a.toWidth, a.toHeight, a.bytes.length])).toEqual([['jpg', 2000, 1000, 400, 200, 60000]]);
    expect(result).toEqual({ pictures: 1, saved: 51000 });
    const out = await pdf.finish();
    expect(out.length).toBeLessThan(16000);
    const doc = await PDFDocument.load(out);
    const [placed] = placedImages(doc);
    const image = doc.context.lookup(placed.ref) as PDFRawStream;
    expect(image.contents).toEqual(jpeg(9000, 2));
    expect((at(image.dict, 'Width') as PDFNumber).asNumber()).toBe(400);
    // A mask that is solid everywhere is gone.
    expect(at(image.dict, 'SMask')).toBeUndefined();
  });

  it('keeps the old picture when the new one is hardly smaller, and a mask that does something', async () => {
    const pdf = await startPdf(META);
    await pdf.add({ kind: 'pdf', bytes: await figmaPdf({ width: 300, height: 200, text: 'x', photo: { ...photo, jpeg: jpeg(60000), solidMask: false } }) });
    expect(await pdf.shrink(2, async () => jpeg(58000))).toEqual({ pictures: 0, saved: 0 });
    const doc = await PDFDocument.load(await pdf.finish());
    const image = doc.context.lookup(placedImages(doc)[0].ref) as PDFRawStream;
    expect(image.contents.length).toBe(60000);
    expect(at(image.dict, 'SMask')).toBeDefined();
  });

  it('never asks for more pixels than the photo has', async () => {
    const pdf = await startPdf(META);
    await pdf.add({ kind: 'pdf', bytes: await figmaPdf({ width: 3000, height: 2000, text: 'x', photo: { ...photo, shownWidth: 3000, shownHeight: 1500, jpeg: jpeg(60000) } }) });
    let size = 0;
    await pdf.shrink(2, async (picture) => {
      size = picture.toWidth;
      return null;
    });
    expect(size).toBe(2000);
  });
});

describe('page sizes and print', () => {
  it('turns paper to suit the frame', () => {
    const first = { width: 100, height: 100 };
    expect(sheetFor('a4', { width: 1440, height: 900 }, first)).toEqual({ width: 841.89, height: 595.28 });
    expect(sheetFor('a4', { width: 375, height: 812 }, first)).toEqual({ width: 595.28, height: 841.89 });
    expect(sheetFor('first', { width: 5, height: 5 }, first)).toBe(first);
  });

  it('keeps the content in place and puts the cut inside the media', async () => {
    const pdf = await startPdf(META);
    await pdf.add({ kind: 'pdf', bytes: await figmaPdf({ width: 300, height: 200, text: 'x' }) });
    await pdf.add({ kind: 'pdf', bytes: await figmaPdf({ width: 300, height: 200, text: 'x' }) });
    await pdf.print(0, { bleed: mm(3), included: false, marks: true });
    await pdf.print(1, { bleed: 10, included: true, marks: false });
    const doc = await PDFDocument.load(await pdf.finish());
    const [outside, inside] = doc.getPages();
    expect(outside.getTrimBox()).toEqual({ x: 0, y: 0, width: 300, height: 200 });
    expect(outside.getBleedBox().x).toBeCloseTo(-8.504, 3);
    expect(outside.getMediaBox().x).toBeCloseTo(-29.504, 3);
    expect(inside.getTrimBox()).toEqual({ x: 10, y: 10, width: 280, height: 180 });
    expect(inside.getMediaBox()).toEqual({ x: 0, y: 0, width: 300, height: 200 });
    await expect(pdf.print(0, { bleed: 400, included: true, marks: false })).rejects.toThrow('wider than the frame');
  });

  it('locks the joined file with a password', async () => {
    const pdf = await startPdf(META);
    await pdf.add({ kind: 'pdf', bytes: await figmaPdf({ width: 300, height: 200, text: 'x' }) });
    await expect(PDFDocument.load(await pdf.finish({ password: 'letmein', bookmarks: [{ title: 'Cover', page: 0 }] }))).rejects.toThrow('encrypted');
  });
});
