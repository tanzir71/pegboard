import { describe, expect, it } from 'vitest';
import { conflicts, planVariants, variantGrid, variantGroups, variantName } from './variants';

const parts = (...names: string[]) => names.map((name, i) => ({ id: String(i), name }));

describe('planVariants', () => {
  it('reads slash names and guesses what each part is', () => {
    const plan = planVariants(parts('Button/Primary/Small/Default', 'Button/Primary/Large/Hover', 'Button/Ghost/Small/Disabled'));
    expect([plan.set, plan.properties]).toEqual(['Button', ['Type', 'Size', 'State']]);
    expect(plan.rows.map((r) => r.values)).toEqual([
      ['Primary', 'Small', 'Default'],
      ['Primary', 'Large', 'Hover'],
      ['Ghost', 'Small', 'Disabled'],
    ]);
  });
  it('fills in Default for names that say less', () => {
    const plan = planVariants(parts('Field', 'Field/Error', 'Field/Focus'));
    expect([plan.set, plan.properties, plan.rows.map((r) => r.values[0])]).toEqual(['Field', ['State'], ['Default', 'Error', 'Focus']]);
  });
  it('reads names that already carry properties', () => {
    const plan = planVariants(parts('Chip/Size=S, On=true', 'Chip/Size=M'));
    expect([plan.set, plan.properties, plan.rows.map((r) => r.values)]).toEqual(['Chip', ['Size', 'On'], [['S', 'true'], ['M', 'Default']]]);
  });
});

describe('names and conflicts', () => {
  it('writes a name Figma can read back', () => {
    expect(variantName(['Type', 'Size'], ['Icon, only', 'S=1'])).toBe('Type=Icon only, Size=S 1');
  });
  it('flags every row of a double combination', () => {
    const rows = planVariants(parts('A/Small', 'A/small', 'A/Large')).rows;
    expect(Array.from(conflicts(rows)).sort()).toEqual(['0', '1']);
  });
  it('groups loose components by the start of their name', () => {
    expect(variantGroups(parts('Button/Primary', 'Logo', 'Button/Ghost', 'Tag/New')).map((g) => [g.name, g.parts.length])).toEqual([['Button', 2]]);
  });
});

describe('variantGrid', () => {
  it('makes columns of the last property and rows of the rest', () => {
    const grid = variantGrid(
      [
        { id: 'a', values: ['Primary', 'S'], w: 80, h: 32 },
        { id: 'b', values: ['Primary', 'L'], w: 120, h: 48 },
        { id: 'c', values: ['Ghost', 'S'], w: 80, h: 32 },
      ],
      20,
      20,
    );
    expect(grid).toEqual({ places: { a: { x: 20, y: 20 }, b: { x: 120, y: 20 }, c: { x: 20, y: 88 } }, w: 260, h: 140 });
  });
});
