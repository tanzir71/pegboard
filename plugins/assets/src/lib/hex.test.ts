import { describe, expect, it } from 'vitest';
import { DEFAULT_BACKGROUND } from './avatars';
import { DEFAULT_BACKDROP, DEFAULT_CUSTOM_SHELL, SHELL_DARK, SHELL_LIGHT } from './devices';
import { hexOr, normalHex } from './hex';
import { DEFAULT_ICON_COLOR } from './iconify';
import { DEFAULT_TINT } from './placeholders';

describe('normalHex', () => {
  it('accepts the usual ways of typing a hex colour', () => {
    expect(normalHex('#ebce87')).toBe('#EBCE87');
    expect(normalHex('EBCE87')).toBe('#EBCE87');
    expect(normalHex(' #abc ')).toBe('#AABBCC');
    expect(normalHex('#11223380')).toBe('#112233');
  });
  it('rejects everything else', () => {
    expect(normalHex('')).toBeNull();
    expect(normalHex('#12')).toBeNull();
    expect(normalHex('plum')).toBeNull();
    expect(normalHex('rgb(1,2,3)')).toBeNull();
  });
});

describe('hexOr', () => {
  it('falls back when the text is not a colour yet', () => {
    expect(hexOr('#6a4366', '#000000')).toBe('#6A4366');
    expect(hexOr('#6a43', '#000000')).toBe('#66AA44');
    expect(hexOr('#6a4', '#000000')).toBe('#66AA44');
    expect(hexOr('#6', '#000000')).toBe('#000000');
  });
});

describe('default canvas colours', () => {
  it('are all written as #RRGGBB, so a field showing one never rewrites it', () => {
    for (const hex of [DEFAULT_BACKGROUND, DEFAULT_BACKDROP, DEFAULT_CUSTOM_SHELL, SHELL_DARK, SHELL_LIGHT, DEFAULT_ICON_COLOR, DEFAULT_TINT]) {
      expect(normalHex(hex)).toBe(hex);
    }
  });
});
