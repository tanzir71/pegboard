// Blobs and waves, sandbox side: places a generated shape on the canvas as plain vectors, and reads a picture from the
// selection to fill a blob with.
import { finish, paint, svgFrame, unwrap } from '../canvas';

export interface PictureToFill {
  /** A picture that is in the file already. */
  hash: string;
  /** A dropped picture, when there is no hash. */
  bytes: Uint8Array | null;
}

export interface FoundPicture {
  hash: string;
  name: string;
  w: number;
  h: number;
  bytes: Uint8Array;
}

function pictureHash(node: SceneNode): string {
  if (!('fills' in node) || node.fills === figma.mixed) return '';
  // The top picture of the stack is the one you see.
  for (const p of node.fills.slice().reverse()) if (p.type === 'IMAGE' && p.visible !== false && p.imageHash) return p.imageHash;
  return '';
}

/** How many layers inside a selected frame are looked at before giving up. */
const LOOK = 2000;

export const blobsHandlers = {
  /**
   * Insert the shape the panel generated. One path becomes one vector; layered shapes become a group of vectors.
   * `frame` keeps them in a frame of the drawing's size instead, which clips what runs over the edge.
   */
  'blobs.insert': (p: { svg: string; name: string; frame?: { background: string | null } | null; picture?: PictureToFill | null }): { layers: number } => {
    const frame = svgFrame(p.svg);
    const layers = frame.children.length;
    if (p.picture) {
      const hash = p.picture.hash || (p.picture.bytes ? figma.createImage(p.picture.bytes).hash : '');
      if (hash) for (const child of frame.children) if ('fills' in child) child.fills = [{ type: 'IMAGE', imageHash: hash, scaleMode: 'FILL' }];
    }
    if (p.frame) {
      frame.name = p.name;
      frame.fills = p.frame.background ? [paint(p.frame.background)] : [];
      frame.clipsContent = true;
      finish(frame);
    } else finish(unwrap(frame, p.name));
    return { layers };
  },

  /** The picture in the selected layer's fill, or the first one inside it. */
  'blobs.picture': async (): Promise<FoundPicture> => {
    const [selected] = figma.currentPage.selection;
    if (!selected) throw new Error('Select a layer with an image fill first.');
    const queue: SceneNode[] = [selected];
    for (let i = 0; i < queue.length && i < LOOK; i++) {
      const node = queue[i];
      const hash = pictureHash(node);
      const image = hash ? figma.getImageByHash(hash) : null;
      if (image) {
        const [bytes, size] = [await image.getBytesAsync(), await image.getSizeAsync()];
        return { hash, name: node.name, w: size.width, h: size.height, bytes };
      }
      if ('children' in node) for (const child of node.children) queue.push(child);
    }
    throw new Error(`There is no image fill in ${selected.name}.`);
  },
};
