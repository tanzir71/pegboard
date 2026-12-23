// Copies pages from one PDF into another with their accessibility tags. Figma marks every text layer for screen
// readers; pdf-lib's own copyPages drops those marks because they hang off the document, not off the page.
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFObjectCopier, PDFPage, PDFPageLeaf, PDFRef, PDFString, type PDFDocument, type PDFObject } from 'pdf-lib';

const name = (key: string) => PDFName.of(key);

export interface TagCollector {
  /** Appends all pages of `from` and returns how many. */
  addPages(from: PDFDocument): number;
  /** Writes the joined tags. Call once, after the last page. */
  finish(): void;
}

/** The entries of a number tree as pairs, whatever its depth. */
function numberTree(node: PDFDict | undefined, out: Array<[number, PDFObject]> = [], depth = 0): Array<[number, PDFObject]> {
  if (!node || depth > 20) return out;
  const nums = node.lookup(name('Nums'));
  if (nums instanceof PDFArray) {
    for (let i = 0; i + 1 < nums.size(); i += 2) {
      const key = nums.lookup(i);
      if (key instanceof PDFNumber) out.push([key.asNumber(), nums.get(i + 1)]);
    }
  }
  const kids = node.lookup(name('Kids'));
  if (kids instanceof PDFArray) {
    for (let i = 0; i < kids.size(); i++) {
      const kid = kids.lookup(i);
      if (kid instanceof PDFDict) numberTree(kid, out, depth + 1);
    }
  }
  return out;
}

export function collectTags(doc: PDFDocument): TagCollector {
  const { context } = doc;
  const root = context.nextRef();
  const kids: PDFObject[] = [];
  const parents: Array<[number, PDFObject]> = [];
  let nextKey = 0;
  let language = '';

  const shiftKey = (dict: PDFDict, key: string, by: number) => {
    const value = dict.lookup(name(key));
    if (value instanceof PDFNumber) dict.set(name(key), PDFNumber.of(value.asNumber() + by));
  };

  return {
    addPages(from) {
      const copier = PDFObjectCopier.for(from.context, context);
      const base = nextKey;
      const pages = from.getPages();
      for (const page of pages) {
        // Copying the reference, not the page, lets the tags that point at this page find the same copy.
        const ref = copier.copy(page.ref);
        const leaf = context.lookup(ref) as PDFPageLeaf;
        doc.addPage(PDFPage.of(leaf, ref, doc));
        shiftKey(leaf, 'StructParents', base);
        const annotations = leaf.Annots();
        for (let i = 0; annotations && i < annotations.size(); i++) {
          const annotation = annotations.lookup(i);
          if (annotation instanceof PDFDict) shiftKey(annotation, 'StructParent', base);
        }
      }

      const tree = from.catalog.lookup(name('StructTreeRoot'));
      if (!(tree instanceof PDFDict)) return pages.length;
      const top = tree.get(name('K'));
      const topObject = tree.lookup(name('K'));
      const list = topObject instanceof PDFArray ? topObject.asArray() : top ? [top] : [];
      for (const kid of list) {
        const element = from.context.lookup(kid);
        if (!(element instanceof PDFDict)) continue;
        // Following the way up would copy the other file's whole tree a second time.
        element.delete(name('P'));
        const copy = copier.copy(kid);
        const copied = context.lookup(copy) as PDFDict;
        copied.set(name('P'), root);
        kids.push(copy instanceof PDFRef ? copy : context.register(copied));
      }
      const parentTree = tree.lookup(name('ParentTree'));
      let highest = -1;
      for (const [key, value] of numberTree(parentTree instanceof PDFDict ? parentTree : undefined)) {
        parents.push([base + key, copier.copy(value)]);
        highest = Math.max(highest, key);
      }
      const next = tree.lookup(name('ParentTreeNextKey'));
      nextKey = base + Math.max(highest + 1, next instanceof PDFNumber ? next.asNumber() : 0);
      const lang = from.catalog.lookup(name('Lang'));
      if (!language && lang instanceof PDFString) language = lang.decodeText();
      return pages.length;
    },

    finish() {
      if (kids.length === 0) return;
      const nums = context.obj([]);
      parents.sort((a, b) => a[0] - b[0]);
      for (const [key, value] of parents) {
        nums.push(PDFNumber.of(key));
        nums.push(value);
      }
      const parentTree = context.register(context.obj({ Nums: nums }));
      context.assign(root, context.obj({ Type: 'StructTreeRoot', K: kids, ParentTree: parentTree, ParentTreeNextKey: nextKey }));
      doc.catalog.set(name('StructTreeRoot'), root);
      doc.catalog.set(name('MarkInfo'), context.obj({ Marked: true }));
      if (language) doc.catalog.set(name('Lang'), PDFString.of(language));
    },
  };
}
