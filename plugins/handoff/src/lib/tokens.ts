// The custom properties a piece of generated code stands on: one definition for every var(--name) it uses,
// with the value the layer shows, and a block for each other mode of the variable.
import { num, rgbToCss, type RGBA } from '@ofp/shared';
import { fontFamilyValue, length, variableName } from './css';
import { eachNode, type SnapNode, type SnapPaint, type SnapVariable } from './snapshot';

const UNITLESS = ['fontWeight', 'opacity'];

function fieldValue(node: SnapNode, field: string): number | string | null {
  const lay = node.layout;
  switch (field) {
    case 'width':
      return node.width;
    case 'height':
      return node.height;
    case 'gap':
      return lay.gap;
    case 'crossGap':
      return lay.crossGap;
    case 'paddingTop':
      return lay.padding.top;
    case 'paddingRight':
      return lay.padding.right;
    case 'paddingBottom':
      return lay.padding.bottom;
    case 'paddingLeft':
      return lay.padding.left;
    case 'radius':
      return node.radius.tl;
    case 'minWidth':
    case 'maxWidth':
    case 'minHeight':
    case 'maxHeight':
      return node.limits && node.limits[field] !== undefined ? (node.limits[field] as number) : null;
    case 'fontSize':
      return node.text ? node.text.fontSize : null;
    case 'fontWeight':
      return node.text ? node.text.fontWeight : null;
    case 'fontFamily':
      return node.text ? node.text.fontFamily : null;
    case 'lineHeight':
      return node.text && node.text.lineHeight.unit !== 'auto' ? node.text.lineHeight.value : null;
    case 'letterSpacing':
      return node.text ? node.text.letterSpacing.value : null;
    default:
      return null;
  }
}

export interface TokenUse {
  name: string;
  value: RGBA | number | string;
  /** The first field it was seen on, which decides the unit. Empty for colours. */
  field: string;
}

/** Every variable the tree uses, by its custom property name. */
export function tokensOf(root: SnapNode): Map<string, TokenUse> {
  const out = new Map<string, TokenUse>();
  const add = (name: string | undefined, value: RGBA | number | string | null | undefined, field: string) => {
    if (!name || value === null || value === undefined) return;
    const key = variableName(name);
    if (!out.has(key)) out.set(key, { name, value, field });
  };
  const paint = (p: SnapPaint | undefined) => {
    if (!p) return;
    // The opacity of the paint is folded into its colour. The variable itself is worth the colour alone.
    if (p.kind === 'solid') add(p.variable, { ...p.color, a: 1 }, '');
    else if (p.kind === 'gradient') for (const s of p.stops) add(s.variable, { ...s.color, a: 1 }, '');
  };
  eachNode(root, (node) => {
    node.fills.forEach(paint);
    if (node.stroke) node.stroke.paints.forEach(paint);
    for (const e of node.effects) if (e.color) add(e.variable, { ...e.color, a: 1 }, '');
    if (node.text && node.text.runs) node.text.runs.forEach((r) => paint(r.fill));
    for (const field of Object.keys(node.bound)) add(node.bound[field], fieldValue(node, field), field);
  });
  return out;
}

export function tokenText(value: RGBA | number | string | boolean, field: string, units: 'px' | 'rem'): string {
  if (typeof value === 'object') return rgbToCss(value);
  if (typeof value === 'number') return UNITLESS.indexOf(field) !== -1 ? num(value) : length(value, units);
  if (typeof value === 'boolean') return value ? '1' : '0';
  return field === 'fontFamily' ? fontFamilyValue(value) : value.replace(/[;{}<>\n\r]/g, ' ');
}

/** The names of every var(--x) in some code, each once, in order. */
export function varsIn(code: string): string[] {
  const out: string[] = [];
  const pattern = /var\((--[A-Za-z0-9_-]+)/g;
  for (let m = pattern.exec(code); m; m = pattern.exec(code)) if (out.indexOf(m[1]) === -1) out.push(m[1]);
  return out;
}

const modeKey = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mode';

/**
 * ":root { … }" for the variables the code uses, then "[data-mode="dark"] { … }" for each mode that changes any of them.
 * Empty when the code uses none.
 */
export function tokensCss(code: string, root: SnapNode, variables: ReadonlyArray<SnapVariable>, units: 'px' | 'rem'): string {
  const uses = tokensOf(root);
  const base: string[] = [];
  const modes: Array<{ name: string; lines: string[] }> = [];
  for (const key of varsIn(code)) {
    const use = uses.get(key);
    if (!use) continue;
    const variable = variables.filter((v) => v.name === use.name)[0];
    const texts = variable ? variable.modes.map((m) => ({ mode: m.name, text: tokenText(m.value, use.field, units) })) : [];
    // A paint that adds its own opacity hides the alpha of the colour, so the variable's own value goes first.
    const drawn = tokenText(use.value, use.field, units);
    const own = texts.filter((t) => t.text === drawn)[0] || (texts.length === 1 ? texts[0] : undefined);
    const shown = own ? own.text : drawn;
    base.push(`  ${key}: ${shown};`);
    for (const t of texts) {
      if (t.text === shown) continue;
      let block = modes.filter((m) => m.name === t.mode)[0];
      if (!block) modes.push((block = { name: t.mode, lines: [] }));
      block.lines.push(`  ${key}: ${t.text};`);
    }
  }
  if (base.length === 0) return '';
  const out = [':root {', ...base, '}'];
  for (const mode of modes) out.push('', `[data-mode="${modeKey(mode.name)}"] {`, ...mode.lines, '}');
  return out.join('\n') + '\n';
}
