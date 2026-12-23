import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS, countTokens, formatColor, formatTokens, resolveValue, tailwindNamespace, type FormatOptions } from './format';
import { weightFromStyle, type Token, type TokenSet } from './model';
import { oklchToRgb, rgbToOklch } from './oklch';

const color = (r: number, g: number, b: number, a = 1) => ({ kind: 'color' as const, color: { r, g, b, a } });

const SET: TokenSet = {
  collections: [
    {
      id: 'c1',
      name: 'Color',
      defaultModeId: 'light',
      modes: [
        { id: 'light', name: 'Light' },
        { id: 'dark', name: 'Dark' },
      ],
      tokens: [
        { name: 'surface/bg', type: 'color', description: 'Page background', scopes: ['FRAME_FILL'], values: { light: color(1, 1, 1), dark: color(0, 0, 0) } },
        { name: 'text/primary', type: 'color', description: '', scopes: ['TEXT_FILL'], values: { light: color(0, 0, 0), dark: color(1, 1, 1) } },
        {
          name: 'text/kicker',
          type: 'color',
          description: '',
          scopes: ['TEXT_FILL'],
          values: { light: { kind: 'alias', collection: 'Color', name: 'text/primary' }, dark: { kind: 'alias', collection: 'Color', name: 'text/primary' } },
        },
        { name: 'brand', type: 'color', description: '', scopes: [], values: { light: color(1, 0, 0, 0.5), dark: color(1, 0, 0, 0.5) } },
      ],
    },
    {
      id: 'c2',
      name: 'Layout',
      defaultModeId: 'm',
      modes: [{ id: 'm', name: 'Value' }],
      tokens: [
        { name: 'space/4', type: 'number', description: '', scopes: ['GAP'], values: { m: { kind: 'number', value: 16 } } },
        { name: 'radius/card', type: 'number', description: '', scopes: ['CORNER_RADIUS'], values: { m: { kind: 'number', value: 8 } } },
        { name: 'fade', type: 'number', description: '', scopes: ['OPACITY'], values: { m: { kind: 'number', value: 40 } } },
        { name: 'weight/bold', type: 'number', description: '', scopes: ['FONT_WEIGHT'], values: { m: { kind: 'number', value: 700 } } },
        { name: 'font/body', type: 'string', description: '', scopes: ['FONT_FAMILY'], values: { m: { kind: 'string', value: 'Geist' } } },
        { name: 'flag', type: 'boolean', description: '', scopes: [], values: { m: { kind: 'boolean', value: true } } },
        { name: 'lost', type: 'color', description: '', scopes: [], values: { m: { kind: 'alias', collection: 'Elsewhere', name: 'gone' } } },
      ],
    },
  ],
  textStyles: [{ name: 'UI/Body', fontFamily: 'Geist', fontStyle: 'Regular', fontWeight: 400, fontSize: 13, lineHeight: '20px', letterSpacing: '0' }],
};

const opts = (o: Partial<FormatOptions>): FormatOptions => ({ ...DEFAULT_OPTIONS, ...o });

describe('formatColor', () => {
  it('writes each colour format', () => {
    const c = { r: 1, g: 0, b: 0, a: 1 };
    expect(formatColor(c, 'hex')).toBe('#FF0000');
    expect(formatColor(c, 'rgb')).toBe('rgb(255 0 0)');
    expect(formatColor(c, 'hsl')).toBe('hsl(0 100% 50%)');
    expect(formatColor(c, 'oklch')).toMatch(/^oklch\(62\.8\d?% 0\.257\d? 29\.2\d?\)$/);
  });
  it('keeps alpha', () => {
    expect(formatColor({ r: 1, g: 0, b: 0, a: 0.5 }, 'rgb')).toBe('rgb(255 0 0 / 0.5)');
    expect(formatColor({ r: 1, g: 0, b: 0, a: 0.5 }, 'hex')).toBe('#FF000080');
  });
});

