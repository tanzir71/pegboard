import { describe, expect, it } from 'vitest';
import { isOpacityOnly, scopesFor } from './scopes';

describe('scopesFor', () => {
  it('reads the role of a colour from the first telling word', () => {
    expect(scopesFor('color', 'text/primary')).toEqual(['TEXT_FILL']);
    expect(scopesFor('color', 'text/on-surface')).toEqual(['TEXT_FILL']);
    expect(scopesFor('color', 'border/subtle')).toEqual(['STROKE_COLOR']);
    expect(scopesFor('color', 'surface/bg')).toEqual(['FRAME_FILL', 'SHAPE_FILL']);
    expect(scopesFor('color', 'button/primary/background')).toEqual(['FRAME_FILL', 'SHAPE_FILL']);
    expect(scopesFor('color', 'icon/muted')).toEqual(['SHAPE_FILL', 'STROKE_COLOR']);
    expect(scopesFor('color', 'shadow/soft')).toEqual(['EFFECT_COLOR']);
  });
  it('leaves palette colours open to everything', () => {
    expect(scopesFor('color', 'blue/500')).toEqual(['ALL_SCOPES']);
    expect(scopesFor('color', 'accent/signal')).toEqual(['ALL_SCOPES']);
  });
  it('reads numbers from compound names before single words', () => {
    expect(scopesFor('number', 'font-size/lg')).toEqual(['FONT_SIZE']);
    expect(scopesFor('number', 'fontSize/lg')).toEqual(['FONT_SIZE']);
    expect(scopesFor('number', 'line-height/tight')).toEqual(['LINE_HEIGHT']);
    expect(scopesFor('number', 'letter-spacing/wide')).toEqual(['LETTER_SPACING']);
    expect(scopesFor('number', 'border-radius/md')).toEqual(['CORNER_RADIUS']);
    expect(scopesFor('number', 'border/width')).toEqual(['STROKE_FLOAT']);
    expect(scopesFor('number', 'font/weight/bold')).toEqual(['FONT_WEIGHT']);
    expect(scopesFor('number', 'space/4')).toEqual(['GAP']);
    expect(scopesFor('number', 'padding/card')).toEqual(['GAP']);
    expect(scopesFor('number', 'radius/none')).toEqual(['CORNER_RADIUS']);
    expect(scopesFor('number', 'opacity/disabled')).toEqual(['OPACITY']);
    expect(scopesFor('number', 'control/height')).toEqual(['WIDTH_HEIGHT']);
    expect(scopesFor('number', 'blur/lg')).toEqual(['EFFECT_FLOAT']);
    expect(scopesFor('number', 'z/modal')).toEqual(['ALL_SCOPES']);
  });
  it('lets the declared type decide over the name', () => {
    expect(scopesFor('number', 'scale/4', 'spacing')).toEqual(['GAP']);
    expect(scopesFor('number', 'scale/4', 'borderRadius')).toEqual(['CORNER_RADIUS']);
    expect(scopesFor('number', 'scale/4', 'fontSizes')).toEqual(['FONT_SIZE']);
    expect(scopesFor('number', 'radius/4', 'dimension')).toEqual(['CORNER_RADIUS']);
    expect(scopesFor('string', 'heading', 'fontFamilies')).toEqual(['FONT_FAMILY']);
    expect(scopesFor('string', 'heading', 'fontWeights')).toEqual(['FONT_STYLE']);
  });
  it('scopes text variables for fonts and nothing else', () => {
    expect(scopesFor('string', 'font/body')).toEqual(['FONT_FAMILY']);
    expect(scopesFor('string', 'font/style/italic')).toEqual(['FONT_STYLE']);
    expect(scopesFor('string', 'label/submit')).toEqual(['ALL_SCOPES']);
    expect(scopesFor('boolean', 'flag/new-nav')).toEqual(['ALL_SCOPES']);
  });
  it('returns a fresh array each time', () => {
    const a = scopesFor('color', 'blue/500');
    a.push('TEXT_FILL');
    expect(scopesFor('color', 'blue/500')).toEqual(['ALL_SCOPES']);
  });
});

describe('isOpacityOnly', () => {
  it('is true only when opacity is the one scope', () => {
    expect(isOpacityOnly(['OPACITY'])).toBe(true);
    expect(isOpacityOnly(['OPACITY', 'GAP'])).toBe(false);
    expect(isOpacityOnly([])).toBe(false);
    expect(isOpacityOnly(['ALL_SCOPES'])).toBe(false);
  });
});
