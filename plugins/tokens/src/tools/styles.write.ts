// Creates or updates styles from plain descriptions, by name, so running a tool twice never leaves two of anything.
import type { Problem } from '../lib/plan';
import { gradientTransform, pickFontStyle, type EffectSpec, type PaintSpec, type ShadowField, type StyleNames, type StyleSpec, type TextBindField, type TextSpec, type VarRef } from '../lib/stylespec';
import { errorText } from './shared.main';

export interface StyleResult {
  created: number;
  updated: number;
  /** Fields that now follow a variable. */
  bound: number;
  skipped: Problem[];
}

export async function readStyleNames(): Promise<StyleNames> {
  const names = (list: ReadonlyArray<BaseStyle>) => list.map((s) => s.name);
  return { text: names(await figma.getLocalTextStylesAsync()), effect: names(await figma.getLocalEffectStylesAsync()), paint: names(await figma.getLocalPaintStylesAsync()) };
}

/** Looks a variable up by collection and name: first what this run wrote, then what the file had. */
export async function variableFinder(written: ReadonlyMap<string, Variable>): Promise<(ref: VarRef) => Variable | null> {
  const names = new Map<string, string>();
  for (const c of await figma.variables.getLocalVariableCollectionsAsync()) names.set(c.id, c.name);
  const all = new Map<string, Variable>();
  for (const v of await figma.variables.getLocalVariablesAsync()) {
    const key = `${names.get(v.variableCollectionId)}\n${v.name}`;
    if (!all.has(key)) all.set(key, v);
  }
  return (ref) => {
    const key = `${ref.collection}\n${ref.name}`;
    return written.get(key) || all.get(key) || null;
  };
}

const SHADOW_FIELD: Record<ShadowField, VariableBindableEffectField> = { color: 'color', x: 'offsetX', y: 'offsetY', blur: 'radius', spread: 'spread' };
const TEXT_FIELDS: TextBindField[] = ['fontFamily', 'fontStyle', 'fontWeight', 'fontSize', 'lineHeight', 'letterSpacing', 'paragraphSpacing', 'paragraphIndent'];

