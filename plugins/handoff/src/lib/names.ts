// Class, component and file names from layer names.
import { camelCase, kebabCase, pascalCase } from '@ofp/shared';
import type { SnapNode } from './snapshot';

export type ClassNaming = 'layers' | 'type';
export type ClassCasing = 'kebab' | 'camel';

const KIND_NAMES: Record<SnapNode['kind'], string> = { frame: 'frame', group: 'group', rect: 'box', ellipse: 'circle', line: 'line', text: 'text', vector: 'icon' };

/** What a name is made from. */
export type Named = Pick<SnapNode, 'name' | 'kind'>;

export interface ClassNamer {
  /**
   * The class for a layer. `key` identifies its declarations: two layers with the same name and the same
   * declarations share one class, and a layer with the same name but different declarations gets a numbered one.
   */
  assign(node: Named, key: string): { name: string; fresh: boolean };
}

function baseName(node: Named, naming: ClassNaming, casing: ClassCasing): string {
  const fromLayer = naming === 'layers' ? (casing === 'camel' ? camelCase(node.name) : kebabCase(node.name)) : '';
  const base = fromLayer || KIND_NAMES[node.kind];
  // A class cannot start with a digit: "2 columns" becomes "layer-2-columns".
  if (/^[0-9]/.test(base)) return casing === 'camel' ? `layer${base}` : `layer-${base}`;
  return base;
}

export function createNamer(naming: ClassNaming, casing: ClassCasing): ClassNamer {
  /** base name -> the classes already made from it, each with the declarations it stands for. */
  const made = new Map<string, Array<{ name: string; key: string }>>();
  const taken = new Set<string>();
  return {
    assign(node, key) {
      const base = baseName(node, naming, casing);
      const list = made.get(base) || [];
      const same = list.filter((entry) => entry.key === key)[0];
      if (same) return { name: same.name, fresh: false };
      let name = base;
      let n = 2;
      while (taken.has(name)) {
        name = casing === 'camel' ? `${base}${n}` : `${base}-${n}`;
        n++;
      }
      taken.add(name);
      list.push({ name, key });
      made.set(base, list);
      return { name, fresh: true };
    },
  };
}

/** A React component name: "tool row" becomes "ToolRow", "404 page" becomes "Component404Page". */
export function componentName(layerName: string): string {
  const name = pascalCase(layerName);
  if (!name) return 'Component';
  return /^[0-9]/.test(name) ? `Component${name}` : name;
}

/** A file name stem: "Tool Row" becomes "tool-row". */
export function fileStem(layerName: string): string {
  return kebabCase(layerName) || 'layer';
}
