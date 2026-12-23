// Small pictures for Audit's rows that the kit does not have: a text sample, a target sketch, a tab-stop number,
// a line set in a layer's own type and a colour strip. Colours set inline here are the person's own data; everything else is a kit variable.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { Button, Empty, Progress } from '@ofp/kit';
import { thousands } from '../lib/scope';
import { sizeSketch, specimenSize, weightOf } from './model';

/** "Aa" in a layer's real text colour on its real background. */
export function Sample(props: { fg: string; bg: string }) {
  return (
    <span class="audit-sample" style={{ color: props.fg, background: props.bg }} aria-hidden="true">
      Aa
    </span>
  );
}

/** An icon as a dot, or a control as an outlined box, in its real colour on its real background. */
export function ShapeTile(props: { kind: 'icon' | 'edge'; fg: string; bg: string }) {
  return (
    <span class="audit-sample" style={{ background: props.bg }} aria-hidden="true">
      <span class={`audit-shape is-${props.kind}`} style={props.kind === 'icon' ? { background: props.fg } : { borderColor: props.fg }} />
    </span>
  );
}

/** A target drawn to scale against the dashed minimum square. */
export function SizeTile(props: { width: number; height: number; min: number; ok: boolean }) {
  const box = sizeSketch(props.width, props.height, props.min);
  return (
    <span class={props.ok ? 'audit-size is-ok' : 'audit-size'} aria-hidden="true">
      <span class="audit-size-box" style={{ width: `${box.width}px`, height: `${box.height}px` }} />
      <span class="audit-size-min" />
    </span>
  );
}

/** Two blocks with a gap, for a pair of targets that crowd each other. */
export function GapTile() {
  return (
    <span class="audit-gap" aria-hidden="true">
      <span />
      <span />
    </span>
  );
}

/** The position of a stop in the tab order. */
export function NumberTile(props: { n: number }) {
  return <span class="audit-num">{props.n}</span>;
}

/** A layer's own number, such as a padding of 17, where other rows show a colour. */
export function ValueTile(props: { children?: ComponentChildren }) {
  return <span class="audit-value">{props.children}</span>;
}

/** A name set in its own family, weight and size, up to 24 px, so a list of them reads like a type scale. */
export function Specimen(props: { family: string; style: string; size: number; children?: ComponentChildren }) {
  const italic = /italic|oblique/i.test(props.style);
  return (
    <span
      class="audit-specimen"
      style={{ fontFamily: `"${props.family.replace(/"/g, '')}", var(--font-sans)`, fontWeight: String(weightOf(props.style)), fontSize: `${specimenSize(props.size)}px`, fontStyle: italic ? 'italic' : 'normal' }}
    >
      {props.children}
    </span>
  );
}

/** A row of flat colour blocks. */
export function Strip(props: { colors: ReadonlyArray<string> }) {
  return (
    <span class="audit-strip" aria-hidden="true">
      {props.colors.map((c, i) => (
        <span key={i} style={{ background: c }} />
      ))}
    </span>
  );
}

/** The block at the top of a panel: the readout, its bar and the filters. */
export function Top(props: { children?: ComponentChildren }) {
  return <div class="audit-top">{props.children}</div>;
}

const STEP = 200;

/** A list that can run to thousands of rows: the first 200, and a button for the next ones, so clicking a row stays quick. */
export function LongList<T>(props: { items: ReadonlyArray<T>; row: (item: T) => ComponentChildren }) {
  const [limit, setLimit] = useState(STEP);
  const rest = props.items.length - limit;
  return (
    <>
      {props.items.slice(0, limit).map(props.row)}
      {rest > 0 && (
        <div class="audit-more">
          <span class="k-muted k-grow">
            {thousands(limit)} of {thousands(props.items.length)} shown
          </span>
          <Button size="s" onClick={() => setLimit(limit + STEP)}>
            Show {Math.min(STEP, rest)} more
          </Button>
        </div>
      )}
    </>
  );
}

/** What a panel shows before its first scan answers. */
export function Loading(props: { text: string; part?: number }) {
  return (
    <div class="audit-top">
      <span class="k-muted">{props.text}</span>
      <Progress value={props.part} />
    </div>
  );
}

/** A scan that failed with nothing older to show. */
export function Failed(props: { title: string; error: string; onRetry: () => void }) {
  return (
    <Empty icon="alert" title={props.title} hint={props.error}>
      <Button size="s" icon="refresh" onClick={props.onRetry}>
        Try again
      </Button>
    </Empty>
  );
}
