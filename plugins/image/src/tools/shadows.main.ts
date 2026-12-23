// Shadows, sandbox side: writes a stack of shadows to the selected layers and, when asked, to a local effect style.
import type { ShadowEffect } from '../lib/shadows';

export interface ShadowsApplied {
  /** Layers that got the shadows. */
  applied: number;
  /** Of those, layers linked to the saved style. */
  linked: number;
  /** Selected layers that cannot have effects. */
  skipped: number;
  /** Layers where Figma only accepted the shadows without spread. */
  withoutSpread: number;
  /** Name of the effect style that was created or updated. Empty when none was asked for. */
  style: string;
  /** True when the style already existed and was updated. */
  styleUpdated: boolean;
}

const isShadow = (effect: Effect) => effect.type === 'DROP_SHADOW' || effect.type === 'INNER_SHADOW';

/** Rebuild the effects from plain numbers, so nothing odd from the UI reaches the file. */
function toFigmaEffects(effects: ShadowEffect[], spread: boolean): Effect[] {
  const clamp01 = (n: number) => Math.min(1, Math.max(0, Number(n) || 0));
  return effects.slice(0, 8).map((e): Effect => ({
    type: e.type === 'INNER_SHADOW' ? 'INNER_SHADOW' : 'DROP_SHADOW',
    color: { r: clamp01(e.color.r), g: clamp01(e.color.g), b: clamp01(e.color.b), a: clamp01(e.color.a) },
    offset: { x: Number(e.offset.x) || 0, y: Number(e.offset.y) || 0 },
    radius: Math.max(0, Number(e.radius) || 0),
    spread: spread ? Number(e.spread) || 0 : 0,
    visible: true,
    blendMode: 'NORMAL',
  }));
}

export const shadowsHandlers = {
  /**
   * Put the shadows on every selected layer. 'replace' swaps the layer's existing drop and inner shadows and keeps
   * its blurs; 'add' keeps everything and appends. With a `styleName`, a local effect style of that name is created
   * or updated; layers that end up with nothing but these shadows are linked to it.
   * Works with nothing selected when a style name is given: then only the style is saved.
   */
  'shadows.apply': async (p: { effects: ShadowEffect[]; mode: 'replace' | 'add'; styleName: string }): Promise<ShadowsApplied> => {
    const selection = figma.currentPage.selection.slice();
    const styleName = (p.styleName || '').trim();
    if (selection.length === 0 && !styleName) throw new Error('Select a layer first, or name a style to save the shadow as.');
    if (!p.effects || p.effects.length === 0) throw new Error('There is no shadow to apply.');

    const shadows = toFigmaEffects(p.effects, true);
    const flat = toFigmaEffects(p.effects, false);
    const result: ShadowsApplied = { applied: 0, linked: 0, skipped: 0, withoutSpread: 0, style: '', styleUpdated: false };

    let style: EffectStyle | null = null;
    if (styleName) {
      const styles = await figma.getLocalEffectStylesAsync();
      for (const s of styles) if (s.name === styleName) style = s;
      result.styleUpdated = style !== null;
      if (!style) {
        style = figma.createEffectStyle();
        style.name = styleName;
      }
      style.effects = shadows;
      result.style = styleName;
    }

    for (const node of selection) {
      if (!('effects' in node)) {
        result.skipped++;
        continue;
      }
      const kept = p.mode === 'add' ? node.effects.slice() : node.effects.filter((e) => !isShadow(e));
      try {
        node.effects = kept.concat(shadows);
      } catch (_e) {
        try {
          node.effects = kept.concat(flat);
          result.withoutSpread++;
        } catch (_e2) {
          result.skipped++;
          continue;
        }
      }
      result.applied++;
      if (style && kept.length === 0 && 'setEffectStyleIdAsync' in node) {
        try {
          await node.setEffectStyleIdAsync(style.id);
          result.linked++;
        } catch (_e) {
          // The layer keeps the same shadows, just not linked to the style.
        }
      }
    }

    figma.commitUndo();
    return result;
  },
};
