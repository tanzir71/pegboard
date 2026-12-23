// Writes the panels' own icons (packages/kit/src/icons.ts) and the icons the Icons panel opens on before it has a
// connection (plugins/assets/src/components/montroStarter.ts) from Montro (MIT), https://github.com/tanzir71/montro.
// Run: node scripts/icons.mjs
// Reads the drawings from Montro's site, so it needs a connection. The result is committed: a build needs none.
// Add --dry to check the names without writing, or --json <file> to also save the icon bodies as JSON.
// Left side is the name used in the suites, right side is the Montro icon it draws.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIB = 'https://tanzir71.github.io/montro/lib';

const MAP = {
  // Names the suites already use.
  alert: 'warning',
  'arrow-left': 'arrow-left',
  'arrow-right': 'arrow-right',
  'arrow-up-right': 'arrow-up-right',
  battery: 'battery-medium',
  bell: 'bell',
  bolt: 'bolt',
  bookmark: 'bookmark',
  branch: 'git-branch',
  calendar: 'calendar',
  'caret-down': 'chevron-down',
  chart: 'chart-bar',
  check: 'check',
  chip: 'processor',
  clock: 'clock',
  cloud: 'cloud',
  code: 'code-slash',
  contrast: 'circle-half',
  copy: 'copy',
  database: 'database',
  download: 'download',
  edit: 'pencil',
  external: 'external-link',
  eye: 'eye',
  file: 'file',
  flag: 'flag',
  folder: 'folder',
  frame: 'frame',
  grid: 'layout-grid',
  home: 'house',
  image: 'image',
  info: 'info',
  key: 'key',
  layers: 'layers',
  link: 'link',
  list: 'list',
  lock: 'lock',
  mail: 'mail',
  minus: 'minus',
  pause: 'pause',
  play: 'play',
  plus: 'plus',
  pointer: 'cursor',
  rocket: 'deploy',
  ruler: 'ruler',
  search: 'search',
  send: 'send',
  server: 'server',
  settings: 'sliders-horizontal',
  shield: 'shield-check',
  sparkle: 'generate',
  star: 'star',
  stop: 'square',
  terminal: 'terminal-window',
  text: 'text',
  trash: 'trash',
  upload: 'upload',
  user: 'user',
  x: 'x',
  cube: 'cube',
  phone: 'smartphone',
  qr: 'qr-code',
  table: 'table',
  wave: 'waves',
  'chevron-left': 'chevron-left',
  'chevron-right': 'chevron-right',
  'chevron-down': 'chevron-down',
  'chevron-up': 'chevron-up',
  more: 'more-horizontal',
  refresh: 'refresh',
  sliders: 'sliders-horizontal',
  filter: 'filter-lines',
  'eye-off': 'eye-off',
  target: 'crosshair',
  palette: 'palette',
  droplet: 'droplet',
  pipette: 'color-picker',
  component: 'component',
  variable: 'braces',
  swatches: 'swatches',
  scan: 'scan',
  'scan-eye': 'eye',
  wand: 'generate',
  replace: 'replace',
  languages: 'translate',
  spellcheck: 'spell-check',
  rows: 'rows-3',
  columns: 'columns-3',
  'align-left': 'text-align-left',
  crop: 'crop',
  maximize: 'expand',
  move: 'move',
  rotate: 'rotate-right',
  sun: 'sun',
  moon: 'moon',
  'circle-check': 'circle-check',
  'circle-x': 'circle-x',
  'circle-alert': 'circle-alert',
  circle: 'circle',
  square: 'square',
  touch: 'cursor-hand',
  keyboard: 'keyboard',
  tag: 'tag',
  hash: 'hash',
  percent: 'percent',
  package: 'package',
  'file-code': 'file-code',
  'file-image': 'file-image',
  'file-text': 'file-text',
  'file-down': 'file-arrow-down',
  slides: 'presentation',
  images: 'images',
  shapes: 'variations',
  pen: 'pen-tool',
  spline: 'bezier',
  blend: 'blend',
  grip: 'grip-vertical',
  undo: 'undo',
  heart: 'heart',
  smile: 'smile',
  monitor: 'monitor',
  tablet: 'tablet',
  globe: 'globe',
  offline: 'wifi-off',
  cursor: 'input-field',
  pilcrow: 'paragraph',
  'type-size': 'text-size',
  baseline: 'text-color',
  scaling: 'resize',
  selection: 'square-dashed',
  click: 'cursor-click',
  layout: 'layout',
  flow: 'workflow',
  'chart-line': 'chart-line',
  'chart-pie': 'chart-pie',
  'chart-area': 'chart-area',
  'chart-bar': 'chart-bar-horizontal',
  accessibility: 'accessibility',
  focus: 'focus',
  'arrow-down': 'arrow-down',
  'arrow-up': 'arrow-up',
  'arrow-left-right': 'arrow-left-right',
  corner: 'corner-down-right',
  history: 'history',
  save: 'save',
  zoom: 'zoom-in',
  shuffle: 'shuffle',
  dice: 'dice',
  sticker: 'sticker',
  'layout-list': 'layout-list',
  'git-compare': 'git-compare',
  ungroup: 'bounding-box',
  group: 'bounding-box',
  'case': 'letter-case',
  regex: 'regex',
  'whole-word': 'whole-word',
  'badge-check': 'badge-check',
  contact: 'contact',
  'image-plus': 'image-plus',
  'image-down': 'image-arrow-down',
  'scan-text': 'scan-text',
  layers2: 'layers',
  'panel-top': 'panel-top',
  boxes: 'boxes',
  triangle: 'triangle',
  hexagon: 'hexagon',
  // Added for the newer tools.
  merge: 'merge',
  union: 'union',
  glasses: 'glasses',
  note: 'note',
  notes: 'sticky-notes',
  pin: 'pin',
  'map-pin': 'map-pin',
  'list-ordered': 'list-ordered',
  'list-tree': 'list-tree',
  'list-checks': 'list-checks',
  heading: 'heading',
  mirror: 'flip-horizontal',
  rtl: 'text-direction-rtl',
  rewrite: 'rewrite',
  'expand-text': 'expand-text',
  'shorten-text': 'shorten-text',
  grammar: 'fix-grammar',
  tone: 'change-tone',
  spreadsheet: 'file-spreadsheet',
  csv: 'file-csv',
  'file-zip': 'file-zip',
  camera: 'camera',
  sort: 'sort-a-z',
  broom: 'broom',
  bucket: 'paint-bucket',
  unlink: 'link-broken',
  plug: 'plug',
  connector: 'connector',
  stack: 'stack',
  function: 'function',
  calculator: 'calculator',
  gauge: 'gauge',
  'org-chart': 'org-chart',
  'chart-scatter': 'chart-scatter',
  'chart-radar': 'chart-radar',
  'chart-bubble': 'chart-bubble',
  'chart-funnel': 'chart-funnel',
  'chart-donut': 'chart-donut',
  'chart-histogram': 'chart-histogram',
  'chart-candlestick': 'chart-candlestick',
  'chart-polar': 'chart-polar',
  'chart-stacked': 'chart-stacked',
  'chart-sankey': 'chart-sankey',
  'chart-combined': 'chart-combined',
  'chart-spline': 'chart-spline',
  'chart-network': 'chart-network',
  'rotate-3d': 'rotate-3d',
  'axis-3d': 'axis-3d',
  'copy-check': 'copy-check',
  archive: 'archive',
  message: 'message-text',
  article: 'article',
  quote: 'quote',
  repeat: 'repeat',
  puzzle: 'puzzle',
  'grid-dots': 'grid-dots',
  gradient: 'gradient',
  'bounding-box': 'bounding-box',
  sidebar: 'sidebar-left',
};

