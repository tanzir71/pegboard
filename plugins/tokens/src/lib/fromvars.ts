// Styles from variables that are already there: a colour style per colour, a text style per size or per group that
// describes a text style between its members, and an effect style per group that describes a shadow.
import { words } from '@ofp/shared';
import type { ShadowField, StyleSpec, TextBindField, TextSpec, VarRef } from './stylespec';
import { weightFromStyle } from './model';
import { groupOf, indexVars, leafOf, resolveVar, type VarFile, type VarInfo, type VarValue } from './vars';

export interface FromVarsOptions {
  /** Goes in front of every style name: "Color/". '' uses the variable's own name. */
  prefix: string;
  /** Used where the variables name no font. */
  family: string;
}

export interface FromVars {
  paint: StyleSpec[];
  text: StyleSpec[];
  effect: StyleSpec[];
}

/** What a number or text variable sets in a text style, by its scope first and its name second. */
export function textRole(v: VarInfo): TextBindField | null {
  const only = v.scopes.length === 1 ? v.scopes[0] : '';
  const byScope: Record<string, TextBindField> = { FONT_SIZE: 'fontSize', LINE_HEIGHT: 'lineHeight', LETTER_SPACING: 'letterSpacing', FONT_WEIGHT: 'fontWeight', FONT_FAMILY: 'fontFamily', FONT_STYLE: 'fontStyle', PARAGRAPH_SPACING: 'paragraphSpacing', PARAGRAPH_INDENT: 'paragraphIndent' };
  if (byScope[only]) return v.type === 'string' && byScope[only] === 'fontWeight' ? 'fontStyle' : byScope[only];
  // A scope that points elsewhere, such as corner radius, settles it.
  if (only !== '' && only !== 'ALL_SCOPES') return null;
  const w = words(leafOf(v.name));
  const has = (...names: string[]) => names.some((n) => w.indexOf(n) !== -1);
  if (v.type === 'string') return has('family', 'font', 'typeface') && !has('style', 'weight') ? 'fontFamily' : has('style', 'weight') ? 'fontStyle' : null;
  if (v.type !== 'number') return null;
  if ((has('line') && has('height')) || has('leading')) return 'lineHeight';
  if ((has('letter') && has('spacing')) || has('tracking')) return 'letterSpacing';
  if (has('weight')) return 'fontWeight';
  if (has('paragraph')) return has('indent') ? 'paragraphIndent' : 'paragraphSpacing';
  return has('size') ? 'fontSize' : null;
}

function shadowRole(v: VarInfo): ShadowField | null {
  const w = words(leafOf(v.name));
  const has = (...names: string[]) => names.some((n) => w.indexOf(n) !== -1);
  if (v.type === 'color') return has('color', 'colour') ? 'color' : null;
  if (v.type !== 'number') return null;
  if (has('blur')) return 'blur';
  if (has('spread')) return 'spread';
  if (has('x')) return 'x';
  return has('y') ? 'y' : null;
}

