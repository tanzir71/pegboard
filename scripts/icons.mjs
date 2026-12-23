// Writes packages/kit/src/icons.ts from Lucide (ISC). Run: node scripts/icons.mjs
// Add --dry to check the names without writing, or --json <file> to also save the icon bodies as JSON.
// Left side is the name used in the suites, right side is the Lucide icon it draws.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const nodes = JSON.parse(readFileSync(require.resolve('lucide-static/icon-nodes.json'), 'utf8'));

const MAP = {
  // Names the suites already use.
  alert: 'triangle-exclamation-point',
  'arrow-left': 'arrow-left',
  'arrow-right': 'arrow-right',
  'arrow-up-right': 'arrow-up-right',
  battery: 'battery-medium',
  bell: 'bell',
  bolt: 'zap',
  bookmark: 'bookmark',
  branch: 'git-branch',
  calendar: 'calendar',
  'caret-down': 'chevron-down',
  chart: 'chart-column',
  check: 'check',
  chip: 'cpu',
  clock: 'clock',
  cloud: 'cloud',
  code: 'code-xml',
  contrast: 'contrast',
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
  key: 'key-round',
  layers: 'layers',
  link: 'link',
  list: 'list',
  lock: 'lock',
  mail: 'mail',
  minus: 'minus',
  pause: 'pause',
  play: 'play',
  plus: 'plus',
  pointer: 'mouse-pointer-2',
  rocket: 'rocket',
  ruler: 'ruler',
  search: 'search',
  send: 'send',
  server: 'server',
  settings: 'settings-2',
  shield: 'shield-check',
  sparkle: 'sparkles',
  star: 'star',
  stop: 'square',
  terminal: 'square-terminal',
  text: 'type',
  trash: 'trash',
  upload: 'upload',
  user: 'user',
  x: 'x',
  cube: 'box',
  phone: 'smartphone',
  qr: 'qr-code',
  table: 'table',
  wave: 'waves-horizontal',
  // Added with the redesign.
  'chevron-left': 'chevron-left',
  'chevron-right': 'chevron-right',
  'chevron-down': 'chevron-down',
  'chevron-up': 'chevron-up',
  more: 'ellipsis',
  refresh: 'refresh-cw',
  sliders: 'sliders-horizontal',
  filter: 'list-filter',
  'eye-off': 'eye-off',
  target: 'crosshair',
  palette: 'palette',
  droplet: 'droplet',
  pipette: 'pipette',
  component: 'component',
  variable: 'braces',
  swatches: 'swatch-book',
  scan: 'scan',
  'scan-eye': 'scan-eye',
  wand: 'wand-sparkles',
  replace: 'replace',
  languages: 'languages',
  spellcheck: 'spell-check',
  rows: 'rows-3',
  columns: 'columns-3',
  'align-left': 'text-align-start',
  crop: 'crop',
  maximize: 'maximize-2',
  move: 'move',
  rotate: 'rotate-cw',
  sun: 'sun',
  moon: 'moon',
  'circle-check': 'circle-check',
  'circle-x': 'circle-x',
  'circle-alert': 'circle-exclamation-point',
  circle: 'circle',
  square: 'square',
  touch: 'pointer',
  keyboard: 'keyboard',
  tag: 'tag',
  hash: 'hash',
  percent: 'percent',
  package: 'package',
  'file-code': 'file-code',
  'file-image': 'file-image',
  'file-text': 'file-text',
  'file-down': 'file-down',
  slides: 'presentation',
  images: 'images',
  shapes: 'shapes',
  pen: 'pen-tool',
  spline: 'spline',
  blend: 'blend',
  grip: 'grip-vertical',
  undo: 'undo-2',
  heart: 'heart',
  smile: 'face-slightly-smiling',
  monitor: 'monitor',
  tablet: 'tablet',
  globe: 'globe',
  offline: 'wifi-off',
  cursor: 'text-cursor-input',
  pilcrow: 'pilcrow',
  'type-size': 'a-large-small',
  baseline: 'baseline',
  scaling: 'scaling',
  selection: 'square-dashed',
  click: 'mouse-pointer-click',
  layout: 'layout-template',
  flow: 'workflow',
  'chart-line': 'chart-line',
  'chart-pie': 'chart-pie',
  'chart-area': 'chart-area',
  'chart-bar': 'chart-bar',
  accessibility: 'circle-person-arms-spread',
  focus: 'focus',
  'arrow-down': 'arrow-down',
  'arrow-up': 'arrow-up',
  'arrow-left-right': 'arrow-left-right',
  corner: 'corner-down-right',
  history: 'rotate-ccw-clock',
  save: 'save',
  zoom: 'zoom-in',
  shuffle: 'shuffle',
  dice: 'dices',
  sticker: 'sticker',
  'layout-list': 'layout-list',
  'git-compare': 'git-compare-arrows',
  ungroup: 'ungroup',
  group: 'group',
  'case': 'case-sensitive',
  regex: 'regex',
  'whole-word': 'whole-word',
  'badge-check': 'badge-check',
  contact: 'contact-round',
  'image-plus': 'image-plus',
  'image-down': 'image-down',
  'scan-text': 'scan-text',
  layers2: 'layers-2',
  'panel-top': 'panel-top',
  boxes: 'boxes',
  triangle: 'triangle',
  hexagon: 'hexagon',
};

const missing = [];
const lines = [];
for (const [name, lucide] of Object.entries(MAP)) {
  const icon = nodes[lucide];
  if (!icon) {
    missing.push(`${name} -> ${lucide}`);
    continue;
  }
  const body = icon
    .map(([tag, attrs]) => {
      const text = Object.entries(attrs)
        .filter(([key]) => key !== 'key')
        .map(([key, value]) => `${key}="${value}"`)
        .join(' ');
      return `<${tag} ${text}/>`;
    })
    .join('');
  lines.push(`  ${JSON.stringify(name)}: ${JSON.stringify(body)},`);
}
if (missing.length > 0) {
  console.error('Not in this Lucide version:\n  ' + missing.join('\n  '));
  process.exit(1);
}

const out = `// Generated by scripts/icons.mjs from Lucide (ISC licence). Do not edit by hand.
// Outline icons on a 24 grid, drawn with a round 2px stroke in the current colour.
export const ICONS = {
${lines.join('\n')}
} as const;

export type IconName = keyof typeof ICONS;
`;
if (process.argv.indexOf('--dry') === -1) writeFileSync(join(root, 'packages/kit/src/icons.ts'), out);
const jsonAt = process.argv.indexOf('--json');
if (jsonAt !== -1) {
  const pairs = lines.map((l) => l.trim().replace(/,$/, '')).map((l) => JSON.parse('{' + l + '}'));
  writeFileSync(process.argv[jsonAt + 1], JSON.stringify(Object.assign({}, ...pairs)));
}
console.log(`${lines.length} icons written`);
