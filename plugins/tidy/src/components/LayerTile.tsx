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
