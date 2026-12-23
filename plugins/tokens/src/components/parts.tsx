// Small parts the kit does not have: a pair of swatches, a value tile, a wrapping problem row, a docked options bar.
import type { ComponentChildren } from 'preact';
import { Icon, IconTile, type IconName } from '@ofp/kit';

/** The first four colours of a group as a 2 by 2 tile, or an icon when it holds no colour. */
export function Ramp(props: { colors: ReadonlyArray<string>; icon?: IconName }) {
  if (props.colors.length === 0) return <IconTile icon={props.icon ?? 'hash'} tone="neutral" />;
  const four = [0, 1, 2, 3].map((i) => props.colors[i % props.colors.length]);
  return (
    <span class="k-ramp">
      {four.map((c, i) => (
        <span key={i} style={{ background: c }} />
      ))}
    </span>
  );
}

/** Two colours side by side in one tile. Null draws a hatched half: there is no value on that side. */
export function Pair(props: { a: string | null; b: string | null }) {
  return (
    <span class="tokens-pair">
      <span class={props.a === null ? 'is-none' : undefined} style={props.a === null ? undefined : { background: props.a }} />
      <span class={props.b === null ? 'is-none' : undefined} style={props.b === null ? undefined : { background: props.b }} />
    </span>
  );
}

/** A short value (a number, "Aa", "on") in the place a swatch would take. */
export function ValueTile(props: { children?: ComponentChildren }) {
  return <span class="tokens-value">{props.children}</span>;
}

/** A problem with a full sentence for a reason. Unlike a kit row, the text wraps. */
export function Issue(props: { title: string; reason: string }) {
  return (
    <div class="tokens-issue">
      <Icon name="alert" size={14} />
      <span class="tokens-issue-text">
        <span class="k-labeltext">{props.title}</span>
        <span class="k-muted">{props.reason}</span>
      </span>
    </div>
  );
}

/** Options pinned above the footer. Each DockLine is one line of controls. */
export function Dock(props: { children?: ComponentChildren }) {
  return <div class="tokens-dock">{props.children}</div>;
}

export function DockLine(props: { children?: ComponentChildren }) {
  return <div class="tokens-dock-line">{props.children}</div>;
}
