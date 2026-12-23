// Fonts, sandbox side: lists the fonts in a scope and replaces them range by range.
import { emit, insideInstance, pause } from '@ofp/sandbox';
import { fontKey, groupAvailable, tallyFonts, type AvailableFamily, type FamilyUse, type FontPair, type FontRef, type TextFonts } from '../lib/fonts';
import { outermost } from '../sandbox';

export type FontScope = 'page' | 'selection';

export interface FontScan {
  scope: FontScope;
  families: FamilyUse[];
  textLayers: number;
  /** Text layers inside instances. Listed, never changed. */
  inInstances: number;
  /** Text layers with at least one font that is not available. */
  missingLayers: number;
}

export interface FontReplaceDone {
  /** Text layers changed. */
  layers: number;
  /** Runs of text changed. One layer can hold several. */
  ranges: number;
  /** Local text styles changed. */
  textStyles: number;
  /** Layers inside instances that use the old font and were left alone. */
  inInstances: number;
  /** Layers or styles Figma refused to change. */
  failed: number;
}

function textNodes(scope: FontScope): TextNode[] {
  if (scope === 'page') return figma.currentPage.findAllWithCriteria({ types: ['TEXT'] });
  const out: TextNode[] = [];
  for (const root of outermost(figma.currentPage.selection)) {
    if (root.type === 'TEXT') {
      out.push(root);
    } else if ('findAllWithCriteria' in root) {
      for (const text of root.findAllWithCriteria({ types: ['TEXT'] })) out.push(text);
    }
  }
  return out;
}

const pick = (font: FontName): FontRef => ({ family: font.family, style: font.style });

/** Every font a text layer uses. Mixed text is walked run by run. */
function fontsOf(node: TextNode): FontRef[] {
  if (node.fontName !== figma.mixed) return [pick(node.fontName)];
  return node.getStyledTextSegments(['fontName']).map((segment) => pick(segment.fontName));
}

let cachedFonts: FontRef[] | null = null;

async function availableFonts(refresh: boolean): Promise<FontRef[]> {
  if (!cachedFonts || refresh) cachedFonts = (await figma.listAvailableFontsAsync()).map((font) => pick(font.fontName));
  return cachedFonts;
}

export const fontsHandlers = {
  /** Families and styles used in the scope, with layer counts and whether each font can be loaded. */
  'fonts.scan': async (p: { scope: FontScope }): Promise<FontScan> => {
    const nodes = textNodes(p.scope);
    const available = new Set<string>();
    for (const font of await availableFonts(true)) available.add(fontKey(font.family, font.style));
    const layers: TextFonts[] = [];
    let inInstances = 0;
    let missingLayers = 0;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const inInstance = insideInstance(node);
      if (inInstance) inInstances++;
      if (node.hasMissingFont) missingLayers++;
      layers.push({ fonts: fontsOf(node), inInstance });
      if (i % 300 === 299) {
        emit('fonts.progress', { done: i + 1, total: nodes.length });
        await pause();
      }
    }
    const styles = await figma.getLocalTextStylesAsync();
    const families = tallyFonts(
      layers,
      available,
      styles.map((style) => pick(style.fontName)),
    );
    return { scope: p.scope, families, textLayers: nodes.length, inInstances, missingLayers };
  },

  /** Every font this file can use, grouped by family. */
  'fonts.available': async (): Promise<AvailableFamily[]> => groupAvailable(await availableFonts(false)),

  /** Select the text layers that use a font. Pass style null for any style of the family. */
  'fonts.select': async (p: { scope: FontScope; family: string; style: string | null }): Promise<{ selected: number }> => {
    const hits = textNodes(p.scope).filter((node) => fontsOf(node).some((font) => font.family === p.family && (p.style === null || font.style === p.style)));
    if (hits.length === 0) return { selected: 0 };
    figma.currentPage.selection = hits;
    figma.viewport.scrollAndZoomIntoView(hits);
    return { selected: hits.length };
  },

  /**
   * Replace fonts by pairs. Only the new fonts have to load, which is why text set in a missing font can be replaced.
   * With `textStyles`, local text styles in an old font are changed first, so layers that use them follow and stay linked.
   */
  'fonts.replace': async (p: { scope: FontScope; pairs: FontPair[]; textStyles: boolean }): Promise<FontReplaceDone> => {
    if (p.pairs.length === 0) throw new Error('Pick a font to replace and a font to use instead.');
    const swaps: Record<string, FontName> = {};
    for (const pair of p.pairs) {
      const to: FontName = { family: pair.to.family, style: pair.to.style };
      try {
        await figma.loadFontAsync(to);
      } catch (_err) {
        throw new Error(`Could not load ${to.family} ${to.style}. Pick another font.`);
      }
      swaps[fontKey(pair.from.family, pair.from.style)] = to;
    }
    const swapFor = (font: FontName): FontName | undefined => swaps[fontKey(font.family, font.style)];
    const done: FontReplaceDone = { layers: 0, ranges: 0, textStyles: 0, inInstances: 0, failed: 0 };

    if (p.textStyles) {
      for (const style of await figma.getLocalTextStylesAsync()) {
        const to = swapFor(style.fontName);
        if (!to) continue;
        try {
          style.fontName = to;
          done.textStyles++;
        } catch (_err) {
          done.failed++;
        }
      }
    }

    const nodes = textNodes(p.scope);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const inInstance = insideInstance(node);
      let ranges = 0;
      try {
        const length = node.characters.length;
        if (node.fontName !== figma.mixed) {
          const to = swapFor(node.fontName);
          if (to) {
            if (inInstance) {
              done.inInstances++;
            } else {
              if (length > 0) node.setRangeFontName(0, length, to);
              else node.fontName = to;
              ranges = 1;
            }
          }
        } else {
          let uses = false;
          for (const segment of node.getStyledTextSegments(['fontName'])) {
            const to = swapFor(segment.fontName);
            if (!to) continue;
            uses = true;
            if (inInstance) break;
            node.setRangeFontName(segment.start, segment.end, to);
            ranges++;
          }
          if (uses && inInstance) done.inInstances++;
        }
      } catch (_err) {
        done.failed++;
      }
      if (ranges > 0) {
        done.layers++;
        done.ranges += ranges;
      }
      if (i % 200 === 199) {
        emit('fonts.progress', { done: i + 1, total: nodes.length });
        await pause();
      }
    }
    if (done.layers > 0 || done.textStyles > 0) figma.commitUndo();
    return done;
  },
};
