import { describe, expect, it } from 'vitest';
import { nameMatches, scopeLabel, variantName } from './scope';

describe('nameMatches', () => {
  it('takes everything when there is no filter', () => {
    expect(nameMatches('Cover', '')).toBe(true);
    expect(nameMatches('Cover', ' , ')).toBe(true);
  });
  it('finds a part of the name in any case', () => {
    expect(nameMatches('Checkout / Mobile', 'mobile')).toBe(true);
    expect(nameMatches('Checkout / Mobile', 'desktop')).toBe(false);
  });
  it('matches the whole name when there is a star', () => {
    expect(nameMatches('Mobile 1', 'mobile*')).toBe(true);
    expect(nameMatches('Old Mobile 1', 'mobile*')).toBe(false);
    expect(nameMatches('Slide 04 final', 'slide*final')).toBe(true);
  });
  it('takes any of several names', () => {
    expect(nameMatches('Terms', 'cover, terms')).toBe(true);
  });
  it('treats brackets and dots as text', () => {
    expect(nameMatches('Hero (v1.2)', '*(v1.2)')).toBe(true);
    expect(nameMatches('Hero (v1x2)', '*(v1.2)')).toBe(false);
  });
});

describe('labels', () => {
  it('says a rule in words', () => {
    expect(scopeLabel({ kind: 'page', id: '0:1', name: 'Checkout', match: '' })).toBe('Every frame on Checkout');
    expect(scopeLabel({ kind: 'section', id: '1:1', name: 'Onboarding', match: 'Mobile*' })).toBe('Every frame in Onboarding, named Mobile*');
  });
  it('names a variant by its values', () => {
    expect(variantName('Button', 'Type=Primary, Size=Large')).toBe('Button-Primary-Large');
    expect(variantName('Icon', 'Name=arrow')).toBe('Icon-arrow');
  });
});
