// Batch export naming: presets, the file-name pattern, folders, collisions and the preview tree.
// Pure functions only. The panel shows exactly what planFiles returns, and the zip is written from it.
import { camelCase, kebabCase, pascalCase, snakeCase } from '@ofp/shared';
import { EXPORT_LIMIT, capScale, exportSize, resolveScale, scaleLabel, type Limit } from './scale';

export type BatchFormat = 'png' | 'jpg' | 'webp' | 'svg' | 'pdf';
export type NameCase = 'keep' | 'kebab' | 'snake' | 'camel' | 'pascal';
export type PresetId = 'ios' | 'android' | 'web' | 'custom';

/** One output per layer: a format at a scale, with a suffix after the name and an optional folder in front. */
export interface Variant {
  format: BatchFormat;
  scale: number;
  /** Added after the name. May use tokens: "@{scale}". */
  suffix: string;
  /** A folder every file of this variant goes into, for example "drawable-hdpi". */
  folder: string;
  /** Lower the scale of layers that would come out wider than this many px. Leave out for no limit. */
  maxWidth?: number;
}

export interface Preset {
  id: Exclude<PresetId, 'custom'>;
  label: string;
  summary: string;
  variants: Variant[];
  /** Naming the platform requires. When set, the panel hides the matching options. */
  nameCase?: NameCase;
  flat?: boolean;
  letterFirst?: boolean;
}

const png = (scale: number, suffix = '', folder = ''): Variant => ({ format: 'png', scale, suffix, folder });

export const PRESETS: Record<Exclude<PresetId, 'custom'>, Preset> = {
  ios: {
    id: 'ios',
    label: 'iOS',
    summary: 'PNG at 1x, 2x and 3x: name.png, name@2x.png, name@3x.png.',
    variants: [png(1), png(2, '@2x'), png(3, '@3x')],
  },
  android: {
    id: 'android',
    label: 'Android',
    summary: 'PNG in drawable-mdpi to drawable-xxxhdpi at 1, 1.5, 2, 3 and 4x, with snake_case names.',
    variants: [png(1, '', 'drawable-mdpi'), png(1.5, '', 'drawable-hdpi'), png(2, '', 'drawable-xhdpi'), png(3, '', 'drawable-xxhdpi'), png(4, '', 'drawable-xxxhdpi')],
    nameCase: 'snake',
    flat: true,
    letterFirst: true,
  },
  web: {
    id: 'web',
    label: 'Web',
    summary: 'PNG at 1x and 2x plus SVG: name.png, name@2x.png, name.svg.',
    variants: [png(1), png(2, '@2x'), { format: 'svg', scale: 1, suffix: '', folder: '' }],
  },
};

export const DEFAULT_CUSTOM: Variant[] = [png(1), png(2, '@{scale}')];

export const TOKENS = ['name', 'n', 'scale', 'w', 'h', 'page', 'section', 'file', 'date'] as const;

export interface NameOptions {
  /** File name without extension, built from tokens: "{name}", "{page}/{name}-{w}x{h}". A slash makes a folder. */
  pattern: string;
  nameCase: NameCase;
  /** Slashes in layer names become folders. Otherwise they become dashes. */
  folders: boolean;
  /** Names must start with a letter (Android resources). Others get "img_" in front. */
  letterFirst?: boolean;
  /** What {file} and {date} become. */
  file?: string;
  date?: string;
}

export interface SourceLayer {
  id: string;
  name: string;
  width: number;
  height: number;
  page: string;
  section?: string;
}

export interface PlannedFile {
  layerId: string;
  layerName: string;
  /** Path inside the zip, with forward slashes. */
  path: string;
  format: BatchFormat;
  /** The scale asked for. */
  requestedScale: number;
  /** The scale used, after the size limit. */
  scale: number;
  width: number;
  height: number;
  capped: boolean;
  /** True when a number was added because another file already had this path. */
  renamed: boolean;
}

export interface Plan {
  files: PlannedFile[];
  /** Layers that got a number because their name was taken. */
  renamedLayers: number;
  capped: number;
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** One path segment that is safe on Windows, macOS and Linux. Never empty, never "." or "..". */
export function cleanSegment(input: string): string {
  let s = input
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[ .]+|[ .]+$/g, '');
  if (s.length > 100) s = s.slice(0, 100).replace(/[ .]+$/, '');
  if (s === '') return 'untitled';
  if (RESERVED.test(s)) return `${s}_`;
  return s;
}

