import { describe, expect, it } from 'vitest';
import { MISSING_ID, filterUsage, sortUsage, sourceLabel, tallyUsage, usageLabel, usageTotals, variantLabel, type InstanceUse } from './instances';

const use = (componentId: string, name: string, patch: Partial<InstanceUse> = {}): InstanceUse => ({
  componentId,
  name,
  variant: '',
  local: true,
  missing: false,
  nested: false,
  ...patch,
});

const USES: InstanceUse[] = [
  use('1:1', 'Button', { variant: 'Size=Large, State=Default' }),
  use('1:1', 'Button', { variant: 'Size=Large, State=Default' }),
  use('1:1', 'Button', { variant: 'Size=Large, State=Default', nested: true }),
  use('1:2', 'Button', { variant: 'Size=Small, State=Default' }),
  use('9:9', 'Icon / Arrow', { local: false, nested: true }),
  use('9:9', 'Icon / Arrow', { local: false, nested: true }),
  use('9:9', 'Icon / Arrow', { local: false, nested: true }),
  use('9:9', 'Icon / Arrow', { local: false }),
  use(MISSING_ID, 'Missing component', { local: false, missing: true }),
  use('2:5', 'Avatar 10'),
  use('2:4', 'Avatar 2'),
];

describe('variantLabel and usageLabel', () => {
  it('keeps only the values of variant properties', () => {
    expect(variantLabel('Size=Large, State=Hover')).toBe('Large, Hover');
    expect(variantLabel('Type = Primary ,Icon=True')).toBe('Primary, True');
    expect(variantLabel('Plain name')).toBe('Plain name');
    expect(variantLabel('')).toBe('');
  });

  it('joins the component name and the variant', () => {
    expect(usageLabel({ name: 'Button', variant: 'Size=Large, State=Hover' })).toBe('Button · Large, Hover');
    expect(usageLabel({ name: 'Avatar', variant: '' })).toBe('Avatar');
  });
});

describe('tallyUsage', () => {
  const rows = tallyUsage(USES);

  it('counts direct and nested instances per component', () => {
    const large = rows.find((r) => r.id === '1:1');
    expect(large).toEqual({ id: '1:1', name: 'Button', variant: 'Size=Large, State=Default', local: true, missing: false, count: 2, nested: 1 });
    expect(rows.find((r) => r.id === '9:9')).toMatchObject({ count: 1, nested: 3, local: false });
    expect(rows).toHaveLength(6);
  });

  it('puts missing first, then the most used, then natural name order', () => {
    expect(rows.map((r) => r.id)).toEqual([MISSING_ID, '9:9', '1:1', '2:4', '2:5', '1:2']);
  });

  it('totals the page', () => {
    expect(usageTotals(rows)).toEqual({ components: 6, instances: 7, nested: 4, missing: 1, library: 1 });
    expect(usageTotals([])).toEqual({ components: 0, instances: 0, nested: 0, missing: 0, library: 0 });
  });
});

describe('sortUsage', () => {
  it('does not change the list it is given', () => {
    const rows = tallyUsage(USES);
    const reversed = rows.slice().reverse();
    const sorted = sortUsage(reversed);
    expect(sorted.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(reversed[0].id).toBe('1:2');
  });
});

describe('filterUsage', () => {
  const rows = tallyUsage(USES);

  it('matches every word anywhere in the name or variant', () => {
    expect(filterUsage(rows, 'button small').map((r) => r.id)).toEqual(['1:2']);
    expect(filterUsage(rows, 'ARROW').map((r) => r.id)).toEqual(['9:9']);
    expect(filterUsage(rows, 'avatar').map((r) => r.id)).toEqual(['2:4', '2:5']);
    expect(filterUsage(rows, 'nothing like this')).toEqual([]);
  });

  it('returns everything for an empty query', () => {
    expect(filterUsage(rows, '   ')).toHaveLength(6);
  });
});

describe('sourceLabel', () => {
  it('names where a component comes from', () => {
    expect(sourceLabel({ local: true, missing: false })).toBe('Local');
    expect(sourceLabel({ local: false, missing: false })).toBe('Library');
    expect(sourceLabel({ local: false, missing: true })).toBe('Missing');
  });
});
