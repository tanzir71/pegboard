// Putting marks on top of pixels: dots and strokes with soft edges. They change colour, never alpha.

/** A round dab of colour. Dabs smaller than a pixel stay faint instead of vanishing. */
export function dab(data: Uint8ClampedArray, width: number, height: number, x: number, y: number, radius: number, r: number, g: number, b: number, strength = 1): void {
  const y1 = Math.min(height - 1, Math.floor(y + radius + 0.5));
  const x1 = Math.min(width - 1, Math.floor(x + radius + 0.5));
  const most = strength * Math.min(1, radius * 2);
  for (let py = Math.max(0, Math.floor(y - radius - 0.5)); py <= y1; py++) {
    const dy = py + 0.5 - y;
    for (let px = Math.max(0, Math.floor(x - radius - 0.5)); px <= x1; px++) {
      const dx = px + 0.5 - x;
      const cover = radius + 0.5 - Math.sqrt(dx * dx + dy * dy);
      if (cover <= 0) continue;
      const k = cover < 1 ? cover * most : most;
      const i = (py * width + px) * 4;
      data[i] += (r - data[i]) * k;
      data[i + 1] += (g - data[i + 1]) * k;
      data[i + 2] += (b - data[i + 2]) * k;
    }
  }
}
