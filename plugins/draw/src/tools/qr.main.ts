// QR codes, sandbox side: places a generated code on the canvas as one vector inside a frame.
import { finish, paint, svgFrame } from '../canvas';

export const qrHandlers = {
  /** Insert the code. The SVG holds a single path for all modules; the frame's fill is the background. */
  'qr.insert': (p: { svg: string; name: string; size: number; background: string | null }): { size: number } => {
    const frame = svgFrame(p.svg);
    frame.name = p.name;
    frame.resize(Math.max(1, p.size), Math.max(1, p.size));
    frame.fills = p.background ? [paint(p.background)] : [];
    const modules = frame.children[0];
    if (modules) modules.name = 'Modules';
    finish(frame);
    return { size: frame.width };
  },
};
