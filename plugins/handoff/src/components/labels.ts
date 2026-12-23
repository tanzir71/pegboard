// Keeps the labels of a small drawing from piling up. Pure.
export interface PlacedLabel {
  text: string;
  /** Centre of the label, in the drawing's pixels. */
  x: number;
  y: number;
}

/** Roughly how wide a 9 px label is, padding included. */
export const labelWidth = (text: string) => text.length * 5.5 + 6;
export const LABEL_HEIGHT = 12;

/** The labels that fit without touching one that came before. Earlier labels win. */
export function withoutOverlap(labels: ReadonlyArray<PlacedLabel>): PlacedLabel[] {
  const kept: PlacedLabel[] = [];
  for (const l of labels) {
    const hit = kept.some((k) => Math.abs(k.x - l.x) < (labelWidth(k.text) + labelWidth(l.text)) / 2 + 1 && Math.abs(k.y - l.y) < LABEL_HEIGHT + 1);
    if (!hit) kept.push(l);
  }
  return kept;
}