export function stylesFromVariables(file: VarFile, collectionId: string, options: FromVarsOptions): FromVars {
  const ix = indexVars(file);
  const collection = ix.collections.get(collectionId);
  const out: FromVars = { paint: [], text: [], effect: [] };
  if (!collection) return out;
  const first = collection.modes.find((m) => m.id === collection.defaultModeId);
  const plain = (v: VarInfo): VarValue | null => resolveVar(ix, v.values[collection.defaultModeId], first ? first.name : '');
  const ref = (v: VarInfo): VarRef => ({ collection: collection.name, name: v.name });
  const styleName = (name: string) => (options.prefix.trim() === '' ? name : `${options.prefix.trim().replace(/\/+$/, '')}/${name}`);

  const groups = new Map<string, VarInfo[]>();
  const own = file.variables.filter((v) => v.collectionId === collectionId);
  for (const v of own) {
    const g = groupOf(v.name);
    const list = groups.get(g);
    if (list) list.push(v);
    else groups.set(g, [v]);
  }

  const inShadow = new Set<string>();
  groups.forEach((members, name) => {
    if (name === '') return;
    const parts: Partial<Record<ShadowField, VarInfo>> = {};
    for (const v of members) {
      const role = shadowRole(v);
      if (role && !parts[role]) parts[role] = v;
    }
    if (!parts.blur || !parts.color || !parts.y) return;
    const number = (v: VarInfo | undefined) => {
      const value = v ? plain(v) : null;
      return value && value.kind === 'number' ? value.value : 0;
    };
    const color = plain(parts.color);
    const bind: Partial<Record<ShadowField, VarRef>> = {};
    for (const role of Object.keys(parts) as ShadowField[]) {
      bind[role] = ref(parts[role] as VarInfo);
      inShadow.add((parts[role] as VarInfo).id);
    }
    out.effect.push({
      kind: 'effect',
      name: styleName(name),
      description: '',
      shadows: [{ inner: false, x: number(parts.x), y: number(parts.y), blur: Math.max(0, number(parts.blur)), spread: number(parts.spread), color: color && color.kind === 'color' ? color.color : { r: 0, g: 0, b: 0, a: 0.2 }, bind }],
    });
  });

  for (const v of own) {
    if (v.type !== 'color' || inShadow.has(v.id)) continue;
    const value = plain(v);
    if (value && value.kind === 'color') out.paint.push({ kind: 'paint', name: styleName(v.name), description: v.description, paint: { type: 'solid', color: value.color, bind: ref(v) } });
  }

  const roles = new Map<string, TextBindField>();
  for (const v of own) {
    const role = textRole(v);
    if (role) roles.set(v.id, role);
  }
  const make = (name: string, parts: Partial<Record<TextBindField, VarInfo>>): TextSpec => {
    const spec: TextSpec = { kind: 'text', name: styleName(name), description: '', family: options.family, style: '', weight: 400, size: 16, lineHeight: { unit: 'AUTO' }, letterSpacing: { unit: 'PIXELS', value: 0 }, bind: {} };
    for (const role of Object.keys(parts) as TextBindField[]) {
      const v = parts[role] as VarInfo;
      const value = plain(v);
      if (!value) continue;
      if (value.kind === 'number') {
        if (role === 'fontSize') spec.size = Math.max(1, value.value);
        else if (role === 'fontWeight') spec.weight = value.value;
        // Written as a multiple, a line height cannot be bound: Figma reads the variable as pixels.
        else if (role === 'lineHeight' && value.value <= 4) {
          spec.lineHeight = { unit: 'PERCENT', value: Math.round(value.value * 10000) / 100 };
          continue;
        } else if (role === 'lineHeight') spec.lineHeight = { unit: 'PIXELS', value: value.value };
        else if (role === 'letterSpacing') spec.letterSpacing = { unit: 'PIXELS', value: value.value };
        else if (role === 'paragraphSpacing') spec.paragraphSpacing = value.value;
        else if (role === 'paragraphIndent') spec.paragraphIndent = value.value;
      } else if (value.kind === 'string') {
        if (role === 'fontFamily') spec.family = value.value.split(',')[0].replace(/^["']|["']$/g, '').trim();
        if (role === 'fontStyle') {
          spec.style = value.value;
          spec.weight = weightFromStyle(value.value);
        }
      }
      spec.bind[role] = ref(v);
    }
    return spec;
  };

  // A line height or a weight in a sister group with the same last word: "font-size/lg" and "line-height/lg".
  const sisters = new Map<string, VarInfo>();
  for (const v of own) {
    const role = roles.get(v.id);
    if (role && role !== 'fontSize') sisters.set(`${role}\n${leafOf(v.name)}`, v);
  }
  const families = own.filter((v) => roles.get(v.id) === 'fontFamily');
  groups.forEach((members, name) => {
    const sizes = members.filter((v) => roles.get(v.id) === 'fontSize');
    if (sizes.length === 0) return;
    if (sizes.length === 1 && members.length > 1 && name !== '') {
      const parts: Partial<Record<TextBindField, VarInfo>> = {};
      for (const v of members) {
        const role = roles.get(v.id);
        if (role && !parts[role]) parts[role] = v;
      }
      if (!parts.fontFamily && families.length === 1) parts.fontFamily = families[0];
      out.text.push(make(name, parts));
      return;
    }
    for (const size of sizes) {
      const leaf = leafOf(size.name);
      const parts: Partial<Record<TextBindField, VarInfo>> = { fontSize: size };
      for (const role of ['lineHeight', 'letterSpacing', 'fontWeight'] as TextBindField[]) {
        const hit = sisters.get(`${role}\n${leaf}`);
        if (hit) parts[role] = hit;
      }
      if (families.length === 1) parts.fontFamily = families[0];
      out.text.push(make(size.name, parts));
    }
  });
  return out;
}
