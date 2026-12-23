// Reads a component for its spec sheet, sandbox side: its properties with a picture for every value it can show.
import { pageOf, pause } from '@ofp/sandbox';
import type { ComponentDoc, DocOption, DocPicture, DocProperty } from '../lib/specSheet';
import { withValues } from '../lib/drawing';
import { clearSpot, type PlacedBox } from '../lib/place';
import type { SnapNode, SnapVariable } from '../lib/snapshot';
import { parseVariantName } from '../lib/variants';
import { propertyName, snapshotNode } from './snapshot.main';

/** Values shown per property, and pictures read in all. A set can have hundreds of variants. */
const MAX_VALUES = 12;
const MAX_PICTURES = 60;
/** Layers read per picture other than the main one. */
const PICTURE_LAYERS = 200;

/** Space between a component and what is made for it. */
const BESIDE = 80;

/** A free place on the page for something of this size, right of a layer and level with its top. `made` holds the new layers themselves. */
export function placeBeside(anchor: SceneNode, width: number, height: number, made: ReadonlyArray<SceneNode>): { x: number; y: number } {
  const own = anchor.absoluteBoundingBox || { x: anchor.absoluteTransform[0][2], y: anchor.absoluteTransform[1][2], width: anchor.width, height: anchor.height };
  const others: PlacedBox[] = [];
  for (const node of figma.currentPage.children) {
    const box = node.visible && made.indexOf(node) === -1 ? node.absoluteBoundingBox : null;
    if (box) others.push(box);
  }
  return clearSpot({ x: Math.round(own.x + own.width + BESIDE), y: Math.round(own.y), width, height }, others, BESIDE);
}

export type Subject = FrameNode | ComponentNode | ComponentSetNode;

/** What a sheet is about: the component set or component behind the selected layer, or the frame itself. */
export async function subjectOf(node: SceneNode): Promise<Subject | null> {
  let found: SceneNode | null = node;
  if (node.type === 'INSTANCE') found = await node.getMainComponentAsync();
  if (!found) return null;
  if (found.type === 'COMPONENT') return found.parent && found.parent.type === 'COMPONENT_SET' ? found.parent : found;
  return found.type === 'FRAME' || found.type === 'COMPONENT_SET' ? found : null;
}

function variantProps(component: ComponentNode): Record<string, string> {
  try {
    return component.variantProperties || parseVariantName(component.name);
  } catch (_e) {
    // A set with conflicting variants refuses to answer, so the name is read instead.
    return parseVariantName(component.name);
  }
}

export async function readDoc(subject: Subject): Promise<ComponentDoc> {
  const page = pageOf(subject);
  if (page && page !== figma.currentPage) await page.loadAsync();
  const variants = subject.type === 'COMPONENT_SET' ? subject.children.filter((c): c is ComponentNode => c.type === 'COMPONENT') : [];
  if (subject.type === 'COMPONENT_SET' && variants.length === 0) throw new Error('This component set has no variants.');
  let main: FrameNode | ComponentNode = subject.type === 'COMPONENT_SET' ? variants[0] : subject;
  if (subject.type === 'COMPONENT_SET') {
    try {
      main = subject.defaultVariant || main;
    } catch (_e) {
      // Keep the first variant.
    }
  }
  const shot = await snapshotNode(main);
  const variables: SnapVariable[] = shot.variables || [];
  const base: DocPicture = { id: main.id, drawing: shot.root };
  const properties: DocProperty[] = [];

  let pictures = 0;
  const known = new Map<string, SnapNode>([[main.id, shot.root]]);
  const draw = async (node: ComponentNode): Promise<SnapNode | null> => {
    const have = known.get(node.id);
    if (have) return have;
    if (pictures >= MAX_PICTURES) return null;
    pictures++;
    const next = await snapshotNode(node, { maxLayers: PICTURE_LAYERS });
    // A hover colour is a variable of the component too.
    for (const v of next.variables || []) if (!variables.some((x) => x.name === v.name)) variables.push(v);
    known.set(node.id, next.root);
    await pause();
    return next.root;
  };

  if (main.type === 'COMPONENT') {
    const own = variantProps(main);
    let defs: ComponentPropertyDefinitions = {};
    try {
      defs = (subject as ComponentNode | ComponentSetNode).componentPropertyDefinitions;
    } catch (_e) {
      // Only the names of the variants are left to go by.
      const values: Record<string, string[]> = {};
      for (const v of variants) {
        const props = variantProps(v);
        for (const name of Object.keys(props)) {
          values[name] = values[name] || [];
          if (values[name].indexOf(props[name]) === -1) values[name].push(props[name]);
        }
      }
      for (const name of Object.keys(values)) defs[name] = { type: 'VARIANT', defaultValue: own[name] || values[name][0], variantOptions: values[name] };
    }
    for (const raw of Object.keys(defs)) {
      const def = defs[raw];
      const name = propertyName(raw);
      if (def.type === 'VARIANT') {
        const all = def.variantOptions || [];
        const options: DocOption[] = [];
        for (const value of all.slice(0, MAX_VALUES)) {
          // The variant that differs from the default in this property only, or the first one that has the value.
          const having = variants.filter((v) => variantProps(v)[raw] === value);
          const match = having.filter((v) => Object.keys(own).every((key) => key === raw || variantProps(v)[key] === own[key]))[0] || having[0];
          const drawing = match ? await draw(match) : null;
          options.push({ label: value, picture: match && drawing ? { id: match.id, drawing } : null });
        }
        properties.push({ name, type: 'variant', value: own[raw] || String(def.defaultValue), options, more: Math.max(0, all.length - MAX_VALUES) });
      } else if (def.type === 'BOOLEAN') {
        const on = def.defaultValue === true;
        const option = (value: boolean): DocOption => ({ label: value ? 'On' : 'Off', picture: { id: main.id, props: { [raw]: value }, drawing: withValues(shot.root, { [name]: value }) } });
        properties.push({ name, type: 'boolean', value: on ? 'On' : 'Off', options: [option(true), option(false)], more: 0 });
      } else if (def.type === 'TEXT') {
        properties.push({ name, type: 'text', value: String(def.defaultValue), options: [], more: 0 });
      } else if (def.type === 'INSTANCE_SWAP') {
        const target = await figma.getNodeByIdAsync(String(def.defaultValue));
        const set = target && target.parent && target.parent.type === 'COMPONENT_SET' ? target.parent : target;
        properties.push({ name, type: 'swap', value: set && 'name' in set ? set.name : '', options: [], more: (def.preferredValues || []).length });
      } else {
        properties.push({ name, type: 'slot', value: def.description || '', options: [], more: (def.preferredValues || []).length });
      }
    }
  }

  const description = subject.type === 'FRAME' ? '' : subject.description.trim();
  return { name: subject.name, type: subject.type, description, base, properties, variables, variants: variants.length };
}

/** A copy of the component as a picture asks for it: an instance with its values set, or a clone of a plain frame. */
export async function placeCopy(id: string, props?: Record<string, string | boolean>): Promise<SceneNode | null> {
  const node = await figma.getNodeByIdAsync(id);
  if (!node || node.removed) return null;
  if (node.type === 'COMPONENT') {
    const instance = node.createInstance();
    if (props) instance.setProperties(props);
    return instance;
  }
  if (node.type !== 'FRAME') return null;
  const clone = node.clone();
  // The clone is a picture: it must not answer for the links of the original.
  for (const key of clone.getPluginDataKeys()) clone.setPluginData(key, '');
  return clone;
}
