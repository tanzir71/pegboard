// Email, sandbox side: reads the selected frame, exports the layers the email needs as pictures, keeps what was
// typed for it on the frame, and puts ready-made blocks on the canvas. The HTML is written in the UI by lib/email.ts.
import { emit, focusNodes, insideInstance, pause, placeOnPage } from '@ofp/sandbox';
import { exportScale } from '../lib/email';
import { layersIn, moveSettings, parseEmailSettings, type EmailSettings } from '../lib/emailSettings';
import { drawEmail } from '../lib/emailBlocks';
import type { Snapshot } from '../lib/snapshot';
import { buildBoxes } from './build.main';
import { findIn, hasPicture } from './find.main';
import { snapshotNode } from './snapshot.main';

const FRAMES = ['FRAME', 'COMPONENT', 'INSTANCE'];
const MAX_IMAGES = 150;
/** On an email frame: its links, descriptions and preview line. */
const SETTINGS_KEY = 'email';
/** On each layer the settings speak of: its own id. A duplicate has new ids, and finds the old one here. */
const LAYER_KEY = 'email-layer';

export interface EmailRead {
  /** Null when nothing usable is selected; `reason` then says why. */
  snapshot: Snapshot | null;
  reason: string;
  /** How many layers are selected. Only the first is read. */
  selected: number;
  /** What was typed for this frame before. */
  settings?: EmailSettings;
  /** Name of the email that new blocks would be added to, when the selection is in one. */
  target?: string;
}

export interface EmailExportFile {
  id: string;
  /** PNG bytes. */
  bytes: Uint8Array;
  /** The scale it was exported at: 2, or less for very large layers. */
  scale: number;
}

export interface EmailExport {
  files: EmailExportFile[];
  /** Ids of layers that are gone or could not be exported. */
  failed: string[];
}

/** The email the selection is in, and the section of it that holds the selection. */
function emailAround(node: SceneNode | undefined): { frame: FrameNode; section: SceneNode | null } | null {
  if (!node || insideInstance(node)) return null;
  let section: SceneNode | null = null;
  let current: SceneNode = node;
  while (current.parent && current.parent.type !== 'PAGE' && current.parent.type !== 'SECTION') {
    section = current;
    current = current.parent as SceneNode;
  }
  if (current.type !== 'FRAME' || current.layoutMode !== 'VERTICAL' || current.width < 320 || current.width > 720) return null;
  return { frame: current, section };
}

/** What was typed for a frame. In a duplicated email it moves over to the layers of the copy. */
async function readSettings(frame: SceneNode): Promise<EmailSettings> {
  const settings = parseEmailSettings(frame.getPluginData(SETTINGS_KEY));
  if (!('children' in frame)) return settings;
  const away: string[] = [];
  for (const id of layersIn(settings)) {
    let node: BaseNode | null = await figma.getNodeByIdAsync(id);
    while (node && node !== frame && node.id !== frame.id) node = node.parent;
    if (!node) away.push(id);
  }
  if (away.length === 0) return settings;
  const ids: Record<string, string> = {};
  for (const node of [frame as SceneNode].concat(findIn(frame, { pluginData: { keys: [LAYER_KEY] } }))) {
    const was = node.getPluginData(LAYER_KEY);
    if (away.indexOf(was) !== -1 && !ids[was]) ids[was] = node.id;
  }
  return moveSettings(settings, ids);
}

export const emailHandlers = {
  /** The first selected frame and everything visible inside it. Called on open and on every selection change. */
  'email.read': async (): Promise<EmailRead> => {
    const selection = figma.currentPage.selection;
    const node = selection[0];
    if (!node) return { snapshot: null, reason: '', selected: 0 };
    const around = emailAround(node);
    const target = around ? around.frame.name : undefined;
    if (FRAMES.indexOf(node.type) === -1) return { snapshot: null, reason: 'Select a frame, component or instance to turn into an email.', selected: selection.length, target };
    return { snapshot: await snapshotNode(node), reason: '', selected: selection.length, settings: await readSettings(node), target };
  },

  /** Keep the links, descriptions and preview line on the frame, so they are there next time and for everyone in the file. */
  'email.save': async (params: { id: string; settings: EmailSettings }): Promise<{ saved: boolean }> => {
    const node = await figma.getNodeByIdAsync(params.id);
    if (!node || node.removed || node.type === 'DOCUMENT' || node.type === 'PAGE') return { saved: false };
    node.setPluginData(SETTINGS_KEY, JSON.stringify(params.settings));
    for (const id of layersIn(params.settings)) {
      const layer = await figma.getNodeByIdAsync(id);
      if (!layer || layer.removed || layer.getPluginData(LAYER_KEY) === id) continue;
      try {
        layer.setPluginData(LAYER_KEY, id);
      } catch (_e) {
        // The link still works here. Only a duplicate of the email would lose it.
      }
    }
    return { saved: true };
  },

  /** PNG at 2x for each layer id. Emits `email.progress` with { done, total } as it goes. */
  'email.export': async (params: { ids: string[] }): Promise<EmailExport> => {
    const ids = params.ids.filter((id, i) => params.ids.indexOf(id) === i);
    if (ids.length > MAX_IMAGES) throw new Error(`This frame needs ${ids.length} images. Flatten or simplify some layers so it needs ${MAX_IMAGES} or fewer.`);
    const files: EmailExportFile[] = [];
    const failed: string[] = [];
    for (let i = 0; i < ids.length; i++) {
      const node = await figma.getNodeByIdAsync(ids[i]);
      if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT' || !hasPicture(node as SceneNode)) {
        failed.push(ids[i]);
      } else {
        const scene = node as SceneNode;
        const scale = exportScale(scene.width, scene.height);
        try {
          // The HTML gives the picture the layer's own size, so leave out shadows and strokes that reach past it.
          const bytes = await scene.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale }, useAbsoluteBounds: true });
          files.push({ id: ids[i], bytes, scale });
        } catch (_e) {
          failed.push(ids[i]);
        }
      }
      emit('email.progress', { done: i + 1, total: ids.length });
      await pause();
    }
    return { files, failed };
  },

  /** Put blocks into the email the selection is in, after the selected section, or into a new 600 px email. */
  'email.insert': async (params: { blocks: string[]; accent: string }): Promise<{ added: number; name: string; created: boolean }> => {
    const drawn = drawEmail(params.blocks, params.accent);
    if (drawn.children.length === 0) throw new Error('Pick at least one block to add.');
    const around = emailAround(figma.currentPage.selection[0]);
    const built = await buildBoxes(drawn);
    const added = built.children.length;
    if (!around) {
      placeOnPage(built);
      // Selected, so the next block goes into this email and not into another new one.
      await focusNodes([built.id]);
      figma.commitUndo();
      return { added, name: built.name, created: true };
    }
    const { frame, section } = around;
    let index = section ? frame.children.indexOf(section) + 1 : frame.children.length;
    for (const child of built.children.slice()) {
      frame.insertChild(index++, child);
      (child as FrameNode).layoutSizingHorizontal = 'FILL';
    }
    built.remove();
    await focusNodes([frame.id]);
    figma.commitUndo();
    return { added, name: frame.name, created: false };
  },
};
