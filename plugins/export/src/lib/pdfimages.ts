// Makes the pictures inside a PDF smaller and leaves text and shapes alone. Figma stores a photo at its full size
// even when the frame shows it as a thumbnail, which is most of why its PDFs get so large.
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, decodePDFRawStream, type PDFDocument, type PDFObject } from 'pdf-lib';

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `inner` applied first, then `outer`. */
const times = (inner: Matrix, outer: Matrix): Matrix => [
  inner[0] * outer[0] + inner[1] * outer[2],
  inner[0] * outer[1] + inner[1] * outer[3],
  inner[2] * outer[0] + inner[3] * outer[2],
  inner[2] * outer[1] + inner[3] * outer[3],
  inner[4] * outer[0] + inner[5] * outer[2] + outer[4],
  inner[4] * outer[1] + inner[5] * outer[3] + outer[5],
];

export interface Drawn {
  name: string;
  matrix: Matrix;
}

/** Everything a content stream draws by name, with the matrix it is drawn with. Reads q, Q, cm and Do; skips the rest. */
export function drawnObjects(content: Uint8Array, start: Matrix = IDENTITY): Drawn[] {
  const out: Drawn[] = [];
  const saved: Matrix[] = [];
  let matrix = start;
  let numbers: number[] = [];
  let lastName = '';
  let at = 0;
  const space = (c: number) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
  // ( ) < > [ ] { } / %
  const mark = (c: number) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
  const word = () => {
    const from = at;
    while (at < content.length && !space(content[at]) && !mark(content[at])) at++;
    let text = '';
    for (let i = from; i < at; i++) text += String.fromCharCode(content[i]);
    return text;
  };
  while (at < content.length) {
    const c = content[at];
    if (space(c)) {
      at++;
    } else if (c === 37) {
      while (at < content.length && content[at] !== 10 && content[at] !== 13) at++;
    } else if (c === 40) {
      // A string: brackets nest, and a backslash hides the next byte.
      let depth = 0;
      do {
        if (content[at] === 92) at++;
        else if (content[at] === 40) depth++;
        else if (content[at] === 41) depth--;
        at++;
      } while (depth > 0 && at < content.length);
    } else if (c === 47) {
      at++;
      lastName = word();
    } else if (mark(c)) {
      at++;
    } else {
      const text = word();
      const value = Number(text);
      if (!isNaN(value)) {
        numbers.push(value);
        continue;
      }
      if (text === 'q') saved.push(matrix);
      else if (text === 'Q') matrix = saved.pop() || start;
      else if (text === 'cm' && numbers.length >= 6) matrix = times(numbers.slice(-6) as Matrix, matrix);
      else if (text === 'Do') out.push({ name: lastName, matrix });
      else if (text === 'ID') {
        // A picture written into the stream itself: skip its bytes to the closing EI.
        while (at < content.length && !(space(content[at]) && content[at + 1] === 69 && content[at + 2] === 73 && (at + 3 >= content.length || space(content[at + 3])))) at++;
        at += 3;
      }
      numbers = [];
    }
  }
  return out;
}

function contentBytes(doc: PDFDocument, contents: PDFObject | undefined): Uint8Array {
  const parts: Uint8Array[] = [];
  const add = (value: PDFObject | undefined) => {
    const object = value instanceof PDFRef ? doc.context.lookup(value) : value;
    if (object instanceof PDFRawStream) parts.push(decodePDFRawStream(object).decode());
    else if (object instanceof PDFArray) object.asArray().forEach(add);
  };
  add(contents);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    // Two streams of one page read as if there were a space between them.
    out[at + part.length] = 32;
    at += part.length + 1;
  }
  return out;
}

export interface PlacedImage {
  ref: PDFRef;
  /** The largest size it is shown at on any page, in points. */
  width: number;
  height: number;
}

const FORM_DEPTH = 12;

/** Every picture drawn on the pages, with its largest shown size. Pictures used only in masks or patterns are not listed. */
export function placedImages(doc: PDFDocument): PlacedImage[] {
  const found = new Map<PDFRef, PlacedImage>();
  const visit = (content: Uint8Array, resources: PDFDict | undefined, matrix: Matrix, depth: number) => {
    const xobjects = resources && resources.lookup(PDFName.of('XObject'));
    if (!(xobjects instanceof PDFDict)) return;
    for (const drawn of drawnObjects(content, matrix)) {
      const ref = xobjects.get(PDFName.of(drawn.name));
      const object = xobjects.lookup(PDFName.of(drawn.name));
      if (!(object instanceof PDFRawStream)) continue;
      const kind = object.dict.lookup(PDFName.of('Subtype'));
      const [a, b, c, d] = drawn.matrix;
      if (kind === PDFName.of('Image') && ref instanceof PDFRef) {
        // A picture is drawn into a 1 by 1 square, so the matrix holds its size.
        const width = Math.hypot(a, b);
        const height = Math.hypot(c, d);
        const known = found.get(ref);
        found.set(ref, { ref, width: Math.max(width, known ? known.width : 0), height: Math.max(height, known ? known.height : 0) });
      } else if (kind === PDFName.of('Form') && depth < FORM_DEPTH) {
        const own = object.dict.lookup(PDFName.of('Matrix'));
        const inner = own instanceof PDFArray && own.size() === 6 ? (own.asArray().map((n) => (n instanceof PDFNumber ? n.asNumber() : 0)) as Matrix) : IDENTITY;
        const mine = object.dict.lookup(PDFName.of('Resources'));
        visit(decodePDFRawStream(object).decode(), mine instanceof PDFDict ? mine : resources, times(inner, drawn.matrix), depth + 1);
      }
    }
  };
  for (const page of doc.getPages()) visit(contentBytes(doc, page.node.get(PDFName.of('Contents'))), page.node.Resources(), IDENTITY, 0);
  return Array.from(found.values());
}

