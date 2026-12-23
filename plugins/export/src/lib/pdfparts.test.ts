import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { addBookmarks, figmaNodeId, linkAddress, shareDuplicates } from './pdfparts';

/** A one-frame file with a "picture" of the given bytes, as Figma would return for one frame. */
async function frame(picture: Uint8Array, width = 100): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([width, 100]);
  const image = doc.context.register(doc.context.stream(picture, { Type: 'XObject', Subtype: 'Image', Width: 10, Height: picture.length / 10 }));
  const font = doc.context.register(doc.context.obj({ Type: 'Font', BaseFont: 'ABCDEF+Inter', File: doc.context.register(doc.context.stream(picture)) }));
  page.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Im1: image }, Font: { F1: font } }));
  page.node.set(
    PDFName.of('Annots'),
    doc.context.obj([doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'URI', URI: PDFString.of('https://example.com') } }))]),
  );
  return doc.save();
}

async function merged(files: Uint8Array[]): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  for (const file of files) {
    const from = await PDFDocument.load(file);
    for (const page of await doc.copyPages(from, from.getPageIndices())) doc.addPage(page);
  }
  return doc;
}

const resource = (doc: PDFDocument, page: number, kind: string, name: string) =>
  ((doc.getPage(page).node.Resources() as PDFDict).lookup(PDFName.of(kind)) as PDFDict).get(PDFName.of(name)) as PDFRef;

describe('shareDuplicates', () => {
  const logo = new Uint8Array(5000).map((_, i) => (i * 31) & 255);
  const other = logo.slice();
  other[4999] ^= 1;

  it('keeps one copy of a picture and font several pages use', async () => {
    const files = [await frame(logo), await frame(logo), await frame(other)];
    const doc = await merged(files);
    const before = (await (await merged(files)).save()).length;
    // The picture, the font and the file in the font, each once.
    expect(await shareDuplicates(doc)).toBe(3);
    expect(resource(doc, 0, 'XObject', 'Im1')).toBe(resource(doc, 1, 'XObject', 'Im1'));
    expect(resource(doc, 0, 'Font', 'F1')).toBe(resource(doc, 1, 'Font', 'F1'));
    expect(resource(doc, 2, 'XObject', 'Im1')).not.toBe(resource(doc, 0, 'XObject', 'Im1'));
    const after = await doc.save();
    expect(before - after.length).toBeGreaterThan(9000);
    const back = await PDFDocument.load(after);
    expect(back.getPageCount()).toBe(3);
    expect(back.context.lookup(resource(back, 1, 'XObject', 'Im1'))).toBeDefined();
  });

  it('leaves equal pages and their links apart', async () => {
    const doc = await merged([await frame(logo), await frame(logo)]);
    await shareDuplicates(doc);
    const [a, b] = doc.getPages().map((p) => p.node.Annots()?.get(0));
    expect(doc.getPage(0).ref).not.toBe(doc.getPage(1).ref);
    expect(a).not.toBe(b);
  });

  it('changes nothing when every object is different', async () => {
    const doc = await merged([await frame(logo), await frame(other, 200)]);
    expect(await shareDuplicates(doc)).toBe(0);
  });
});

describe('addBookmarks', () => {
  async function pages(count: number) {
    const doc = await PDFDocument.create();
    for (let i = 0; i < count; i++) doc.addPage([100, 100]);
    return doc;
  }
  const at = (dict: PDFDict, key: string) => dict.lookup(PDFName.of(key));

  it('writes a linked tree that points at the pages', async () => {
    const doc = await pages(4);
    addBookmarks(doc, [
      { title: 'Größe', page: 0 },
      { title: 'Flow', page: 1, children: [{ title: 'Step 1', page: 1 }, { title: 'Step 2', page: 2 }] },
    ]);
    const back = await PDFDocument.load(await doc.save());
    const root = at(back.catalog, 'Outlines') as PDFDict;
    expect((at(root, 'Count') as PDFNumber).asNumber()).toBe(4);
    const first = at(root, 'First') as PDFDict;
    const second = at(first, 'Next') as PDFDict;
    expect((at(first, 'Title') as PDFHexString).decodeText()).toBe('Größe');
    expect(second).toBe(at(root, 'Last'));
    expect((at(second, 'Count') as PDFNumber).asNumber()).toBe(2);
    const step = at(at(second, 'First') as PDFDict, 'Next') as PDFDict;
    expect((at(step, 'Title') as PDFHexString).decodeText()).toBe('Step 2');
    expect(at(step, 'Parent')).toBe(second);
    expect(String(at(step, 'Dest'))).toContain(back.getPage(2).ref.toString());
  });

  it('skips marks for pages that are not there, and writes nothing for none', async () => {
    const doc = await pages(1);
    addBookmarks(doc, [{ title: 'Gone', page: 3 }]);
    expect(doc.catalog.get(PDFName.of('Outlines'))).toBeUndefined();
  });
});

describe('links', () => {
  it('takes web, mail and phone addresses and nothing else', () => {
    expect(linkAddress(' example.com/a b ')).toBe('https://example.com/a%20b');
    expect(linkAddress('https://exämple.com')).toBe('https://xn--exmple-cua.com/');
    expect(linkAddress('mailto:hi@example.com')).toBe('mailto:hi@example.com');
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'figma://file/1', '', 'later']) expect(linkAddress(bad), bad).toBeNull();
  });

  it('reads the node from an address of a design file', () => {
    expect(figmaNodeId('https://www.figma.com/design/abc/File?node-id=12-34&t=x')).toBe('12:34');
    expect(figmaNodeId('https://www.figma.com/file/abc?type=design&node-id=12%3A34')).toBe('12:34');
    expect(figmaNodeId('https://www.figma.com/pricing')).toBeNull();
    expect(figmaNodeId('https://example.com/?node-id=1-2')).toBeNull();
  });
});
