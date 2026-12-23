// Blobs and waves, sandbox side: places a generated shape on the canvas as plain vectors.
import { finish, svgFrame, unwrap } from '../canvas';

export const blobsHandlers = {
  /** Insert the shape the panel generated. One path becomes one vector; layered shapes become a group of vectors. */
  'blobs.insert': (p: { svg: string; name: string }): { layers: number } => {
    const frame = svgFrame(p.svg);
    const layers = frame.children.length;
    finish(unwrap(frame, p.name));
    return { layers };
  },
};
