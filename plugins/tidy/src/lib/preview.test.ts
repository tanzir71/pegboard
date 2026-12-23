// The browser preview answers handlers from preview.json. These tests keep those samples in the shapes the panels read.
import { describe, expect, it } from 'vitest';
import preview from '../../preview.json';
import { DEFAULT_ARRANGE, arrange, movedCount, type ArrangeItem } from './arrange';
import { CLEAN_KINDS, keptLines, type CleanCounts, type CleanKept } from './clean';
import { groupNear, type ColorUse } from './colors';
import { buildPairs, mapStyles, searchFamilies, type AvailableFamily, type FamilyUse } from './fonts';
import { filterUsage, usageTotals, type UsageRow } from './instances';
import { DEFAULT_RENAME, planRename, type RenameLayer } from './rename';
import { TRAIT_KEYS } from './similar';
import { planVariants, variantGroups } from './variants';

describe('preview samples', () => {
  it('rename.read plans a rename for every layer', () => {
    const layers: RenameLayer[] = preview['rename.read'].else.layers;
    const plan = planRename(layers, DEFAULT_RENAME);
    expect(plan.rows).toHaveLength(12);
    expect(plan.error).toBe('');
    expect(plan.rows[0]).toEqual({ id: '12:1', from: 'Frame 2041', to: 'Frame 2041 01', changed: true });
    expect(plan.changed).toBe(12);
  });

  it('similar.read lists known properties only', () => {
    const keys = preview['similar.read'].rows.map((row) => row.key);
    for (const key of keys) expect(TRAIT_KEYS).toContain(key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('instances.scan totals agree with its rows', () => {
    const rows: UsageRow[] = preview['instances.scan'].rows;
    expect(usageTotals(rows)).toEqual(preview['instances.scan'].totals);
    expect(filterUsage(rows, 'button').map((row) => row.id)).toEqual(['4:21', '4:22']);
  });

  it('fonts samples map a missing family onto an available one', () => {
    const families: FamilyUse[] = preview['fonts.scan'].families;
    const available: AvailableFamily[] = preview['fonts.available'];
    const helvetica = families[2];
    expect(helvetica.missing).toBe(true);
    const inter = searchFamilies(available, 'inter', 8)[0];
    expect(inter.family).toBe('Inter');
    const mapping = mapStyles(
      helvetica.styles.map((style) => style.style),
      inter.styles,
    );
    expect(mapping).toEqual([
      { from: 'Regular', to: 'Regular', exact: true },
      { from: 'Bold', to: 'Bold', exact: true },
    ]);
    expect(buildPairs(helvetica.family, inter.family, mapping)).toEqual([
      { from: { family: 'Helvetica Neue', style: 'Regular' }, to: { family: 'Inter', style: 'Regular' } },
      { from: { family: 'Helvetica Neue', style: 'Bold' }, to: { family: 'Inter', style: 'Bold' } },
    ]);
  });

  it('clean.scan has a count for every rule', () => {
    const counts: CleanCounts = preview['clean.scan'].counts;
    const kept: CleanKept = preview['clean.scan'].kept;
    expect(Object.keys(counts).sort()).toEqual([...CLEAN_KINDS].sort());
    expect(keptLines(kept, CLEAN_KINDS).length).toBeGreaterThan(0);
  });

  it('arrange.read lays out as a grid', () => {
    const items: ArrangeItem[] = preview['arrange.read'].items;
    const result = arrange(items, DEFAULT_ARRANGE);
    expect(result.placements).toHaveLength(10);
    expect(result.columns * result.rows).toBeGreaterThanOrEqual(10);
    expect(result.x).toBe(0);
    expect(result.y).toBe(-8);
    expect(movedCount(items, result)).toBeGreaterThan(0);
  });

  it('colors.scan counts add up, and near-duplicates end up under the colour in use the most', () => {
    const colors: ColorUse[] = preview['colors.scan'].colors;
    for (const color of colors) expect(Object.values(color.places).reduce((n, count) => n + (count || 0), 0)).toBe(color.uses);
    const near = groupNear(colors, 2).filter((group) => group.near.length > 0);
    expect(near.map((group) => group.lead.hex)).toEqual(['#111827', '#FFFFFF', '#6B7280', '#4F46E5', '#E5E7EB']);
  });

  it('components samples: every set has its main one and a picture, and the loose components form a set', () => {
    const pictures = preview['components.thumbs'].map((thumb) => thumb.id);
    for (const set of preview['components.find'].else.sets) {
      expect(set.members.map((m) => m.id)).toContain(set.id);
      expect(pictures).toContain(set.id);
    }
    const button = variantGroups(preview['components.loose'])[0];
    expect([button.name, planVariants(button.parts).properties]).toEqual(['Button', ['Type', 'Size']]);
  });
});
