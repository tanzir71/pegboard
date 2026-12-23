// Asset list, pure side: what each export setting will be called, what is wrong with the list, and the manifest.
// Runs in the sandbox too, so it keeps to ES2017.
import { kebabCase, snakeCase, toCsv } from '@ofp/shared';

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
  { id: 'png-1', label: 'PNG 1x', settings: [scale('PNG', 1)] },
  { id: 'png-2', label: 'PNG 1x and 2x', settings: [scale('PNG', 1), scale('PNG', 2)] },
  { id: 'png-3', label: 'PNG 1x, 2x and 3x', settings: [scale('PNG', 1), scale('PNG', 2), scale('PNG', 3)] },
  { id: 'png-5', label: 'PNG 1x to 4x, for Android', settings: [scale('PNG', 1), scale('PNG', 1.5), scale('PNG', 2), scale('PNG', 3), scale('PNG', 4)] },
  { id: 'jpg-2', label: 'JPG 1x and 2x', settings: [scale('JPG', 1), scale('JPG', 2)] },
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

/** "2x", "512w" or "h200", the way Figma's own export panel reads a size. Null when it is none of these. */
export function parseSize(text: string): Pick<AssetSetting, 'constraint' | 'value'> | null {
  const m = /^\s*([xwh])?\s*(\d+(?:[.,]\d+)?)\s*(x|w|h|px)?\s*$/i.exec(text);
  if (!m || (m[1] && m[3] && m[3].toLowerCase() !== 'px')) return null;
  const value = parseFloat(m[2].replace(',', '.'));
  const unit = (m[1] || m[3] || 'x').toLowerCase();
  if (unit === 'px' || value <= 0) return null;
  if (unit === 'x') return value <= 100 ? { constraint: 'scale', value } : null;
  return value <= 16384 ? { constraint: unit === 'w' ? 'width' : 'height', value } : null;
}

/** How the files in the ZIP are named and sorted into folders. */
export type AssetNaming = 'figma' | 'kebab' | 'snake' | 'ios' | 'android';
export const ASSET_NAMINGS: ReadonlyArray<{ value: AssetNaming; label: string }> = [
  { value: 'figma', label: 'As the layers are named' },
  { value: 'kebab', label: 'kebab-case' },
  { value: 'snake', label: 'snake_case' },
  { value: 'ios', label: 'Asset catalog for Xcode' },
  { value: 'android', label: 'Drawable folders for Android' },
];

/** A part of a path every system can write: Figma's own export swaps these characters for a dash as well. */
function safePart(part: string): string {
  let out = '';
  for (const ch of part) out += '\\:*?"<>|'.indexOf(ch) !== -1 || ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? '-' : ch;
  out = out.trim().replace(/\.+$/, '');
  return RESERVED.test(out.split('.')[0]) ? `${out}-` : out;
}

const DENSITIES: Array<[number, string]> = [[1, 'mdpi'], [1.5, 'hdpi'], [2, 'xhdpi'], [3, 'xxhdpi'], [4, 'xxxhdpi']];

export interface AssetFile {
  /** The layer, and which of its settings. */
  id: string;
  setting: number;
  path: string;
}

interface CatalogEntry {
  path: string;
  json: unknown;
}

/**
 * The path of every file, no two the same without case, and the Contents.json files an Xcode catalog needs.
 * A slash in a layer name is a folder, except on Android where resources have no folders.
 */
export function assetPaths(items: ReadonlyArray<AssetItem>, naming: AssetNaming): { files: AssetFile[]; extra: CatalogEntry[] } {
  const files: AssetFile[] = [];
  const extra: CatalogEntry[] = [];
  const taken: Record<string, true> = {};
  const free = (make: (n: string) => string): string => {
    for (let n = 1; ; n++) {
      const path = make(n === 1 ? '' : String(n));
      if (taken[path.toLowerCase()]) continue;
      taken[path.toLowerCase()] = true;
      return path;
    }
  };
  for (const item of items) {
    const parts = item.name.split('/').map(safePart).filter((p) => p !== '');
    if (parts.length === 0) parts.push(item.type.toLowerCase());
    if (naming === 'ios') {
      const folder = parts.slice(0, -1).map((p) => `${p}/`).join('');
      const last = parts[parts.length - 1];
      const set = free((n) => `Assets.xcassets/${folder}${last}${n && ` ${n}`}.imageset`);
      const images: Array<Record<string, string>> = [];
      item.settings.forEach((setting, i) => {
        const vector = !isRaster(setting.format);
        const by = !vector && setting.constraint === 'scale' && [1, 2, 3].indexOf(setting.value) !== -1 ? `${setting.value}x` : '';
        const path = free((n) => `${set}/${last}${by && by !== '1x' ? `@${by}` : by ? '' : constraintLabel(setting) && `-${constraintLabel(setting)}`}${n && `-${n}`}.${setting.format.toLowerCase()}`);
        files.push({ id: item.id, setting: i, path });
        const image: Record<string, string> = { filename: path.slice(set.length + 1), idiom: 'universal' };
        // Xcode takes one file per scale. A vector has none: it serves all of them.
        if (by) image.scale = by;
        if ((by || vector) && !images.some((have) => have.scale === image.scale)) images.push(image);
      });
      const contents: Record<string, unknown> = { images, info: { author: 'xcode', version: 1 } };
      if (images.some((image) => image.scale === undefined)) contents.properties = { 'preserves-vector-representation': true };
      extra.push({ path: `${set}/Contents.json`, json: contents });
      continue;
    }
    const cased = naming === 'kebab' ? parts.map((p) => kebabCase(p) || 'layer') : naming === 'figma' ? parts : parts.map((p) => snakeCase(p) || 'layer');
    item.settings.forEach((setting, i) => {
      const ext = setting.format.toLowerCase();
      if (naming === 'android') {
        const plain = cased.join('_').replace(/[^a-z0-9_]/g, '_');
        const name = /^[a-z]/.test(plain) ? plain : `img_${plain}`;
        const density = setting.constraint === 'scale' ? DENSITIES.filter((d) => d[0] === setting.value)[0] : undefined;
        const folder = isRaster(setting.format) ? `res/drawable-${density ? density[1] : 'nodpi'}` : ext;
        files.push({ id: item.id, setting: i, path: free((n) => `${folder}/${name}${n && `_${n}`}.${ext}`) });
        return;
      }
      const suffix = safePart(setting.suffix);
      files.push({ id: item.id, setting: i, path: free((n) => `${cased.join('/')}${n && (naming === 'snake' ? `_${n}` : `-${n}`)}${suffix}.${ext}`) });
    });
  }
  if (naming === 'ios' && items.length > 0) extra.push({ path: 'Assets.xcassets/Contents.json', json: { info: { author: 'xcode', version: 1 } } });
  return { files, extra };
}
