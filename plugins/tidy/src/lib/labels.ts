// Small wording helpers used by several tools.

/** "COMPONENT_SET" -> "Component set". */
export function typeLabel(type: string): string {
  const s = type.toLowerCase().replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** 12345 -> "12,345". Negative numbers and decimals keep their sign and fraction. */
export function formatCount(n: number): string {
  const [whole, fraction] = String(Math.abs(n)).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',');
  return (n < 0 ? '-' : '') + grouped + (fraction ? `.${fraction}` : '');
}

/** "12 layers", "1 layer", "1,204 layers". */
export function countOf(n: number, singular: string, plural?: string): string {
  return `${formatCount(n)} ${n === 1 ? singular : plural ?? singular + 's'}`;
}

/** Join sentence parts with " · ", leaving out empty ones. */
export function dots(parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' · ');
}
