import { describe, expect, it } from 'vitest';
import type { TokenSet } from './model';
import { compareModes, explainModeError } from './modes';

const color = (r: number, g: number, b: number, a = 1) => ({ kind: 'color' as const, color: { r, g, b, a } });

const SET: TokenSet = {
  collections: [
    {
      id: 'c1',
      name: 'Color',
      defaultModeId: 'l',
      modes: [
        { id: 'l', name: 'Light' },
        { id: 'd', name: 'Dark' },
      ],
      tokens: [
        { name: 'surface/bg', type: 'color', description: '', scopes: [], values: { l: color(1, 1, 1), d: color(0, 0, 0) } },
        { name: 'brand', type: 'color', description: '', scopes: [], values: { l: color(1, 0, 0), d: color(1, 0, 0) } },
        { name: 'text/primary', type: 'color', description: '', scopes: [], values: { l: color(0, 0, 0) } },
        {
          name: 'text/kicker',
          type: 'color',
          description: '',
          scopes: [],
          values: { l: { kind: 'alias', collection: 'Color', name: 'surface/bg' }, d: { kind: 'alias', collection: 'Color', name: 'surface/bg' } },
        },
        {
          name: 'accent',
          type: 'color',
          description: '',
          scopes: [],
          values: { l: { kind: 'alias', collection: 'Color', name: 'brand' }, d: color(1, 0, 0) },
        },
        { name: 'radius', type: 'number', description: '', scopes: [], values: { l: { kind: 'number', value: 4 }, d: { kind: 'number', value: 4.0000001 } } },
        { name: 'label', type: 'string', description: '', scopes: [], values: { l: { kind: 'string', value: 'Day' }, d: { kind: 'string', value: 'Night' } } },
        { name: 'flag', type: 'boolean', description: '', scopes: [], values: { l: { kind: 'boolean', value: true }, d: { kind: 'boolean', value: true } } },
        { name: 'empty', type: 'number', description: '', scopes: [], values: {} },
      ],
    },
    {
      id: 'c2',
      name: 'One',
      defaultModeId: 'm',
      modes: [{ id: 'm', name: 'Value' }],
      tokens: [{ name: 'gap', type: 'number', description: '', scopes: [], values: { m: { kind: 'number', value: 8 } } }],
    },
  ],
  textStyles: [],
};

describe('compareModes', () => {
  const report = compareModes(SET, SET.collections[0]);
  const row = (name: string) => {
    const hit = report.rows.find((r) => r.name === name);
    if (!hit) throw new Error(`No row ${name}`);
    return hit;
  };

  it('counts variables with a missing value and variables that never change', () => {
    expect(report.rows).toHaveLength(9);
    expect(report.missing).toBe(2);
    expect(report.identical).toBe(4);
    expect(report.rows.filter((r) => r.identical).map((r) => r.name)).toEqual(['brand', 'accent', 'radius', 'flag']);
  });
  it('shows a hex code and a swatch for colours', () => {
    expect(row('surface/bg').cells).toEqual({
      l: { kind: 'color', text: '#FFFFFF', swatch: '#FFFFFF' },
      d: { kind: 'color', text: '#000000', swatch: '#000000' },
    });
    expect(row('surface/bg').identical).toBe(false);
  });
  it('names the modes that have no value', () => {
    expect(row('text/primary').missing).toEqual(['Dark']);
    expect(row('text/primary').cells.d).toEqual({ kind: 'missing', text: 'No value', swatch: null });
    expect(row('text/primary').identical).toBe(false);
    expect(row('empty').missing).toEqual(['Light', 'Dark']);
  });
  it('compares an alias by what it resolves to in each mode', () => {
    // Points at surface/bg in both modes, and surface/bg differs, so this is not flagged.
    expect(row('text/kicker').identical).toBe(false);
    expect(row('text/kicker').cells.d).toEqual({ kind: 'alias', text: 'surface/bg', swatch: '#000000' });
    // An alias in one mode and the same colour typed out in the other is the same value.
    expect(row('accent').identical).toBe(true);
    expect(row('accent').cells.l).toEqual({ kind: 'alias', text: 'brand', swatch: '#FF0000' });
  });
  it('formats numbers, text and booleans', () => {
    expect(row('radius').cells.l.text).toBe('4');
    expect(row('label').cells.d).toEqual({ kind: 'string', text: 'Night', swatch: null });
    expect(row('label').identical).toBe(false);
    expect(row('flag').cells.l.text).toBe('true');
  });
  it('never calls a single-mode collection identical', () => {
    const one = compareModes(SET, SET.collections[1]);
    expect(one).toMatchObject({ missing: 0, identical: 0 });
    expect(one.rows[0].cells.m.text).toBe('8');
  });
});

describe('explainModeError', () => {
  it('explains the plan limit in plain words', () => {
    expect(explainModeError('in addMode: Limited to 4 modes only', 'Dim')).toBe(
      'Could not add the mode "Dim". This file\'s Figma plan allows 4 modes in a collection. Remove a mode or move the file to a plan with more modes, then try again.',
    );
    expect(explainModeError('in addMode: Limited to 1 modes only', 'Dark')).toContain('allows one mode in a collection');
  });
  it('passes on any other refusal without the internal prefix', () => {
    expect(explainModeError('in addMode: Duplicate mode name', 'Dark')).toBe('Could not add the mode "Dark". Figma said: Duplicate mode name');
    expect(explainModeError('', 'Dark')).toBe('Could not add the mode "Dark".');
  });
});