export async function applyStyles(specs: ReadonlyArray<StyleSpec>, find: (ref: VarRef) => Variable | null): Promise<StyleResult> {
  const result: StyleResult = { created: 0, updated: 0, bound: 0, skipped: [] };
  if (specs.length === 0) return result;
  const byName = <T extends BaseStyle>(list: T[]) => {
    const map = new Map<string, T>();
    for (const s of list) if (!map.has(s.name)) map.set(s.name, s);
    return map;
  };
  const paints = byName(await figma.getLocalPaintStylesAsync());
  const texts = byName(await figma.getLocalTextStylesAsync());
  const effects = byName(await figma.getLocalEffectStylesAsync());

  let fonts: Map<string, { family: string; styles: string[] }> | null = null;
  const family = async (name: string) => {
    if (!fonts) {
      fonts = new Map();
      for (const f of await figma.listAvailableFontsAsync()) {
        const key = f.fontName.family.toLowerCase();
        const hit = fonts.get(key);
        if (hit) hit.styles.push(f.fontName.style);
        else fonts.set(key, { family: f.fontName.family, styles: [f.fontName.style] });
      }
    }
    return fonts.get(name.toLowerCase()) || null;
  };

  const writePaint = (spec: PaintSpec): (() => void) => {
    let paint: Paint;
    const p = spec.paint;
    if (p.type === 'solid') {
      const variable = p.bind ? find(p.bind) : null;
      // The alpha goes in even with a variable: when a style is written again with the same one, Figma keeps what it is given.
      const plain: SolidPaint = { type: 'SOLID', color: { r: p.color.r, g: p.color.g, b: p.color.b }, opacity: p.color.a };
      paint = variable ? figma.variables.setBoundVariableForPaint(plain, 'color', variable) : plain;
      if (variable) result.bound++;
    } else {
      const stops = p.stops.map((s): ColorStop => {
        const variable = s.bind ? find(s.bind) : null;
        if (!variable) return { position: s.position, color: s.color };
        result.bound++;
        return { position: s.position, color: s.color, boundVariables: { color: figma.variables.createVariableAlias(variable) } };
      });
      paint = { type: p.type === 'linear' ? 'GRADIENT_LINEAR' : 'GRADIENT_RADIAL', gradientTransform: p.type === 'linear' ? gradientTransform(p.angle) : [[1, 0, 0], [0, 1, 0]], gradientStops: stops };
    }
    return () => {
      let style = paints.get(spec.name);
      if (!style) {
        style = figma.createPaintStyle();
        style.name = spec.name;
        paints.set(spec.name, style);
        result.created++;
      } else result.updated++;
      style.paints = [paint];
      if (spec.description !== '') style.description = spec.description;
    };
  };

  const writeEffect = (spec: EffectSpec): (() => void) => {
    const list = spec.shadows.map((s): Effect => {
      let effect: Effect = { type: s.inner ? 'INNER_SHADOW' : 'DROP_SHADOW', color: { r: s.color.r, g: s.color.g, b: s.color.b, a: s.color.a }, offset: { x: s.x, y: s.y }, radius: s.blur, spread: s.spread, visible: true, blendMode: 'NORMAL' };
      for (const field of Object.keys(s.bind) as ShadowField[]) {
        const variable = find(s.bind[field] as VarRef);
        if (!variable) continue;
        effect = figma.variables.setBoundVariableForEffect(effect, SHADOW_FIELD[field], variable);
        result.bound++;
      }
      return effect;
    });
    return () => {
      let style = effects.get(spec.name);
      if (!style) {
        style = figma.createEffectStyle();
        style.name = spec.name;
        effects.set(spec.name, style);
        result.created++;
      } else result.updated++;
      style.effects = list;
      if (spec.description !== '') style.description = spec.description;
    };
  };

  const writeText = async (spec: TextSpec): Promise<void> => {
    const hit = await family(spec.family);
    if (!hit) {
      result.skipped.push({ name: spec.name, reason: `Uses the font ${spec.family}, which is not installed` });
      return;
    }
    const fontName = { family: hit.family, style: pickFontStyle(hit.styles, spec.style, spec.weight) as string };
    await figma.loadFontAsync(fontName);
    let style = texts.get(spec.name);
    if (style) {
      // Editing a text style needs the font it has now as well.
      if (style.fontName.family !== fontName.family || style.fontName.style !== fontName.style) await figma.loadFontAsync(style.fontName);
      const bound = style.boundVariables || {};
      for (const field of TEXT_FIELDS) if (bound[field] && !spec.bind[field]) style.setBoundVariable(field, null);
      result.updated++;
    } else {
      style = figma.createTextStyle();
      style.name = spec.name;
      texts.set(spec.name, style);
      result.created++;
    }
    style.fontName = fontName;
    style.fontSize = spec.size;
    style.lineHeight = spec.lineHeight;
    style.letterSpacing = spec.letterSpacing;
    if (spec.paragraphSpacing !== undefined) style.paragraphSpacing = spec.paragraphSpacing;
    if (spec.paragraphIndent !== undefined) style.paragraphIndent = spec.paragraphIndent;
    if (spec.textCase !== undefined) style.textCase = spec.textCase;
    if (spec.decoration !== undefined) style.textDecoration = spec.decoration;
    if (spec.description !== '') style.description = spec.description;
    for (const field of TEXT_FIELDS) {
      const ref = spec.bind[field];
      const variable = ref ? find(ref) : null;
      if (!variable) continue;
      try {
        style.setBoundVariable(field, variable);
        result.bound++;
      } catch (err) {
        result.skipped.push({ name: spec.name, reason: `Could not tie its ${field.replace(/([A-Z])/g, ' $1').toLowerCase()} to ${variable.name}: ${errorText(err)}` });
      }
    }
  };

  for (const spec of specs) {
    if (spec.name.trim() === '') {
      result.skipped.push({ name: '(no name)', reason: 'Has no name' });
      continue;
    }
    try {
      if (spec.kind === 'text') await writeText(spec);
      else (spec.kind === 'paint' ? writePaint(spec) : writeEffect(spec))();
    } catch (err) {
      result.skipped.push({ name: spec.name, reason: `Figma did not accept it: ${errorText(err)}` });
    }
  }
  return result;
}
