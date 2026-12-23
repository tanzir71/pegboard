/** A plain mouse wheel moves a strip of pictures sideways. */
export function sideways(e: WheelEvent) {
  const strip = e.currentTarget as HTMLElement;
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || strip.scrollWidth <= strip.clientWidth) return;
  strip.scrollLeft += e.deltaY;
  e.preventDefault();
}
