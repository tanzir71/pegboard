// How a connector looks and runs. Shared by the panel, the preview and the sandbox, so all three read old settings alike.
import type { LabelSpot, Link, RouteStyle, SideChoice } from './routing';
import type { Rect } from './geometry';

export type CapChoice = 'none' | 'arrow' | 'triangle' | 'reversed' | 'circle' | 'diamond';
export type DashChoice = 'solid' | 'dashed' | 'dotted';

export interface FlowStyle {
  style: RouteStyle;
  start: CapChoice;
  end: CapChoice;
  weight: number;
  color: string;
  dash: DashChoice;
  label: string;
  /** The side a connector leaves from and arrives at. Automatic picks the side facing the other layer. */
  fromSide?: SideChoice;
  toSide?: SideChoice;
  /** How round the bends of an elbow are, in px. */
  radius?: number;
  labelAt?: LabelSpot;
  /** Go around the layers in between. */
  avoid?: boolean;
  /** Space connectors apart where several share a side. */
  spread?: boolean;
}

export type FullFlowStyle = Required<FlowStyle>;

const oneOf = <T extends string>(value: unknown, options: ReadonlyArray<T>, fallback: T): T => (options.indexOf(value as T) === -1 ? fallback : (value as T));

const CAP_CHOICES: CapChoice[] = ['none', 'arrow', 'triangle', 'reversed', 'circle', 'diamond'];
const SIDE_CHOICES: SideChoice[] = ['auto', 'top', 'right', 'bottom', 'left'];

/**
 * Fill in what is missing or unreadable. A connector drawn before a setting existed gets the value that keeps it
 * looking the way it was drawn: automatic sides, sharp bends, the label half-way, straight through what is in between.
 */
export function completeStyle(s: Partial<FlowStyle>): FullFlowStyle {
  return {
    style: oneOf(s.style, ['straight', 'elbow', 'curved'], 'elbow'),
    start: oneOf(s.start, CAP_CHOICES, 'none'),
    end: oneOf(s.end, CAP_CHOICES, 'arrow'),
    weight: typeof s.weight === 'number' && s.weight > 0 ? s.weight : 2,
    color: typeof s.color === 'string' ? s.color : '#0D99FF',
    dash: oneOf(s.dash, ['solid', 'dashed', 'dotted'], 'solid'),
    label: typeof s.label === 'string' ? s.label : '',
    fromSide: oneOf(s.fromSide, SIDE_CHOICES, 'auto'),
    toSide: oneOf(s.toSide, SIDE_CHOICES, 'auto'),
    radius: typeof s.radius === 'number' && s.radius > 0 ? s.radius : 0,
    labelAt: oneOf(s.labelAt, ['start', 'middle', 'end'], 'middle'),
    avoid: s.avoid === true,
    spread: s.spread !== false,
  };
}

/** The link a style describes, ready to lay out together with the others. */
export function toLink(from: string, to: string, a: Rect, b: Rect, s: FullFlowStyle, avoid: ReadonlyArray<Rect>): Link {
  return { from, to, a, b, style: s.style, fromSide: s.fromSide, toSide: s.toSide, radius: s.radius, spread: s.spread, labelAt: s.labelAt, avoid: s.avoid ? avoid : [] };
}

/** The fields in which a set of styles differs. */
export function mixedFields(styles: ReadonlyArray<FullFlowStyle>): Array<keyof FlowStyle> {
  if (styles.length < 2) return [];
  const first = styles[0];
  return (Object.keys(first) as Array<keyof FlowStyle>).filter((key) => styles.some((s) => s[key] !== first[key]));
}

/**
 * Every link that hangs together with one of the seeds through a shared layer, in their original order. Where one link
 * attaches depends on the others on that side, so these are laid out together.
 */
export function connectedLinks(links: ReadonlyArray<{ from: string; to: string }>, seeds: ReadonlyArray<number>): number[] {
  const byLayer: Record<string, number[]> = {};
  links.forEach((l, i) => {
    (byLayer[l.from] = byLayer[l.from] || []).push(i);
    if (l.to !== l.from) (byLayer[l.to] = byLayer[l.to] || []).push(i);
  });
  const seen: Record<number, boolean> = {};
  const queue: number[] = [];
  for (const i of seeds) {
    if (seen[i] || !links[i]) continue;
    seen[i] = true;
    queue.push(i);
  }
  for (let at = 0; at < queue.length; at++) {
    const l = links[queue[at]];
    for (const id of [l.from, l.to]) {
      const more = byLayer[id];
      if (!more) continue;
      delete byLayer[id];
      for (const i of more) {
        if (seen[i]) continue;
        seen[i] = true;
        queue.push(i);
      }
    }
  }
  return queue.sort((p, q) => p - q);
}
