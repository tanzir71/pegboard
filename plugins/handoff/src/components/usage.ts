// The variables a layer tree is built on, each with the value it has here. Pure, so it can be tested.
import { num, rgbToCss, rgbToHex, type RGBA } from '@ofp/shared';
import { eachNode, type SnapNode, type SnapPaint } from '../lib/snapshot';

export interface UsedVariable {
  name: string;
  /** "#0D99FF", "16" or "50%". */
  value: string;
  /** A CSS colour to draw as a swatch. Missing for numbers. */
  swatch?: string;
  /** How many places in the tree use it. */
  count: number;
}

/** What a bound field is set to, in the unit Figma shows for the variable. */
function fieldValue(node: SnapNode, field: string): string | null {
  switch (field) {
    case 'width':
      return num(node.width);
    case 'height':
      return num(node.height);
    case 'gap':
      return num(node.layout.gap);
    case 'crossGap':
      return num(node.layout.crossGap);
    case 'paddingTop':
      return num(node.layout.padding.top);
    case 'paddingRight':
      return num(node.layout.padding.right);
    case 'paddingBottom':
      return num(node.layout.padding.bottom);
    case 'paddingLeft':
      return num(node.layout.padding.left);
    case 'radius':
      return num(node.radius.tl);
    case 'strokeWeight':
      return node.stroke ? num(node.stroke.weights.top) : null;
    case 'opacity':
      return `${num(node.opacity * 100, 1)}%`;
    default:
      return null;
  }
}

/** Every variable in the tree: colours first, then numbers, each in order of use. */
export function variablesUsed(root: SnapNode): UsedVariable[] {
  const colours = new Map<string, UsedVariable>();
  const numbers = new Map<string, UsedVariable>();
  const add = (map: Map<string, UsedVariable>, entry: UsedVariable) => {
    const hit = map.get(entry.name);
    if (hit) hit.count++;
    else map.set(entry.name, entry);
  };
  const colour = (name: string | undefined, c: RGBA | undefined) => {
    if (name && c) add(colours, { name, value: rgbToHex(c), swatch: rgbToCss(c), count: 1 });
  };
  const paints = (list: ReadonlyArray<SnapPaint>) => {
    for (const p of list) {
      if (p.kind === 'solid') colour(p.variable, p.color);
      else if (p.kind === 'gradient') for (const s of p.stops) colour(s.variable, s.color);
    }
  };
  eachNode(root, (node) => {
    paints(node.fills);
    if (node.stroke) paints(node.stroke.paints);
    for (const e of node.effects) colour(e.variable, e.color);
    for (const field of Object.keys(node.bound)) {
      const value = fieldValue(node, field);
      if (value !== null) add(numbers, { name: node.bound[field], value, count: 1 });
    }
  });
  const byUse = (a: UsedVariable, b: UsedVariable) => b.count - a.count || a.name.localeCompare(b.name);
  return Array.from(colours.values()).sort(byUse).concat(Array.from(numbers.values()).sort(byUse));
}
