// Asset list, pure side: what each export setting will be called, what is wrong with the list, and the manifest.
// Runs in the sandbox too, so it keeps to ES2017.
import { toCsv } from '@ofp/shared';

export type AssetFormat = 'PNG' | 'JPG' | 'SVG' | 'PDF';

export interface AssetSetting {
  format: AssetFormat;
  suffix: string;
  /** How the size is set. Vector formats are always scale 1. */
  constraint: 'scale' | 'width' | 'height';
  value: number;
}

export interface AssetItem {
  id: string;
  name: string;
  /** "FRAME", "COMPONENT" and so on. */
  type: string;
  width: number;
  height: number;
  settings: AssetSetting[];
}

export interface AssetPreset {
  id: string;
  label: string;
  settings: AssetSetting[];
}

const scale = (format: AssetFormat, value: number): AssetSetting => ({ format, suffix: value === 1 ? '' : `@${value}x`, constraint: 'scale', value });

export const ASSET_PRESETS: AssetPreset[] = [
  { id: 'png-2', label: 'PNG 1x and 2x', settings: [scale('PNG', 1), scale('PNG', 2)] },
  { id: 'png-3', label: 'PNG 1x, 2x and 3x', settings: [scale('PNG', 1), scale('PNG', 2), scale('PNG', 3)] },
  { id: 'svg', label: 'SVG', settings: [scale('SVG', 1)] },
  { id: 'pdf', label: 'PDF', settings: [scale('PDF', 1)] },
];

export function presetById(id: string): AssetPreset | null {
  return ASSET_PRESETS.filter((p) => p.id === id)[0] || null;
}

const isRaster = (format: AssetFormat) => format === 'PNG' || format === 'JPG';

/** "2x", "w512" or "h200", the way Figma writes it in the export panel. Vector formats have no size. */
export function constraintLabel(setting: AssetSetting): string {
  if (!isRaster(setting.format)) return '';
  const value = String(Math.round(setting.value * 100) / 100);
  return setting.constraint === 'scale' ? `${value}x` : `${setting.constraint === 'width' ? 'w' : 'h'}${value}`;
}

/** "PNG 2x", "SVG". */
export function settingLabel(setting: AssetSetting): string {
  const size = constraintLabel(setting);
  return size ? `${setting.format} ${size}` : setting.format;
}

/** The file Figma writes for this setting: layer name, suffix, extension. A slash in the name becomes a folder. */
export function exportFileName(layerName: string, setting: AssetSetting): string {
  return `${layerName}${setting.suffix}.${setting.format.toLowerCase()}`;
}

