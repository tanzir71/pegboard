// Small parts the Handoff views share: the layer a panel reads from, and copying with a toast.
import type { ComponentChildren } from 'preact';
import { Badge, Card, IconTile, copyText, useToast, type IconName } from '@ofp/kit';
import { num, sentenceCase } from '@ofp/shared';

const ICONS: Record<string, IconName> = {
  FRAME: 'frame',
  GROUP: 'group',
  SECTION: 'layout',
  TEXT: 'text',
  COMPONENT: 'component',
  COMPONENT_SET: 'boxes',
  INSTANCE: 'component',
  RECTANGLE: 'square',
  ELLIPSE: 'circle',
  POLYGON: 'hexagon',
  STAR: 'star',
  LINE: 'minus',
  VECTOR: 'pen',
  BOOLEAN_OPERATION: 'blend',
};
const isComponent = (type: string) => type === 'COMPONENT' || type === 'COMPONENT_SET' || type === 'INSTANCE';

/** The icon Figma users know for a layer type, on a small tile. Component types get Figma's purple. */
export function LayerTile(props: { type: string }) {
  return <IconTile icon={ICONS[props.type] ?? 'layers'} tone={isComponent(props.type) ? 'component' : 'neutral'} />;
}

export const sizeText = (width: number, height: number) => `${num(width, 0)} × ${num(height, 0)}`;

/** The layer a panel works on, at the top of the panel. Children sit after the type badge. Without a type there is no badge. */
export function LayerCard(props: { type: string; name: string; sub: string; children?: ComponentChildren }) {
  return (
    <div class="handoff-layer">
      <Card row>
        <LayerTile type={props.type || 'FRAME'} />
        <span class="k-crow-text">
          <span class="k-crow-title" title={props.name}>
            {props.name || '(no name)'}
          </span>
          <span class="k-crow-sub">{props.sub}</span>
        </span>
        {props.type !== '' && <Badge kind={isComponent(props.type) ? 'component' : 'neutral'}>{sentenceCase(props.type)}</Badge>}
        {props.children}
      </Card>
    </div>
  );
}

/** Copies text and says what was copied. */
export function useCopy(): (text: string, what: string) => void {
  const toast = useToast();
  return (text, what) => {
    const ok = copyText(text);
    toast(ok ? `Copied ${what}` : 'Could not copy', !ok);
  };
}