export interface ShrinkRequest {
  /** A JPEG file, or width x height x 3 bytes of RGB. */
  kind: 'jpg' | 'rgb';
  bytes: Uint8Array;
  width: number;
  height: number;
  /** Pixels worth keeping. Never more than the picture has. */
  toWidth: number;
  toHeight: number;
}

export interface ShrinkResult {
  pictures: number;
  /** Bytes saved. */
  saved: number;
}

/** Below this many bytes a picture is not worth another pass of JPEG. */
const SMALL = 12000;

function filterOf(stream: PDFRawStream): string {
  const filter = stream.dict.lookup(PDFName.of('Filter'));
  if (filter instanceof PDFArray) return filter.size() === 1 ? String(filter.lookup(0)) : 'several';
  return String(filter);
}

/** True for a mask in which every pixel is solid, which does nothing. */
function solidMask(mask: PDFObject | undefined): boolean {
  if (!(mask instanceof PDFRawStream) || filterOf(mask) !== '/FlateDecode' || mask.dict.has(PDFName.of('DecodeParms')) || mask.dict.has(PDFName.of('Decode'))) return false;
  return decodePDFRawStream(mask)
    .decode()
    .every((v) => v === 255);
}

/**
 * Runs every picture through `encode`, which returns a JPEG of the size asked for, and keeps the new one when it is
 * clearly smaller. `density` is how many pixels a point of the page keeps: 2 is sharp on a retina screen.
 */
export async function shrinkImages(doc: PDFDocument, density: number, encode: (picture: ShrinkRequest) => Promise<Uint8Array | null>, stopped: () => boolean = () => false): Promise<ShrinkResult> {
  const { context } = doc;
  const result: ShrinkResult = { pictures: 0, saved: 0 };
  for (const placed of placedImages(doc)) {
    if (stopped()) break;
    const stream = context.lookup(placed.ref);
    if (!(stream instanceof PDFRawStream)) continue;
    const { dict } = stream;
    const size = (key: string) => {
      const value = dict.lookup(PDFName.of(key));
      return value instanceof PDFNumber ? value.asNumber() : 0;
    };
    const maskRef = dict.get(PDFName.of('SMask'));
    if (solidMask(dict.lookup(PDFName.of('SMask')))) {
      dict.delete(PDFName.of('SMask'));
      if (maskRef instanceof PDFRef) context.delete(maskRef);
    }
    const width = size('Width');
    const height = size('Height');
    const old = stream.contents.length;
    if (old < SMALL || !(width > 0 && height > 0) || size('BitsPerComponent') !== 8 || dict.has(PDFName.of('DecodeParms')) || dict.has(PDFName.of('Decode'))) continue;
    // Three channels only: a grey or CMYK picture would come back with the wrong number of them.
    const space = dict.lookup(PDFName.of('ColorSpace'));
    const profile = space instanceof PDFArray && String(space.lookup(0)) === '/ICCBased' ? space.lookup(1) : undefined;
    const channels = profile instanceof PDFRawStream ? profile.dict.lookup(PDFName.of('N')) : undefined;
    if (space !== PDFName.of('DeviceRGB') && !(channels instanceof PDFNumber && channels.asNumber() === 3)) continue;
    const filter = filterOf(stream);
    const kind = filter === '/DCTDecode' ? 'jpg' : filter === '/FlateDecode' ? 'rgb' : null;
    if (!kind) continue;
    const bytes = kind === 'jpg' ? stream.contents : decodePDFRawStream(stream).decode();
    if (kind === 'rgb' && bytes.length < width * height * 3) continue;

    const k = Math.min(1, Math.max((placed.width * density) / width, (placed.height * density) / height));
    const toWidth = Math.max(1, Math.round(width * k));
    const toHeight = Math.max(1, Math.round(height * k));
    const next = await encode({ kind, bytes, width, height, toWidth, toHeight });
    if (!next || next.length > old * 0.92) continue;
    dict.set(PDFName.of('Width'), PDFNumber.of(toWidth));
    dict.set(PDFName.of('Height'), PDFNumber.of(toHeight));
    dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
    context.assign(placed.ref, PDFRawStream.of(dict, next));
    result.pictures++;
    result.saved += old - next.length;
  }
  return result;
}