/** A file name without its extension, from the first candidate that has any usable text: fileBase(title, frameName, 'frames'). */
export function fileBase(...candidates: string[]): string {
  for (const candidate of candidates) {
    if (candidate.trim() === '') continue;
    const cleaned = cleanSegment(candidate).replace(/^[ .-]+|[ .-]+$/g, '');
    if (cleaned !== '') return cleaned;
  }
  return 'untitled';
}

export function applyCase(input: string, nameCase: NameCase): string {
  if (nameCase === 'kebab') return kebabCase(input);
  if (nameCase === 'snake') return snakeCase(input);
  if (nameCase === 'camel') return camelCase(input);
  if (nameCase === 'pascal') return pascalCase(input);
  return input.trim();
}

/** Tokens in a pattern that this tool does not know, so the panel can point them out. */
export function unknownTokens(pattern: string): string[] {
  const out: string[] = [];
  const re = /\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pattern))) {
    if ((TOKENS as ReadonlyArray<string>).indexOf(m[1]) === -1 && out.indexOf(m[1]) === -1) out.push(m[1]);
  }
  return out;
}

/** Replace {tokens}. Unknown tokens are left as written. */
export function fillPattern(pattern: string, values: Record<string, string>): string {
  return pattern.replace(/\{([^{}]*)\}/g, (whole, key: string) => (Object.prototype.hasOwnProperty.call(values, key) ? values[key] : whole));
}

export const EXTENSION: Record<BatchFormat, string> = { png: 'png', jpg: 'jpg', webp: 'webp', svg: 'svg', pdf: 'pdf' };

export const isRaster = (format: BatchFormat): format is 'png' | 'jpg' | 'webp' => format === 'png' || format === 'jpg' || format === 'webp';

interface Draft {
  dir: string[];
  stem: string;
  tail: string;
  variant: Variant;
  /** The scale after the variant's own width limit, before the size limit. */
  wanted: number;
  scale: number;
  width: number;
  height: number;
}

function nameSegments(layer: SourceLayer, options: NameOptions): string[] {
  const raw = options.folders ? layer.name.split('/') : [layer.name];
  const parts = raw.map((p) => applyCase(p, options.nameCase)).filter((p) => p.trim() !== '');
  const cleaned = (parts.length > 0 ? parts : ['untitled']).map(cleanSegment);
  if (options.letterFirst) {
    const last = cleaned.length - 1;
    if (!/^[A-Za-z]/.test(cleaned[last])) cleaned[last] = `img_${cleaned[last]}`;
  }
  return cleaned;
}

function draft(layer: SourceLayer, place: string, variant: Variant, options: NameOptions, limit: Limit): Draft {
  const raster = isRaster(variant.format);
  const wanted = raster ? resolveScale(layer.width, layer.height, variant.scale, variant.maxWidth || 0) : 1;
  const scale = raster ? capScale(layer.width, layer.height, wanted, limit) : 1;
  const size = exportSize(layer.width, layer.height, scale);
  const values: Record<string, string> = {
    name: nameSegments(layer, options).join('/'),
    n: place,
    scale: scaleLabel(scale),
    w: String(size.width),
    h: String(size.height),
    page: cleanSegment(applyCase(layer.page, options.nameCase) || 'page'),
    section: cleanSegment(applyCase(layer.section || '', options.nameCase)),
    file: cleanSegment(applyCase(options.file || 'file', options.nameCase)),
    date: options.date || '',
  };
  let pattern = options.pattern.trim() === '' ? '{name}' : options.pattern;
  // A layer in no section drops the token together with the dash or slash after it.
  if (!layer.section) pattern = pattern.replace(/\{section\}[\s_/-]*/g, '') || '{name}';
  const segments = fillPattern(pattern, values)
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s !== '' && s !== '.' && s !== '..')
    .map(cleanSegment);
  if (segments.length === 0) segments.push('untitled');
  const stem = segments.pop() as string;
  const folder = variant.folder
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s !== '' && s !== '.' && s !== '..')
    .map(cleanSegment);
  const suffix = fillPattern(variant.suffix, values).replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-');
  return { dir: folder.concat(segments), stem, tail: `${suffix}.${EXTENSION[variant.format]}`, variant, wanted, scale, width: size.width, height: size.height };
}

/** "dir/stem" + suffix + an optional number + ".ext". The number goes before the extension: "icon@2x-2.png". */
function joinPath(d: Draft, stem: string, extra = ''): string {
  const dot = d.tail.lastIndexOf('.');
  return d.dir.concat(`${stem}${d.tail.slice(0, dot)}${extra}${d.tail.slice(dot)}`).join('/');
}

