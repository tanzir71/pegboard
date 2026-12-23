import { describe, expect, it } from 'vitest';
import { findIssues, type AssetItem, type AssetSetting } from '../lib/assets';
import { assetRows, formatsLabel } from './assetRows';

const png = (value: number): AssetSetting => ({ format: 'PNG', suffix: value === 1 ? '' : `@${value}x`, constraint: 'scale', value });
const svg: AssetSetting = { format: 'SVG', suffix: '', constraint: 'scale', value: 1 };
const item = (id: string, name: string, settings: AssetSetting[]): AssetItem => ({ id, name, type: 'FRAME', width: 24, height: 24, settings });

describe('formatsLabel', () => {
  it('groups the sizes of a format and leaves vectors without one', () => {
    expect(formatsLabel(item('1', 'a', [png(1), svg, png(2)]))).toBe('PNG 1x, 2x · SVG');
    expect(formatsLabel(item('1', 'a', [{ format: 'JPG', suffix: '', constraint: 'width', value: 800 }]))).toBe('JPG w800');
    expect(formatsLabel(item('1', 'a', []))).toBe('');
  });
});

describe('assetRows', () => {
  it('keeps the file order and gives each layer its problems', () => {
    const items = [item('1', 'icon/check', [svg]), item('2', 'Card: pricing', [png(1)]), item('3', 'Icon/Check', [svg])];
    const rows = assetRows(items, findIssues(items));
    expect(rows.map((r) => r.item.id)).toEqual(['1', '2', '3']);
    expect(rows[0].problems).toEqual([{ kind: 'duplicate', label: 'Same file name', detail: '2 layers write this file' }]);
    expect(rows[1].problems.map((p) => p.label)).toEqual(['Unsafe name', 'No 2x']);
    expect(rows[2].problems).toEqual(rows[0].problems);
  });
  it('counts one problem when several files of two layers clash', () => {
    const items = [item('1', 'logo', [png(1), png(2)]), item('2', 'logo', [png(1), png(2)])];
    expect(assetRows(items, findIssues(items)).map((r) => r.problems.length)).toEqual([1, 1]);
  });
});