/** Pixel size of the exported file. */
export function outputSize(item: AssetItem, setting: AssetSetting): { width: number; height: number } {
  let factor = 1;
  if (isRaster(setting.format)) {
    if (setting.constraint === 'scale') factor = setting.value;
    else if (setting.constraint === 'width') factor = item.width > 0 ? setting.value / item.width : 1;
    else factor = item.height > 0 ? setting.value / item.height : 1;
  }
  return { width: Math.max(1, Math.round(item.width * factor)), height: Math.max(1, Math.round(item.height * factor)) };
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * What makes a layer name risky as a file name, in words. Empty when the name is safe.
 * A slash is fine: Figma turns it into a folder.
 */
export function unsafeReasons(name: string): string[] {
  const reasons: string[] = [];
  const bad: string[] = [];
  for (const ch of name) {
    const code = ch.charCodeAt(0);
    const flagged = '\\:*?"<>|'.indexOf(ch) !== -1 ? ch : code < 32 || code === 127 ? 'control character' : '';
    if (flagged && bad.indexOf(flagged) === -1) bad.push(flagged);
  }
  if (bad.length > 0) reasons.push(`contains ${bad.join(' ')}`);
  const parts = name.split('/');
  if (parts.some((p) => p.trim() === '')) reasons.push(name.trim() === '' ? 'has no name' : 'has an empty folder name');
  if (parts.some((p) => p !== p.trim() && p.trim() !== '')) reasons.push('starts or ends with a space');
  if (parts.some((p) => /\.$/.test(p.trim()))) reasons.push('ends with a dot');
  if (parts.some((p) => RESERVED.test(p.trim().split('.')[0]))) reasons.push('uses a name Windows reserves');
  return reasons;
}

export type AssetIssueKind = 'duplicate' | 'unsafe' | 'no2x';

export interface AssetIssue {
  kind: AssetIssueKind;
  /** The layers involved. */
  ids: string[];
  title: string;
  detail: string;
}

/** Raster formats of a layer that export at 1x by scale but have no 2x beside it. */
export function missing2x(item: AssetItem): AssetFormat[] {
  const out: AssetFormat[] = [];
  for (const format of ['PNG', 'JPG'] as AssetFormat[]) {
    const scales = item.settings.filter((s) => s.format === format && s.constraint === 'scale').map((s) => s.value);
    if (scales.length > 0 && scales.indexOf(2) === -1) out.push(format);
  }
  return out;
}

/** Everything worth fixing before the files go to a developer. Duplicates first, then names, then density. */
export function findIssues(items: ReadonlyArray<AssetItem>): AssetIssue[] {
  const issues: AssetIssue[] = [];

  // Files are compared without case: macOS and Windows would overwrite one with the other.
  const byFile = new Map<string, { file: string; ids: string[]; names: string[] }>();
  for (const item of items) {
    for (const setting of item.settings) {
      const file = exportFileName(item.name, setting);
      const key = file.toLowerCase();
      const entry = byFile.get(key) || { file, ids: [], names: [] };
      entry.ids.push(item.id);
      entry.names.push(item.name);
      byFile.set(key, entry);
    }
  }
  byFile.forEach((entry) => {
    if (entry.ids.length < 2) return;
    const layers = entry.ids.filter((id, i) => entry.ids.indexOf(id) === i);
    const detail = layers.length === 1 ? `${entry.names[0]} has ${entry.ids.length} settings that write this file` : `${layers.length} layers write this file`;
    issues.push({ kind: 'duplicate', ids: layers, title: entry.file, detail });
  });

  for (const item of items) {
    const reasons = unsafeReasons(item.name);
    if (reasons.length > 0) issues.push({ kind: 'unsafe', ids: [item.id], title: item.name || '(no name)', detail: `Name ${reasons.join(', ')}` });
  }
  for (const item of items) {
    const formats = missing2x(item);
    if (formats.length > 0) issues.push({ kind: 'no2x', ids: [item.id], title: item.name, detail: `${formats.join(' and ')} has no 2x` });
  }
  return issues;
}

export interface AssetSummary {
  layers: number;
  files: number;
  duplicate: number;
  unsafe: number;
  no2x: number;
}

export function summarize(items: ReadonlyArray<AssetItem>, issues: ReadonlyArray<AssetIssue>): AssetSummary {
  const count = (kind: AssetIssueKind) => issues.filter((i) => i.kind === kind).length;
  return { layers: items.length, files: items.reduce((n, item) => n + item.settings.length, 0), duplicate: count('duplicate'), unsafe: count('unsafe'), no2x: count('no2x') };
}

/** "PNG 1x, PNG 2x, SVG" for one layer. */
export function settingsLabel(item: AssetItem): string {
  return item.settings.map(settingLabel).join(', ');
}

export const MANIFEST_HEADER = ['Layer', 'Type', 'Width', 'Height', 'Format', 'Size', 'Suffix', 'File', 'Output width', 'Output height', 'Issues'];

/** One row per file that will be written, with what is wrong with it in the last column. */
export function manifestCsv(items: ReadonlyArray<AssetItem>): string {
  const issues = findIssues(items);
  const rows: unknown[][] = [MANIFEST_HEADER];
  for (const item of items) {
    const own = issues.filter((i) => i.kind !== 'duplicate' && i.ids.indexOf(item.id) !== -1).map((i) => i.detail);
    for (const setting of item.settings) {
      const file = exportFileName(item.name, setting);
      const size = outputSize(item, setting);
      const clash = issues.some((i) => i.kind === 'duplicate' && i.title.toLowerCase() === file.toLowerCase());
      const notes = (clash ? ['Duplicate file name'] : []).concat(own);
      rows.push([item.name, item.type, Math.round(item.width), Math.round(item.height), setting.format, constraintLabel(setting), setting.suffix, file, size.width, size.height, notes.join('; ')]);
    }
  }
  return toCsv(rows) + '\r\n';
}

/** True when the two lists write the same settings, in the same order. Used to skip layers a preset would not change. */
export function sameSettings(a: ReadonlyArray<AssetSetting>, b: ReadonlyArray<AssetSetting>): boolean {
  if (a.length !== b.length) return false;
  return a.every((s, i) => s.format === b[i].format && s.suffix === b[i].suffix && s.constraint === b[i].constraint && s.value === b[i].value);
}

/** The preset's settings that the layer does not have yet, so adding a preset twice does not duplicate files. */
export function missingFromPreset(existing: ReadonlyArray<AssetSetting>, preset: AssetPreset): AssetSetting[] {
  return preset.settings.filter((want) => !existing.some((have) => have.format === want.format && have.constraint === want.constraint && have.value === want.value && have.suffix === want.suffix));
}
