// Asset list, sandbox side: finds layers with export settings and adds or clears settings on the selection.
// This tool only manages the settings. It does not export files.
import { focusNodes, pause, walk } from '@ofp/sandbox';
import { missingFromPreset, presetById, type AssetFormat, type AssetItem, type AssetSetting } from '../lib/assets';

const MAX_ITEMS = 2000;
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

  /** Add a preset's settings to each selected layer, skipping the ones it already has. */
  'assets.add': async (params: { preset: string }): Promise<{ changed: number; unchanged: number; added: number }> => {
    const preset = presetById(params.preset);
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
