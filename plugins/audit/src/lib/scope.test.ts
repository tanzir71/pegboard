import { describe, expect, it } from 'vitest';
import { nextScope, scanLabel, scopeLabel, scopeMeta, thousands, type ScopeInfo } from './scope';

const page: ScopeInfo = { kind: 'page', ids: [], label: 'Page' };
const picked: ScopeInfo = { kind: 'selection', ids: ['1:2', '1:3'], label: '2 layers' };

describe('scope', () => {
  it('labels what was scanned', () => {
    expect(scopeLabel('page', [])).toBe('Page');
    expect(scopeLabel('selection', ['Card / Pricing'])).toBe('Card / Pricing');
    expect(scopeLabel('selection', ['A', 'B', 'C'])).toBe('3 layers');
  });

  it('repeats the last scope until the person selects something else', () => {
    expect(nextScope(null, false)).toBe('auto');
    expect(nextScope(page, false)).toBe('page');
    expect(nextScope(picked, false)).toEqual(['1:2', '1:3']);
    expect(nextScope(picked, true)).toBe('auto');
    expect(nextScope(page, true)).toBe('auto');
  });

  it('does not hand out the stored id list itself', () => {
    const next = nextScope(picked, false) as string[];
    next.push('9:9');
    expect(picked.ids).toEqual(['1:2', '1:3']);
  });

  it('writes the footer readout', () => {
    expect(scopeMeta(page, 412, 'layer')).toBe('Page · 412 layers');
    expect(scopeMeta(picked, 1, 'text layer')).toBe('2 layers · 1 text layer');
  });

  it('names the scan button', () => {
    expect(scanLabel(false, 3)).toBe('Rescan');
    expect(scanLabel(true, 3)).toBe('Scan selection');
    expect(scanLabel(true, 0)).toBe('Scan page');
  });

  it('groups thousands', () => {
    expect(thousands(7)).toBe('7');
    expect(thousands(1204)).toBe('1,204');
    expect(thousands(1234567)).toBe('1,234,567');
  });
});