describe('oklch', () => {
  it('round-trips sRGB colours', () => {
    for (const c of [{ r: 0.2, g: 0.4, b: 0.6 }, { r: 1, g: 1, b: 1 }, { r: 0, g: 0, b: 0 }, { r: 0.416, g: 0.263, b: 0.4 }]) {
      const back = oklchToRgb(rgbToOklch(c));
      expect(back.r).toBeCloseTo(c.r, 3);
      expect(back.g).toBeCloseTo(c.g, 3);
      expect(back.b).toBeCloseTo(c.b, 3);
    }
  });
  it('pulls out-of-gamut colours back in without changing lightness', () => {
    const rgb = oklchToRgb({ l: 0.7, c: 0.4, h: 150 });
    for (const v of [rgb.r, rgb.g, rgb.b]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(rgbToOklch(rgb).l).toBeCloseTo(0.7, 2);
  });
});

describe('formatTokens css', () => {
  const file = formatTokens(SET, opts({ format: 'css' }));
  it('writes the default mode in :root and other modes as overrides', () => {
    expect(file.name).toBe('tokens.css');
    expect(file.text).toContain(':root {\n  --surface-bg: #FFFFFF;');
    expect(file.text).toContain('[data-theme="dark"] {\n  --surface-bg: #000000;\n  --text-primary: #FFFFFF;\n}');
  });
  it('keeps aliases as var() and leaves them out of mode overrides when unchanged', () => {
    expect(file.text).toContain('--text-kicker: var(--text-primary);');
    expect(file.text.split('--text-kicker').length).toBe(2);
  });
  it('picks units from scopes', () => {
    expect(file.text).toContain('--space-4: 16px;');
    expect(file.text).toContain('--fade: 0.4;');
    expect(file.text).toContain('--weight-bold: 700;');
    expect(file.text).toContain('--font-body: "Geist";');
  });
  it('reports what it could not write', () => {
    expect(file.skipped).toHaveLength(2);
    expect(file.skipped.join('\n')).toContain('flag');
    expect(file.skipped.join('\n')).toContain('lost');
    expect(file.text).not.toContain('--lost');
  });
  it('writes text styles as classes', () => {
    expect(file.text).toContain('.text-ui-body {\n  font-family: "Geist";\n  font-size: 13px;');
  });
  it('resolves aliases and converts to rem on request', () => {
    const flat = formatTokens(SET, opts({ format: 'css', keepAliases: false, units: 'rem', nameCase: 'camel' }));
    expect(flat.text).toContain('--textKicker: #000000;');
    expect(flat.text).toContain('--space4: 1rem;');
    expect(flat.text).toContain('--textKicker: #FFFFFF;');
  });
});

describe('formatTokens scss, tailwind and json', () => {
  it('writes scss variables and a map per extra mode', () => {
    const file = formatTokens(SET, opts({ format: 'scss' }));
    expect(file.text).toContain('$surface-bg: #FFFFFF;');
    expect(file.text).toContain('$text-kicker: $text-primary;');
    expect(file.text).toContain('$mode-dark: (\n  "surface-bg": #000000,');
    expect(file.text).toContain('@mixin text-ui-body {');
  });
  it('puts tokens in Tailwind theme namespaces', () => {
    const file = formatTokens(SET, opts({ format: 'tailwind' }));
    expect(file.text).toContain('@theme {');
    expect(file.text).toContain('--color-surface-bg: #FFFFFF;');
    expect(file.text).toContain('--color-text-kicker: var(--color-text-primary);');
    expect(file.text).toContain('--spacing-space-4: 16px;');
    expect(file.text).toContain('--radius-card: 8px;');
    expect(file.text).toContain('--font-weight-weight-bold: 700;');
    expect(file.text).toContain('--font-body: "Geist";');
    expect(file.text).toContain('@utility text-ui-body {');
  });
  it('writes nested design-token JSON with modes and references', () => {
    const file = formatTokens(SET, opts({ format: 'dtcg' }));
    const json = JSON.parse(file.text);
    expect(json.Color.surface.bg).toEqual({ $type: 'color', $value: '#FFFFFF', $description: 'Page background', $extensions: { mode: { Dark: '#000000' } } });
    expect(json.Color.text.kicker.$value).toBe('{Color.text.primary}');
    expect(json.Layout.space['4']).toEqual({ $type: 'dimension', $value: '16px' });
    expect(json.Layout.fade).toEqual({ $type: 'number', $value: 0.4 });
    expect(json.Layout.flag).toEqual({ $type: 'boolean', $value: true });
    expect(json.Layout.font.body.$type).toBe('fontFamily');
    expect(json.typography.UI.Body.$value.fontSize).toBe('13px');
    expect(json.Layout.lost).toBeUndefined();
  });
});

describe('helpers', () => {
  it('counts variables and text styles', () => {
    expect(countTokens(SET)).toBe(12);
  });
  it('resolves alias chains and gives up on missing targets', () => {
    const kicker = SET.collections[0].tokens[2];
    expect(resolveValue(SET, kicker.values.dark, 'Dark')).toEqual(color(1, 1, 1));
    expect(resolveValue(SET, { kind: 'alias', collection: 'Nope', name: 'x' }, 'Light')).toBeNull();
  });
  it('prefixes names that clash across collections', () => {
    const clash: TokenSet = {
      textStyles: [],
      collections: ['A', 'B'].map((name) => ({
        id: name,
        name,
        defaultModeId: 'm',
        modes: [{ id: 'm', name: 'Mode 1' }],
        tokens: [{ name: 'size', type: 'number', description: '', scopes: [], values: { m: { kind: 'number', value: name === 'A' ? 1 : 2 } } } as Token],
      })),
    };
    const file = formatTokens(clash, opts({ format: 'css' }));
    expect(file.text).toContain('--a-size: 1px;');
    expect(file.text).toContain('--b-size: 2px;');
  });
  it('maps scopes to Tailwind namespaces and style names to weights', () => {
    expect(tailwindNamespace(SET.collections[1].tokens[1])).toBe('radius');
    expect(tailwindNamespace(SET.collections[1].tokens[0])).toBe('spacing');
    expect(weightFromStyle('SemiBold Italic')).toBe(600);
    expect(weightFromStyle('Extra Light')).toBe(200);
    expect(weightFromStyle('Regular')).toBe(400);
    expect(weightFromStyle('Black')).toBe(900);
  });
});
