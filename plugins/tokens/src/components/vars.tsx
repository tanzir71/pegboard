// How a variable that is known by its id is drawn and written out, for the panels that work on the file's own
// variables: Bulk edit, Usage, Modes and Rebind.
import { Icon, IconTile } from '@ofp/kit';
import { num, pluralize, rgbToHex } from '@ofp/shared';
import { SCOPES } from '../lib/bulk';
import { paintCss, shadowCss, type StyleSpec } from '../lib/stylespec';
import type { StyleInfo } from '../lib/usage';
import { refName, resolveVar, type VarIndex, type VarType, type VarValue } from '../lib/vars';
import { Pair, ValueTile } from './parts';
import { colorText } from './values';

/** The CSS colour a value shows as in a mode, following references. Null when it is not a colour. */
export function varCss(ix: VarIndex, value: VarValue | null | undefined, modeName: string): string | null {
  const plain = resolveVar(ix, value || undefined, modeName);
  return plain && plain.kind === 'color' ? rgbToHex(plain.color) : null;
}

/** A value as one short piece of text. A reference is the name it points to. */
export function varText(ix: VarIndex, value: VarValue | null | undefined): string {
  if (!value) return 'No value';
  if (value.kind === 'color') return colorText(value.color);
  if (value.kind === 'number') return num(value.value, 3);
  if (value.kind === 'boolean') return value.value ? 'true' : 'false';
  if (value.kind === 'string') return value.value === '' ? '(empty)' : value.value;
  return value.kind === 'alias' ? refName(ix, value.id) : value.text;
}

/** What to put in the box when a cell is opened for typing. */
export function varInput(ix: VarIndex, value: VarValue | undefined): string {
  if (!value) return '';
  if (value.kind === 'color') return rgbToHex(value.color);
  if (value.kind === 'string') return value.value;
  if (value.kind === 'other') return '';
  return value.kind === 'alias' ? (ix.byId.has(value.id) ? `{${refName(ix, value.id)}}` : '') : varText(ix, value);
}

const short = (plain: VarValue): string => (plain.kind === 'number' ? num(plain.value, 1) : plain.kind === 'boolean' ? (plain.value ? 'on' : 'off') : 'Aa');

/** A swatch, or the value itself in the place a swatch would take. */
export function VarLead(props: { ix: VarIndex; value: VarValue | null | undefined; mode: string; type?: VarType }) {
  const css = varCss(props.ix, props.value, props.mode);
  if (css !== null) return <span class="tokens-dab" style={{ background: css }} />;
  const plain = resolveVar(props.ix, props.value || undefined, props.mode);
  if (plain) return <ValueTile>{short(plain)}</ValueTile>;
  if (props.type === 'color') return <span class="tokens-dab is-none" />;
  return <IconTile icon="variable" tone="neutral" />;
}

/** The value before and after, in one tile. */
export function VarPair(props: { ix: VarIndex; from: VarValue | null | undefined; to: VarValue | null | undefined; mode: string }) {
  const a = varCss(props.ix, props.from, props.mode);
  const b = varCss(props.ix, props.to, props.mode);
  return a !== null || b !== null ? <Pair a={a} b={b} /> : <VarLead ix={props.ix} value={props.to || props.from} mode={props.mode} />;
}

/** What a style looks like: its paint, its shadow on a small plate, or its size. */
export function StyleLead(props: { kind: StyleInfo['kind']; preview: StyleInfo['preview'] | null }) {
  const css = props.preview ? props.preview.css : undefined;
  if (props.kind === 'paint') return <span class={css ? 'tokens-dab' : 'tokens-dab is-none'} style={css ? { background: css } : undefined} />;
  if (props.kind === 'effect')
    return (
      <span class="tokens-plate">
        <span style={css ? { boxShadow: css } : undefined} />
      </span>
    );
  if (props.kind === 'text') return <ValueTile>Ag</ValueTile>;
  return <IconTile icon="grid" tone="neutral" />;
}

/** "Text fill, Stroke", "Everywhere" or "Nowhere". */
export function scopeText(type: VarType, scopes: ReadonlyArray<string>): string {
  if (scopes.length === 0) return 'Nowhere';
  if (scopes.indexOf('ALL_SCOPES') !== -1) return 'Everywhere';
  if (scopes.indexOf('ALL_FILLS') !== -1) return ['All fills'].concat(scopes.length > 1 ? [scopeText(type, scopes.filter((s) => s !== 'ALL_FILLS'))] : []).join(', ');
  const known = type === 'color' || type === 'number' || type === 'string' ? SCOPES[type] : [];
  const labels = scopes.map((s) => (known.find((o) => o.id === s) || { label: s.toLowerCase().replace(/_/g, ' ') }).label);
  return labels.length > 3 ? `${labels.slice(0, 2).join(', ')} and ${labels.length - 2} more` : labels.join(', ');
}

/** A button that shows more rows of a long list. */
export function More(props: { shown: number; total: number; onMore: () => void }) {
  if (props.total <= props.shown) return null;
  return (
    <button type="button" class="tokens-more" onClick={props.onMore}>
      <Icon name="chevron-down" size={12} />
      Show {Math.min(200, props.total - props.shown)} more of {pluralize(props.total, 'row')}
    </button>
  );
}

const LINE = (l: Extract<StyleSpec, { kind: 'text' }>['lineHeight']) => (l.unit === 'AUTO' ? '' : ` / ${num(l.value, 1)}${l.unit === 'PERCENT' ? '%' : ''}`);

/** A style that is about to be written, drawn from its description. */
export function SpecLead(props: { spec: StyleSpec }) {
  const { spec } = props;
  if (spec.kind === 'text') return <ValueTile>{num(spec.size, 1)}</ValueTile>;
  return <StyleLead kind={spec.kind} preview={{ css: spec.kind === 'paint' ? paintCss(spec) : shadowCss(spec.shadows), note: '' }} />;
}
export function specText(spec: StyleSpec): string {
  if (spec.kind === 'text') return `${spec.family} ${spec.style || spec.weight} · ${num(spec.size, 1)}${LINE(spec.lineHeight)}`;
  if (spec.kind === 'effect') return pluralize(spec.shadows.length, 'shadow');
  return spec.paint.type === 'solid' ? colorText(spec.paint.color) : `${spec.paint.type === 'linear' ? 'Linear' : 'Radial'} gradient, ${spec.paint.stops.length} stops`;
}
/** How many of a style's fields follow a variable. */
export function specBinds(spec: StyleSpec): number {
  if (spec.kind === 'text') return Object.keys(spec.bind).length;
  if (spec.kind === 'effect') return spec.shadows.reduce((sum, s) => sum + Object.keys(s.bind).length, 0);
  return spec.paint.type === 'solid' ? (spec.paint.bind ? 1 : 0) : spec.paint.stops.filter((s) => s.bind).length;
}
