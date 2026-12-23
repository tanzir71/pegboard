// Export tokens, sandbox side: reads local variables and text styles into the neutral TokenSet.
import { weightFromStyle, type TextStyleToken, type Token, type TokenCollection, type TokenSet, type TokenSummary, type TokenType, type TokenValue } from '../lib/model';

// Variable types this tool writes. Newer types (easing, timing) are skipped until the token formats can hold them.
const TYPES: Partial<Record<VariableResolvedDataType, TokenType>> = { COLOR: 'color', FLOAT: 'number', STRING: 'string', BOOLEAN: 'boolean' };

function lineHeightCss(lh: LineHeight): string {
  if (lh.unit === 'AUTO') return 'normal';
  const v = Math.round(lh.value * 100) / 100;
  return lh.unit === 'PIXELS' ? `${v}px` : `${v}%`;
}

function letterSpacingCss(ls: LetterSpacing): string {
  if (ls.value === 0) return '0';
  return ls.unit === 'PIXELS' ? `${Math.round(ls.value * 100) / 100}px` : `${Math.round(ls.value * 100) / 10000}em`;
}

async function readTextStyles(): Promise<TextStyleToken[]> {
  const styles = await figma.getLocalTextStylesAsync();
  return styles.map((s) => ({
    name: s.name,
    fontFamily: s.fontName.family,
    fontStyle: s.fontName.style,
    fontWeight: weightFromStyle(s.fontName.style),
    fontSize: s.fontSize,
    lineHeight: lineHeightCss(s.lineHeight),
    letterSpacing: letterSpacingCss(s.letterSpacing),
  }));
}

export async function readTokenSet(collectionIds: string[] | null, withTextStyles: boolean): Promise<TokenSet> {
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const variables = await figma.variables.getLocalVariablesAsync();
  const byId = new Map<string, Variable>();
  for (const v of variables) byId.set(v.id, v);
  const collectionNames = new Map<string, string>();
  for (const c of collections) collectionNames.set(c.id, c.name);

  // Alias targets can live in a library. Look those up once and remember them.
  const aliasTarget = async (id: string): Promise<{ collection: string; name: string } | null> => {
    let target = byId.get(id) || null;
    if (!target) {
      target = await figma.variables.getVariableByIdAsync(id);
      if (target) byId.set(id, target);
    }
    if (!target) return null;
    let collection = collectionNames.get(target.variableCollectionId);
    if (collection === undefined) {
      const remote = await figma.variables.getVariableCollectionByIdAsync(target.variableCollectionId);
      collection = remote ? remote.name : '';
      collectionNames.set(target.variableCollectionId, collection);
    }
    return { collection, name: target.name };
  };

  const toValue = async (raw: VariableValue): Promise<TokenValue | null> => {
    if (typeof raw === 'number') return { kind: 'number', value: raw };
    if (typeof raw === 'string') return { kind: 'string', value: raw };
    if (typeof raw === 'boolean') return { kind: 'boolean', value: raw };
    if ('type' in raw && raw.type === 'VARIABLE_ALIAS') {
      const target = await aliasTarget(raw.id);
      return target ? { kind: 'alias', collection: target.collection, name: target.name } : null;
    }
    if ('r' in raw) return { kind: 'color', color: { r: raw.r, g: raw.g, b: raw.b, a: 'a' in raw ? raw.a : 1 } };
    return null;
  };

  const out: TokenCollection[] = [];
  for (const c of collections) {
    if (collectionIds && collectionIds.indexOf(c.id) === -1) continue;
    const tokens: Token[] = [];
    for (const id of c.variableIds) {
      const v = byId.get(id);
      const type = v ? TYPES[v.resolvedType] : undefined;
      if (!v || !type) continue;
      const values: Record<string, TokenValue> = {};
      for (const mode of c.modes) {
        const raw = v.valuesByMode[mode.modeId];
        const value = raw === undefined ? null : await toValue(raw);
        if (value) values[mode.modeId] = value;
      }
      tokens.push({ name: v.name, type, description: v.description, scopes: v.scopes.slice(), values });
    }
    out.push({ id: c.id, name: c.name, modes: c.modes.map((m) => ({ id: m.modeId, name: m.name })), defaultModeId: c.defaultModeId, tokens });
  }
  return { collections: out, textStyles: withTextStyles ? await readTextStyles() : [] };
}

export const exportHandlers = {
  /** What there is to export, for the checklist. */
  'export.summary': async (): Promise<TokenSummary> => {
    const collections = await figma.variables.getLocalVariableCollectionsAsync();
    const styles = await figma.getLocalTextStylesAsync();
    return {
      collections: collections.map((c) => ({ id: c.id, name: c.name, modes: c.modes.map((m) => m.name), count: c.variableIds.length })),
      textStyles: styles.length,
    };
  },
  'export.read': (p: { collectionIds: string[]; textStyles: boolean }): Promise<TokenSet> => readTokenSet(p.collectionIds, p.textStyles),
};
