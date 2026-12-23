import { describe, expect, it } from 'vitest';
import { edgedTerm, isDisabledName, isIconSize } from './nontext';

describe('what needs 3 to 1', () => {
  it('finds controls that are known by their edge', () => {
    expect(edgedTerm('Input / Email')).toBe('input');
    expect(edgedTerm('Checkbox')).toBe('checkbox');
    expect(edgedTerm('Button / Primary')).toBe(null);
    expect(edgedTerm('Input group')).toBe(null);
  });
  it('knows icon sizes from lines and pictures', () => {
    expect(isIconSize(16, 16)).toBe(true);
    expect(isIconSize(20, 12)).toBe(true);
    expect(isIconSize(48, 2)).toBe(false);
    expect(isIconSize(320, 200)).toBe(false);
    expect(isIconSize(4, 4)).toBe(false);
  });
  it('leaves disabled controls out', () => {
    expect(isDisabledName('State=Disabled, Size=M')).toBe(true);
    expect(isDisabledName('State=Default')).toBe(false);
  });
});
