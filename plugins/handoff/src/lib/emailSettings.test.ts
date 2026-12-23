import { describe, expect, it } from 'vitest';
import { layersIn, moveSettings, NO_EMAIL_SETTINGS, parseEmailSettings } from './emailSettings';

describe('parseEmailSettings', () => {
  it('reads back what was saved', () => {
    const settings = { preheader: 'Ends Sunday', links: { '1:2': 'https://example.com' }, alts: { '1:3': 'A red door' }, stack: { '1:4': false } };
    expect(parseEmailSettings(JSON.stringify(settings))).toEqual(settings);
  });
  it('drops values of the wrong kind and survives damage', () => {
    expect(parseEmailSettings('{"preheader":3,"links":{"a":1,"b":"x"},"stack":"no"}')).toEqual({ ...NO_EMAIL_SETTINGS, links: { b: 'x' } });
    for (const bad of ['', '{', 'null', '[]']) expect(parseEmailSettings(bad)).toEqual(NO_EMAIL_SETTINGS);
  });
});

describe('settings of a duplicated email', () => {
  const settings = { preheader: 'Hi', links: { '1:2': 'a', '1:3': 'b' }, alts: { '1:2': 'c' }, stack: { '1:4/2': true } };
  it('names each layer once', () => {
    expect(layersIn(settings)).toEqual(['1:2', '1:3', '1:4']);
  });
  it('moves over to the new layers and leaves the rest', () => {
    expect(moveSettings(settings, { '1:2': '9:2', '1:4': '9:4' })).toEqual({ preheader: 'Hi', links: { '9:2': 'a', '1:3': 'b' }, alts: { '9:2': 'c' }, stack: { '9:4/2': true } });
  });
});
