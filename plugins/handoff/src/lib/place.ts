// Finds room on the canvas for something new. Pure.

export interface PlacedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The first place at or to the right of `want` where it keeps `gap` clear of every other box, level with where it was
 * wanted. Each box it runs into moves it past that box, so it ends after one round per box at most.
 */
export function clearSpot(want: PlacedBox, others: ReadonlyArray<PlacedBox>, gap: number): { x: number; y: number } {
  const row = others
    .filter((o) => o.y < want.y + want.height && want.y < o.y + o.height)
    .slice()
    .sort((a, b) => a.x - b.x);
  let x = want.x;
  for (const o of row) if (o.x < x + want.width + gap && x < o.x + o.width) x = Math.ceil(o.x + o.width + gap);
  return { x, y: want.y };
}
