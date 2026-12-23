// QR codes, sandbox side: places generated codes on the canvas as vectors inside a frame, one at a time or as a sheet
// with one code per row of a list, and reads the selected layer for use as a logo.
import { copyOf, finish, leaning, paint, svgFrame } from '../canvas';
import { spread, type Matrix2 } from '../lib/iso';

/** Where the logo goes in a code, in px, and where to take it from. */
export interface LogoToPlace {
  /** The layer to copy. '' for a picture that was dropped on the panel. */
  id: string;
  bytes: Uint8Array;
  x: number;
  y: number;
  w: number;
  h: number;
}

const UPRIGHT: Matrix2 = [
  [1, 0],
  [0, 1],
];

export interface LogoLayer {
  id: string;
  name: string;
  w: number;
  h: number;
  bytes: Uint8Array;
}

export interface QrSheetItem {
  name: string;
  svg: string;
  parts: string[];
  /** The logo's place, which depends on how many modules this code has. */
  logo: { x: number; y: number; w: number; h: number } | null;
}

function codeFrame(p: { svg: string; name: string; size: number; background: string | null; parts?: string[] }): FrameNode {
  const frame = svgFrame(p.svg);
  frame.name = p.name;
  frame.resize(Math.max(1, p.size), Math.max(1, p.size));
  frame.fills = p.background ? [paint(p.background)] : [];
  const parts = p.parts || ['Modules'];
  frame.children.forEach((child, i) => {
    if (parts[i]) child.name = parts[i];
  });
  return frame;
}

/** The logo as a copy of the layer it comes from, so a vector logo stays a vector. A layer that cannot be copied is placed as a picture. */
async function placeLogo(frame: FrameNode, logo: LogoToPlace): Promise<void> {
  const source = logo.id ? await figma.getNodeByIdAsync(logo.id) : null;
  const copy = source && !source.removed ? copyOf(source) : null;
  if (copy) {
    // A turned or mirrored logo stays that way, so its room is the box around it.
    const lean = leaning(source as SceneNode) || UPRIGHT;
    frame.appendChild(copy);
    const before = spread(lean, copy.width, copy.height);
    copy.rescale(Math.max(0.01, Math.min(logo.w / before.w, logo.h / before.h)));
    const box = spread(lean, copy.width, copy.height);
    copy.relativeTransform = [
      [lean[0][0], lean[0][1], logo.x + (logo.w - box.w) / 2 - box.x],
      [lean[1][0], lean[1][1], logo.y + (logo.h - box.h) / 2 - box.y],
    ];
    copy.name = 'Logo';
    return;
  }
  const rect = figma.createRectangle();
  rect.name = 'Logo';
  frame.appendChild(rect);
  rect.resize(Math.max(0.01, logo.w), Math.max(0.01, logo.h));
  rect.x = logo.x;
  rect.y = logo.y;
  rect.fills = [{ type: 'IMAGE', imageHash: figma.createImage(logo.bytes).hash, scaleMode: 'FIT' }];
}

export const qrHandlers = {
  /** Insert the code. The SVG holds one path per part; the frame's fill is the background. */
  'qr.insert': async (p: { svg: string; name: string; size: number; background: string | null; parts?: string[]; logo?: LogoToPlace | null }): Promise<{ size: number }> => {
    const frame = codeFrame(p);
    if (p.logo) await placeLogo(frame, p.logo);
    finish(frame);
    return { size: frame.width };
  },

  /** The selected layer as a picture, for the preview and as a stand-in should the layer be gone later. */
  'qr.logo': async (): Promise<LogoLayer> => {
    const node = figma.currentPage.selection[0];
    if (!node) throw new Error('Select the layer to use as the logo first.');
    // The picture of a turned layer is as large as the box around it.
    const { w, h } = spread(leaning(node) || UPRIGHT, node.width, node.height);
    const constraint = w >= h ? ({ type: 'WIDTH', value: 256 } as const) : ({ type: 'HEIGHT', value: 256 } as const);
    const bytes = await node.exportAsync({ format: 'PNG', constraint, useAbsoluteBounds: true });
    return { id: node.id, name: node.name, w, h, bytes };
  },

  /**
   * Add codes to a sheet: a frame with one code per row of a list, in columns. A long list comes in several calls that
   * pass on the sheet's id. The last call places the sheet and closes the undo step.
   */
  'qr.sheet': async (p: {
    sheet: string;
    items: QrSheetItem[];
    /** How many codes are on the sheet already. */
    from: number;
    columns: number;
    size: number;
    background: string | null;
    names: boolean;
    logo: { id: string; bytes: Uint8Array } | null;
    last: boolean;
  }): Promise<{ sheet: string }> => {
    let sheet: FrameNode;
    const existing = p.sheet ? await figma.getNodeByIdAsync(p.sheet) : null;
    if (existing && !existing.removed && existing.type === 'FRAME') sheet = existing;
    else if (p.sheet) throw new Error('The sheet was removed while it was being filled.');
    else {
      sheet = figma.createFrame();
      sheet.name = 'QR codes';
      sheet.fills = [];
      sheet.clipsContent = false;
    }
    try {
      const gap = Math.round(p.size / 6);
      const fontSize = Math.max(10, Math.round(p.size / 16));
      const line = p.names ? Math.round(fontSize * 2) : 0;
      const font = { family: 'Inter', style: 'Medium' };
      if (p.names) await figma.loadFontAsync(font);
      for (let i = 0; i < p.items.length; i++) {
        const item = p.items[i];
        const at = p.from + i;
        const x = (at % p.columns) * (p.size + gap);
        const y = Math.floor(at / p.columns) * (p.size + line + gap);
        const code = codeFrame({ svg: item.svg, name: item.name, size: p.size, background: p.background, parts: item.parts });
        sheet.appendChild(code);
        code.x = x;
        code.y = y;
        if (item.logo && p.logo) await placeLogo(code, { id: p.logo.id, bytes: p.logo.bytes, x: item.logo.x, y: item.logo.y, w: item.logo.w, h: item.logo.h });
        if (!p.names) continue;
        const text = figma.createText();
        sheet.appendChild(text);
        text.fontName = font;
        text.fontSize = fontSize;
        text.characters = item.name;
        text.textAlignHorizontal = 'CENTER';
        text.textAutoResize = 'NONE';
        text.textTruncation = 'ENDING';
        text.resize(p.size, Math.round(fontSize * 1.4));
        text.x = x;
        text.y = y + p.size + Math.round(fontSize * 0.5);
      }
      const total = p.from + p.items.length;
      sheet.resize(Math.min(total, p.columns) * (p.size + gap) - gap, Math.ceil(total / p.columns) * (p.size + line + gap) - gap);
    } catch (err) {
      // Half a sheet is of no use, so leave the page as it was.
      if (!sheet.removed) sheet.remove();
      throw err;
    }
    if (p.last) finish(sheet);
    return { sheet: sheet.id };
  },
};
