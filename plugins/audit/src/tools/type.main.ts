// Type audit, sandbox side: reads every run of every visible text layer in scope and hands the tally to the panel.
import type { ScopeArg } from '../lib/scope';
import { createTally, summarizeType, type LineHeightValue, type TypeResult } from '../lib/typeaudit';
import { breathe, isGenerated, newPace, resolveScope, walkScope } from './common.main';

function lineHeightOf(lh: LineHeight): LineHeightValue {
  return lh.unit === 'AUTO' ? { unit: 'AUTO' } : { unit: lh.unit, value: lh.value };
}

export const typeHandlers = {
  'type.scan': async (p: { scope: ScopeArg }): Promise<TypeResult> => {
    const { roots, info } = await resolveScope(p.scope);
    const tally = createTally();
    const styleNames = new Map<string, string | null>();
    let textLayers = 0;
    let hidden = 0;

    // Style names are looked up once each. A style that cannot be found still counts as a style.
    const styleName = async (id: string): Promise<string | null> => {
      if (id === '') return null;
      if (!styleNames.has(id)) {
        const style = await figma.getStyleByIdAsync(id);
        styleNames.set(id, style ? style.name : 'Unknown style');
      }
      return styleNames.get(id) as string | null;
    };

    const pace = newPace();
    for (const node of walkScope(roots, pace)) {
      await breathe(pace);
      if (isGenerated(node)) {
        pace.skip = true;
        continue;
      }
      if (!node.visible) {
        if (node.type === 'TEXT') hidden++;
        pace.skip = true;
        continue;
      }
      if (node.type !== 'TEXT') continue;
      textLayers++;
      const missingFont = node.hasMissingFont;
      const runs = node.characters.length > 0 ? node.getStyledTextSegments(['fontName', 'fontSize', 'lineHeight', 'textStyleId']) : [];
      const inked = runs.filter((run) => run.characters.trim() !== '');
      if (inked.length === 0) {
        // Empty or blank text still carries a font. Read it off the layer when it is uniform.
        if (node.fontName === figma.mixed || node.fontSize === figma.mixed || node.lineHeight === figma.mixed || node.textStyleId === figma.mixed) continue;
        tally.add({ layerId: node.id, family: node.fontName.family, style: node.fontName.style, size: node.fontSize, lineHeight: lineHeightOf(node.lineHeight), styleName: await styleName(node.textStyleId), missingFont });
        continue;
      }
      for (const run of inked) {
        tally.add({ layerId: node.id, family: run.fontName.family, style: run.fontName.style, size: run.fontSize, lineHeight: lineHeightOf(run.lineHeight), styleName: await styleName(run.textStyleId), missingFont });
      }
    }

    const rows = tally.rows();
    return { scope: info, rows, summary: summarizeType(rows, textLayers), hidden };
  },
};
