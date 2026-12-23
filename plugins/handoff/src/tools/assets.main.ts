// Asset list, sandbox side: finds layers with export settings, adds or clears settings on the selection, and exports the
// files a few at a time so the panel can show how far it is.
import { focusNodes, pause, walk } from '@ofp/sandbox';
import { missingFromPreset, parseSize, presetById, sameSettings, type AssetPreset, type AssetFormat, type AssetItem, type AssetSetting } from '../lib/assets';
import { hasPicture } from './find.main';

const MAX_ITEMS = 2000;
/** Files exported in one call, and pictures for the list. */
const MAX_BATCH = 24;
const MAX_THUMBS = 60;
const THUMB = 56;
const NOTHING = 'Figma could not draw it. Hidden and empty layers have nothing to export';
const FORMATS: AssetFormat[] = ['PNG', 'JPG', 'SVG', 'PDF'];
const toItem = (node: SceneNode, settings: AssetSetting[]): AssetItem => ({ id: node.id, name: node.name, type: node.type, width: node.width, height: node.height, settings });

export interface AssetsList {
  items: AssetItem[];
  /** The selected layers that have no export settings yet: what the presets would be added to. */
  unmarked: AssetItem[];
  /** What was searched. Falls back to the page when nothing is selected. */
  scope: 'page' | 'selection';
  /** How many layers are selected, for the bulk actions. */
  selected: number;
  /** True when the list stopped at the item limit. */
  truncated: boolean;
}

function readSetting(setting: ExportSettings): AssetSetting | null {
  if (FORMATS.indexOf(setting.format as AssetFormat) === -1) return null;
  const format = setting.format as AssetFormat;
  const suffix = setting.suffix || '';
  if ((setting.format === 'PNG' || setting.format === 'JPG') && setting.constraint) {
    const type = setting.constraint.type;
    return { format, suffix, constraint: type === 'WIDTH' ? 'width' : type === 'HEIGHT' ? 'height' : 'scale', value: setting.constraint.value };
  }
  return { format, suffix, constraint: 'scale', value: 1 };
}

function matches(own: ExportSettings, wanted: AssetSetting): boolean {
  const read = readSetting(own);
  return read !== null && sameSettings([read], [wanted]);
}

function readSettings(node: SceneNode): AssetSetting[] {
  const out: AssetSetting[] = [];
  if (!('exportSettings' in node)) return out;
  for (const setting of node.exportSettings) {
    const read = readSetting(setting);
    if (read) out.push(read);
  }
  return out;
}

function writeSetting(setting: AssetSetting): ExportSettings {
  if (setting.format === 'SVG') return { format: 'SVG', suffix: setting.suffix };
  if (setting.format === 'PDF') return { format: 'PDF', suffix: setting.suffix };
  const type = setting.constraint === 'width' ? 'WIDTH' : setting.constraint === 'height' ? 'HEIGHT' : 'SCALE';
  return { format: setting.format, suffix: setting.suffix, constraint: { type, value: setting.value } };
}