// What the Icons panel shows first: what people look for most, in the order it lists them.
const POPULAR =
  'house search settings menu user users bell mail send message phone calendar clock heart star bookmark tag gift info map-pin plus minus x check pencil trash copy link share download upload external-link ' +
  'arrow-left arrow-right arrow-up arrow-down chevron-left chevron-right chevron-up chevron-down more-horizontal filter refresh login image camera play pause microphone volume-high folder file lock eye key shield-check ' +
  'cart credit-card bank globe wifi cloud sun moon agent generate';
/** Drawn in every style and corner, for the pictures on the style pickers. */
const SAMPLES = { style: 'bell', corners: 'layout' };

async function read(path) {
  const res = await fetch(`${LIB}/${path}`);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

// Which file holds each icon: one per category, with the badged and framed ones in a second file.
const home = {};
for (const cat of (await read('index.json')).cats) {
  for (const name of cat.drawn) home[name] = cat.id;
  for (const name of cat.made) home[name] = `${cat.id}.more`;
}
const popular = POPULAR.split(' ');
const files = [...new Set([...Object.values(MAP), ...popular].map((name) => home[name]).filter(Boolean))];
const drawings = Object.assign({}, ...(await Promise.all(files.map((file) => read(`i/rounded/line/${file}.json`)))));

const missing = [];
const lines = [];
for (const [name, montro] of Object.entries(MAP)) {
  const icon = drawings[montro];
  if (!icon) {
    missing.push(`${name} -> ${montro}`);
    continue;
  }
  // Each part is [kind, opacity, path]: "s" is a stroke, "f" a filled shape such as a dot.
  const body = icon[1].map(([kind, opacity, d]) => `<path d="${d}"${kind === 'f' ? ' fill="currentColor" stroke="none"' : ''}${opacity < 1 ? ` opacity="${opacity}"` : ''}/>`).join('');
  lines.push(`  ${JSON.stringify(name)}: ${JSON.stringify(body)},`);
}
for (const name of popular) if (!drawings[name]) missing.push(name);
if (missing.length > 0) {
  console.error('Not in Montro:\n  ' + missing.join('\n  '));
  process.exit(1);
}

const out = `// Generated by scripts/icons.mjs from Montro (MIT licence). Do not edit by hand.
// Outline icons on a 24 grid: round strokes in the current colour, with small solid parts filled.
export const ICONS = {
${lines.join('\n')}
} as const;

export type IconName = keyof typeof ICONS;
`;
const sample = async (corners, style, name) => (await read(`i/${corners}/${style}/${home[name]}.json`))[name][1];
const each = async (keys, get) => Object.fromEntries(await Promise.all(keys.map(async (key) => [key, await get(key)])));
const starter = `// Written by scripts/icons.mjs from Montro (MIT licence). Do not edit by hand.
// The icons the panel opens on, kept inside the plugin so they are there at once and with no connection.
import type { MontroCorners, MontroPart, MontroStyle } from '../lib/montro';

/** Icon name to drawing, line style with rounded corners, in the order the panel shows them. */
export const POPULAR: ReadonlyArray<readonly [string, ReadonlyArray<MontroPart>]> = [
${popular.map((name) => `  ${JSON.stringify([name, drawings[name][1]])},`).join('\n')}
];

/** One icon in every style. */
export const STYLE_SAMPLES: Record<MontroStyle, ReadonlyArray<MontroPart>> = ${JSON.stringify(await each(['line', 'duotone', 'twotone', 'bulk', 'solid'], (style) => sample('rounded', style, SAMPLES.style)))};

/** One icon with every kind of corner. */
export const CORNER_SAMPLES: Record<MontroCorners, ReadonlyArray<MontroPart>> = ${JSON.stringify(await each(['rounded', 'standard', 'sharp'], (corners) => sample(corners, 'line', SAMPLES.corners)))};
`;
if (process.argv.indexOf('--dry') === -1) {
  writeFileSync(join(root, 'packages/kit/src/icons.ts'), out);
  writeFileSync(join(root, 'plugins/assets/src/components/montroStarter.ts'), starter);
}
const jsonAt = process.argv.indexOf('--json');
if (jsonAt !== -1) {
  const pairs = lines.map((l) => l.trim().replace(/,$/, '')).map((l) => JSON.parse('{' + l + '}'));
  writeFileSync(process.argv[jsonAt + 1], JSON.stringify(Object.assign({}, ...pairs)));
}
console.log(`${lines.length} panel icons and ${popular.length} starter icons written`);
