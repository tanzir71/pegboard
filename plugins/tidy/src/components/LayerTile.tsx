// The picture of a layer in a row: the icon Figma users know for its type, on a small tile.
import { IconTile, type IconName, type Tone } from '@ofp/kit';

const ICONS: Record<string, IconName> = {
  FRAME: 'frame',
  GROUP: 'group',
  SECTION: 'layout',
  TEXT: 'text',
  COMPONENT: 'component',
  COMPONENT_SET: 'component',
  INSTANCE: 'component',
  RECTANGLE: 'square',
  ELLIPSE: 'circle',
  POLYGON: 'hexagon',
  STAR: 'star',
  LINE: 'minus',
  VECTOR: 'pen',
  BOOLEAN_OPERATION: 'blend',
  SLICE: 'crop',
  PAGE: 'file',
  // Things that are renamed or replaced without being layers.
  VARIANT_PROPERTY: 'boxes',
  VARIANT_VALUE: 'minus',
  TEXT_PROPERTY: 'text',
  'SHOW/HIDE_PROPERTY': 'eye',
  SWAP_PROPERTY: 'replace',
  SLOT_PROPERTY: 'plug',
  COLOUR_STYLE: 'gradient',
  TEXT_STYLE: 'type-size',
  EFFECT_STYLE: 'sun',
  GRID_STYLE: 'grid',
  COLOUR_VARIABLE: 'droplet',
  NUMBER_VARIABLE: 'hash',
  TEXT_VARIABLE: 'text',
  BOOLEAN_VARIABLE: 'circle-check',
};

const COMPONENT_TYPES: Record<string, boolean> = { COMPONENT: true, COMPONENT_SET: true, INSTANCE: true };

/** The icon and colour family for a Figma node type. Components get Figma's purple. */
export function layerVisual(type: string): { icon: IconName; tone: Tone } {
  return { icon: ICONS[type] ?? 'layers', tone: COMPONENT_TYPES[type] ? 'component' : 'neutral' };
}

export function LayerTile(props: { type: string; size?: 'm' | 's' }) {
  const visual = layerVisual(props.type);
  return <IconTile icon={visual.icon} tone={visual.tone} size={props.size} />;
}