/**
 * Every file the export will write, in order. Paths never clash, compared without case because Windows and macOS
 * treat "Icon.png" and "icon.png" as one file.
 *
 * When two layers would write the same path, the later layer gets a number after its name on all of its files
 * ("icon-2.png", "icon-2@2x.png"). When one layer's own variants clash, the later file gets the number.
 */
export function planFiles(layers: ReadonlyArray<SourceLayer>, variants: ReadonlyArray<Variant>, options: NameOptions, limit: Limit = EXPORT_LIMIT): Plan {
  const taken = new Set<string>();
  /** The number to try first for layers of one name, so a thousand icons called "Vector" do not each count from 1. */
  const next = new Map<string, number>();
  const files: PlannedFile[] = [];
  const joiner = options.nameCase === 'snake' ? '_' : '-';
  let renamedLayers = 0;
  let capped = 0;

  // As many digits as the last number has, so a file manager lists them in this order.
  const digits = Math.max(2, String(layers.length).length);

  for (let at = 0; at < layers.length; at++) {
    const layer = layers[at];
    const drafts = variants.map((v) => draft(layer, String(at + 1).padStart(digits, '0'), v, options, limit));
    if (drafts.length === 0) continue;
    const same = drafts.map((d) => `${d.stem}\n${joinPath(d, d.stem)}`).join('\n').toLowerCase();
    for (let n = next.get(same) || 1; ; n++) {
      const own = new Set<string>();
      const paths: string[] = [];
      const bumped: boolean[] = [];
      for (const d of drafts) {
        const stem = n === 1 ? d.stem : `${d.stem}${joiner}${n}`;
        let path = joinPath(d, stem);
        let dup = 1;
        while (own.has(path.toLowerCase())) {
          dup++;
          path = joinPath(d, stem, `${joiner}${dup}`);
        }
        own.add(path.toLowerCase());
        paths.push(path);
        bumped.push(dup > 1);
      }
      if (paths.some((p) => taken.has(p.toLowerCase()))) continue;
      next.set(same, n + 1);
      if (n > 1) renamedLayers++;
      drafts.forEach((d, i) => {
        taken.add(paths[i].toLowerCase());
        const isCapped = d.scale < d.wanted;
        if (isCapped) capped++;
        files.push({
          layerId: layer.id,
          layerName: layer.name,
          path: paths[i],
          format: d.variant.format,
          requestedScale: d.variant.scale,
          scale: d.scale,
          width: d.width,
          height: d.height,
          capped: isCapped,
          renamed: n > 1 || bumped[i],
        });
      });
      break;
    }
  }
  return { files, renamedLayers, capped };
}

export interface TreeRow {
  /** Nesting level, 0 at the top. */
  depth: number;
  name: string;
  folder: boolean;
  /** Full path for files, folder path for folders. */
  path: string;
}

interface TreeNode {
  folders: Map<string, TreeNode>;
  files: string[];
}

/** The zip's contents as indented rows: folders first, each level sorted by name with numbers in order. */
export function treeRows(paths: ReadonlyArray<string>): TreeRow[] {
  const root: TreeNode = { folders: new Map(), files: [] };
  for (const path of paths) {
    const parts = path.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      let next = node.folders.get(parts[i]);
      if (!next) {
        next = { folders: new Map(), files: [] };
        node.folders.set(parts[i], next);
      }
      node = next;
    }
    node.files.push(parts[parts.length - 1]);
  }
  const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  const rows: TreeRow[] = [];
  const visit = (node: TreeNode, depth: number, prefix: string) => {
    for (const name of Array.from(node.folders.keys()).sort(natural)) {
      rows.push({ depth, name, folder: true, path: prefix + name });
      visit(node.folders.get(name) as TreeNode, depth + 1, `${prefix}${name}/`);
    }
    for (const name of node.files.slice().sort(natural)) rows.push({ depth, name, folder: false, path: prefix + name });
  };
  visit(root, 0, '');
  return rows;
}

/** A default suffix for a new custom row. */
export function defaultSuffix(format: BatchFormat, scale: number): string {
  return isRaster(format) && scale !== 1 ? '@{scale}' : '';
}

/** The tree as plain text, two spaces a level, folders with a trailing slash. Long trees end with a count of what is left out. */
export function treeText(paths: ReadonlyArray<string>, limit = 200): string {
  const rows = treeRows(paths);
  const lines = rows.slice(0, limit).map((row) => `${'  '.repeat(row.depth)}${row.name}${row.folder ? '/' : ''}`);
  const hiddenFiles = rows.slice(limit).filter((row) => !row.folder).length;
  if (hiddenFiles > 0) lines.push(`and ${hiddenFiles} more ${hiddenFiles === 1 ? 'file' : 'files'}`);
  return lines.join('\n');
}
