// A small PDF laid out the way Figma writes one, for tests: the object layout, the tagged text, the links and the
// photo entry follow a file exported from Figma in December 2026. Text is plain operators instead of glyph shapes.
import { PDFDocument, PDFName, PDFRawStream, PDFString, type PDFDict, type PDFRef } from 'pdf-lib';

export interface FixtureLink {
  /** Text of the link's /Contents: the address, or the name of the layer it leads to. */
  contents: string;
  /** Empty for a link to a layer. */
  url: string;
  rect: [number, number, number, number];
}

export interface FixtureOptions {
  width: number;
  height: number;
  text: string;
  links?: FixtureLink[];
  /** Photo bytes, its pixel size and the size it is shown at. */
  photo?: { jpeg: Uint8Array; width: number; height: number; shownWidth: number; shownHeight: number; solidMask?: boolean };
}

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

export async function figmaPdf(options: FixtureOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const { context } = doc;
  const page = doc.addPage([options.width, options.height]);
  const profile = context.register(context.stream(new Uint8Array(3000).map((_, i) => (i * 7) & 255), { N: 3, Alternate: 'DeviceRGB' }));
  const colour = context.register(context.obj(['ICCBased', profile]));
  const xobjects = context.obj({}) as PDFDict;
  let content = `/Span << /MCID 0 >> BDC (${options.text}) Tj EMC\n`;
  const { photo } = options;
  if (photo) {
    const mask = context.register(
      context.flateStream(new Uint8Array(photo.width * photo.height).fill(photo.solidMask === false ? 128 : 255), { Type: 'XObject', Subtype: 'Image', Width: photo.width, Height: photo.height, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }),
    );
    const image = PDFRawStream.of(
      context.obj({ Type: 'XObject', Subtype: 'Image', Width: photo.width, Height: photo.height, BitsPerComponent: 8, ColorSpace: colour, SMask: mask, Filter: ['DCTDecode'] }) as PDFDict,
      photo.jpeg,
    );
    xobjects.set(PDFName.of('X1'), context.register(image));
    content += `q 1 0 0 1 10 20 cm q ${photo.shownWidth} 0 0 ${photo.shownHeight} 0 0 cm /X1 Do Q Q\n`;
  }
  page.node.set(PDFName.of('Contents'), context.register(context.flateStream(ascii(content))));
  page.node.set(PDFName.of('Resources'), context.obj({ XObject: xobjects, ColorSpace: { C1: colour } }));

  const root = context.nextRef();
  const top = context.nextRef();
  const paragraph = context.nextRef();
  const span = context.register(context.obj({ Type: 'StructElem', S: 'Span', ActualText: PDFString.of(options.text), K: [0], P: paragraph, Pg: page.ref }));
  const children: PDFRef[] = [span];
  const nums: Array<number | PDFRef | PDFRef[]> = [];
  const annotations = (options.links || []).map((link, i) => {
    const annotation = context.register(
      context.obj({ Type: 'Annot', Subtype: 'Link', StructParent: i + 1, Contents: PDFString.of(link.contents), BS: { W: 0 }, Rect: link.rect, A: { Type: 'Action', S: 'URI', URI: PDFString.of(link.url) } }),
    );
    const element = context.register(context.obj({ Type: 'StructElem', S: 'Link', K: [i + 1, { Type: 'OBJR', Obj: annotation }], P: paragraph, Pg: page.ref }));
    children.push(element);
    nums.push(i + 1, element);
    return annotation;
  });
  if (annotations.length > 0) page.node.set(PDFName.of('Annots'), context.obj(annotations));
  page.node.set(PDFName.of('StructParents'), context.obj(0));
  context.assign(paragraph, context.obj({ Type: 'StructElem', S: 'P', K: children, P: top, Pg: page.ref }));
  context.assign(top, context.obj({ Type: 'StructElem', S: 'Document', K: [paragraph], P: root }));
  const parentTree = context.register(context.obj({ Type: 'ParentTree', Nums: [0, children, ...nums] as unknown as PDFRef[] }));
  context.assign(root, context.obj({ Type: 'StructTreeRoot', K: [top], ParentTree: parentTree, ParentTreeNextKey: annotations.length + 1 }));
  doc.catalog.set(PDFName.of('StructTreeRoot'), root);
  doc.catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }));
  doc.catalog.set(PDFName.of('Lang'), PDFString.of('en'));
  return doc.save({ useObjectStreams: false });
}
