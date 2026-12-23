import { describe, expect, it } from 'vitest';
import { makeAvatar, toAvatarItem } from './avatar-art';
import { AVATAR_STYLES, backgroundColors } from './avatars';

describe('makeAvatar', () => {
  it('draws every style as a self-contained SVG without the metadata block', () => {
    for (const style of AVATAR_STYLES) {
      const art = makeAvatar(style.id, 'Ada Lovelace');
      expect(art.svg.indexOf('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(0);
      expect(art.svg.slice(-6)).toBe('</svg>');
      expect(art.svg).toContain('viewBox="0 0 ');
      expect(art.svg).not.toContain('<metadata');
      expect(art.svg).not.toContain('viewboxMask');
      expect(art.svg).not.toContain('<script');
    }
  });
  it('gives the same picture for the same name and a different one for another', () => {
    for (const style of AVATAR_STYLES) {
      expect(makeAvatar(style.id, 'Ada Lovelace').svg).toBe(makeAvatar(style.id, 'Ada Lovelace').svg);
      expect(makeAvatar(style.id, 'Ada Lovelace').svg).not.toBe(makeAvatar(style.id, 'Grace Hopper').svg);
    }
  });
  it('sets the pixel size when asked', () => {
    expect(makeAvatar('shapes', 'x', { size: 96 }).svg).toContain('width="96" height="96"');
    expect(makeAvatar('shapes', 'x').svg).not.toContain('width="96"');
  });
  it('paints one background colour, or none', () => {
    const solid = makeAvatar('lorelei', 'Ada', { background: backgroundColors('solid', '#EBCE87') });
    expect(solid.svg).toContain('<rect fill="#ebce87" width="980" height="980"');
    const none = makeAvatar('shapes', 'Ada', { background: backgroundColors('none', '') });
    expect(none.svg).not.toContain('<rect fill="#');
    const auto = makeAvatar('shapes', 'Ada');
    expect(auto.svg).toMatch(/<rect fill="#[0-9a-f]{6}" width="100" height="100"/);
  });
  it('reports the letters and colours of an initials avatar', () => {
    const art = makeAvatar('initials', 'Ada Lovelace', { background: backgroundColors('solid', '#6A4366') });
    expect(art.initials).toEqual({ text: 'AL', color: '#ffffff', background: '#6a4366' });
    expect(art.svg).toContain('>AL</text>');
    expect(art.svg).toContain('font-weight="500"');
    expect(makeAvatar('initials', 'Ada Lovelace', { background: ['transparent'] }).initials?.background).toBeNull();
    expect(makeAvatar('initials', 'cher').initials?.text).toBe('CH');
    expect(makeAvatar('initials', 'Ada').initials?.background).toMatch(/^#[0-9a-f]{6}$/);
    expect(makeAvatar('shapes', 'Ada').initials).toBeNull();
  });
});

describe('toAvatarItem', () => {
  it('sends initials as text and everything else as SVG', () => {
    expect(toAvatarItem(makeAvatar('initials', 'Ada Lovelace', { background: ['112233'] }))).toEqual({
      kind: 'initials',
      name: 'Ada Lovelace',
      text: 'AL',
      color: '#ffffff',
      background: '#112233',
    });
    const item = toAvatarItem(makeAvatar('thumbs', 'Ada Lovelace'));
    expect(item.kind).toBe('svg');
    expect(item.name).toBe('Ada Lovelace');
    expect(item.kind === 'svg' && item.svg.indexOf('<svg')).toBe(0);
  });
});