export const assetsHandlers = {
  /** Every layer in scope that has export settings. Called on open, on scope change and on selection change. */
  'assets.list': async (params: { scope: 'page' | 'selection' }): Promise<AssetsList> => {
    const selection = figma.currentPage.selection;
    const scope = params.scope === 'selection' && selection.length > 0 ? 'selection' : 'page';
    const roots = scope === 'selection' ? selection : figma.currentPage.children;
    const items: AssetItem[] = [];
    let seen = 0;
    let truncated = false;
    for (const node of walk(roots)) {
      if (++seen % 500 === 0) await pause();
      const settings = readSettings(node);
      if (settings.length === 0) continue;
      if (items.length >= MAX_ITEMS) {
        truncated = true;
        break;
      }
      items.push(toItem(node, settings));
    }
    const unmarked = selection
      .filter((node) => 'exportSettings' in node && node.exportSettings.length === 0)
      .slice(0, MAX_ITEMS)
      .map((node) => toItem(node, []));
    return { items, unmarked, scope, selected: selection.length, truncated };
  },

  /** Export some of the files in the list. The panel asks again until it has them all. */
  'assets.export': async (params: { files: Array<{ id: string; setting: AssetSetting }> }): Promise<{ files: Array<{ bytes: Uint8Array | null; reason: string }> }> => {
    const files: Array<{ bytes: Uint8Array | null; reason: string }> = [];
    for (const want of params.files.slice(0, MAX_BATCH)) {
      const node = await figma.getNodeByIdAsync(want.id);
      if (!node || node.removed || !('exportAsync' in node)) {
        files.push({ bytes: null, reason: 'the layer is gone' });
        continue;
      }
      if (!hasPicture(node as SceneNode)) {
        files.push({ bytes: null, reason: NOTHING });
        continue;
      }
      try {
        // The layer's own setting is used when it is still there: it can ask for more than the list shows, such as text as outlines.
        const own = 'exportSettings' in node ? (node as SceneNode & ExportMixin).exportSettings.filter((s) => matches(s, want.setting))[0] : undefined;
        files.push({ bytes: await (node as SceneNode).exportAsync(own || writeSetting(want.setting)), reason: '' });
      } catch (_e) {
        files.push({ bytes: null, reason: NOTHING });
      }
    }
    return { files };
  },

  /** Small pictures for the rows on screen. */
  'assets.thumbs': async (params: { ids: string[] }): Promise<{ thumbs: Array<{ id: string; bytes: Uint8Array }> }> => {
    const thumbs: Array<{ id: string; bytes: Uint8Array }> = [];
    for (const id of params.ids.slice(0, MAX_THUMBS)) {
      const node = await figma.getNodeByIdAsync(id);
      if (!node || node.removed || !('exportAsync' in node)) continue;
      const layer = node as SceneNode;
      try {
        thumbs.push({ id, bytes: await layer.exportAsync({ format: 'PNG', constraint: { type: layer.width >= layer.height ? 'WIDTH' : 'HEIGHT', value: THUMB } }) });
      } catch (_e) {
        // The row keeps its icon.
      }
      if (thumbs.length % 10 === 0) await pause();
    }
    return { thumbs };
  },

  /** Add a preset's settings, or one setting typed in, to each selected layer, skipping the ones it already has. */
  'assets.add': async (params: { preset: string; custom?: { format: AssetFormat; size: string; suffix: string } }): Promise<{ changed: number; unchanged: number; added: number }> => {
    let preset: AssetPreset | null = presetById(params.preset);
    if (params.custom) {
      const size = parseSize(params.custom.size);
      if (!size) throw new Error('Write the size as 2x, 512w or 200h.');
      const vector = params.custom.format === 'SVG' || params.custom.format === 'PDF';
      preset = { id: 'custom', label: '', settings: [{ format: params.custom.format, suffix: params.custom.suffix, constraint: vector ? 'scale' : size.constraint, value: vector ? 1 : size.value }] };
    }
    if (!preset) throw new Error('Unknown preset.');
    const selection = figma.currentPage.selection;
    if (selection.length === 0) throw new Error('Select the layers to mark for export.');
    let changed = 0;
    let unchanged = 0;
    let added = 0;
    for (const node of selection) {
      if (!('exportSettings' in node)) {
        unchanged++;
        continue;
      }
      const missing = missingFromPreset(readSettings(node), preset);
      if (missing.length === 0) {
        unchanged++;
        continue;
      }
      node.exportSettings = node.exportSettings.concat(missing.map(writeSetting));
      changed++;
      added += missing.length;
    }
    if (changed > 0) figma.commitUndo();
    return { changed, unchanged, added };
  },

  /** Remove every export setting from each selected layer. Layers inside them are left alone. */
  'assets.clear': async (): Promise<{ cleared: number }> => {
    const selection = figma.currentPage.selection;
    if (selection.length === 0) throw new Error('Select the layers to clear.');
    let cleared = 0;
    for (const node of selection) {
      if (!('exportSettings' in node) || node.exportSettings.length === 0) continue;
      node.exportSettings = [];
      cleared++;
    }
    if (cleared > 0) figma.commitUndo();
    return { cleared };
  },

  /** Select the given layers and bring them into view. */
  'assets.focus': async (params: { ids: string[] }): Promise<{ found: number }> => ({ found: await focusNodes(params.ids) }),
};
