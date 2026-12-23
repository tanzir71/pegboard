import { describe, expect, it } from 'vitest';
import type { ContrastRow } from '../lib/contrast';
import { DEFAULT_SWITCHES, emptyCounts, type Finding } from '../lib/lint';
import {
  firstHex,
  fixAt,
  gradeAt,
  gradeRows,
  issuesOf,
  keyColours,
  layersBehind,
  layersWithIssues,
  offScaleKeys,
  pairVerdict,
  parentPath,
  severityCounts,
  shortRatio,
  sizeSketch,
  specimenSize,
  tallyGrades,
  weightName,
  weightOf,
} from './model';

const row = (id: string, ratio: number, large: boolean, fix = false, fixAaa = false): ContrastRow => ({
  id,
  name: id,
  path: `Page / ${id}`,
  fontSize: large ? 24 : 14,
  fontWeight: 400,
  fg: '#000000',
  bg: '#FFFFFF',
  ratio,
  lc: 60,
  large,
  aa: ratio >= (large ? 3 : 4.5),
  aaa: ratio >= (large ? 4.5 : 7),
  required: large ? 3 : 4.5,
  runs: 1,
  fix: fix ? { hex: '#111111', ratio: 4.6, opacityRaised: false } : null,
  fixAaa: fixAaa ? { hex: '#000000', ratio: 7.2, opacityRaised: false } : null,
});

describe('parentPath', () => {
  it('drops the layer name from the end of its path', () => {
    expect(parentPath('Checkout / Summary / Helper text', 'Helper text')).toBe('Checkout / Summary');
  });

  it('keeps slashes that belong to the layer name', () => {
    expect(parentPath('Checkout / Header / Icon button / Close', 'Icon button / Close')).toBe('Checkout / Header');
  });

  it('is empty for a top-level layer and unchanged when the name is not at the end', () => {
    expect(parentPath('Checkout', 'Checkout')).toBe('');
    expect(parentPath('Checkout / Summary', 'Other')).toBe('Checkout / Summary');
  });
});

describe('gradeAt', () => {
  it('fails body text under 4.5 and passes it from 4.5 at AA', () => {
    expect(gradeAt(row('a', 4.49, false), 'aa')).toBe('fail');
    expect(gradeAt(row('a', 4.5, false), 'aa')).toBe('pass');
  });

  it('marks large text between 3 and 4.5 as passing only because it is large', () => {
    expect(gradeAt(row('a', 2.99, true), 'aa')).toBe('fail');
    expect(gradeAt(row('a', 3, true), 'aa')).toBe('large');
    expect(gradeAt(row('a', 4.23, true), 'aa')).toBe('large');
    expect(gradeAt(row('a', 4.5, true), 'aa')).toBe('pass');
  });

  it('moves every bar up at AAA', () => {
    expect(gradeAt(row('a', 6.9, false), 'aaa')).toBe('fail');
    expect(gradeAt(row('a', 7, false), 'aaa')).toBe('pass');
    expect(gradeAt(row('a', 4.4, true), 'aaa')).toBe('fail');
    expect(gradeAt(row('a', 5.2, true), 'aaa')).toBe('large');
    expect(gradeAt(row('a', 7.1, true), 'aaa')).toBe('pass');
  });
});

describe('gradeRows and tallyGrades', () => {
  const rows = [row('body', 16.7, false), row('helper', 2.54, false, true, true), row('title', 4.23, true, false, true), row('link', 3.9, false, false, true), row('note', 4.83, false, false, true)];

  it('puts failing rows first, worst first, then large only, then passing', () => {
    expect(gradeRows(rows, 'aa').map((g) => `${g.row.id}:${g.grade}`)).toEqual(['helper:fail', 'link:fail', 'title:large', 'note:pass', 'body:pass']);
  });

  it('counts each grade and the failing rows that can be fixed', () => {
    expect(tallyGrades(gradeRows(rows, 'aa'), 'aa')).toEqual({ total: 5, fail: 2, large: 1, pass: 2, fixable: ['helper'] });
  });

  it('uses the AAA fix when the level is AAA', () => {
    const tally = tallyGrades(gradeRows(rows, 'aaa'), 'aaa');
    expect(tally.fail).toBe(4);
    expect(tally.pass).toBe(1);
    expect(tally.fixable).toEqual(['helper', 'link', 'title', 'note']);
    expect(fixAt(rows[1], 'aaa')?.hex).toBe('#000000');
    expect(fixAt(rows[1], 'aa')?.hex).toBe('#111111');
  });
});

describe('contrast labels', () => {
  it('cuts the ratio to two places instead of rounding it up', () => {
    expect(shortRatio(4.499)).toBe('4.49');
    expect(shortRatio(21)).toBe('21');
    expect(shortRatio(2.5781)).toBe('2.57');
  });

  it('names weights, taking the nearest for in-between values', () => {
    expect(weightName(400)).toBe('Regular');
    expect(weightName(600)).toBe('Semi Bold');
    expect(weightName(650)).toBe('Semi Bold');
    expect(weightName(680)).toBe('Bold');
  });

  it('says what a hand-typed pair is good for', () => {
    expect(pairVerdict(7.89)).toBe('Passes AA and AAA at any size');
    expect(pairVerdict(4.6)).toBe('Passes AA at any size, AAA for large text');
    expect(pairVerdict(3.2)).toBe('Passes AA for large text only');
    expect(pairVerdict(2.1)).toBe('Fails AA at every size');
  });
});

describe('lint summaries', () => {
  const finding = (rule: Finding['rule'], id: string): Finding => ({ rule, id, name: id, path: id, detail: '' });
  const findings = [finding('unboundPaint', '1'), finding('noTextStyle', '1'), finding('hidden', '2'), finding('fractional', '3')];

  it('counts each layer once however many rules it breaks', () => {
    expect(layersWithIssues(findings, DEFAULT_SWITCHES)).toBe(3);
  });

  it('leaves out rules that are switched off', () => {
    expect(layersWithIssues(findings, { ...DEFAULT_SWITCHES, hidden: false, fractional: false })).toBe(1);
  });

  it('adds issue counts up by severity', () => {
    const counts = { ...emptyCounts(), unboundPaint: 14, missingFont: 1, fractional: 4, lowOpacity: 2, hidden: 3 };
    expect(severityCounts(counts, DEFAULT_SWITCHES)).toEqual({ error: 15, warn: 6, info: 3 });
    expect(severityCounts(counts, { ...DEFAULT_SWITCHES, unboundPaint: false })).toEqual({ error: 1, warn: 6, info: 3 });
  });

  it('finds the first colour a finding names', () => {
    expect(firstHex('Fill #1a1a1a')).toBe('#1A1A1A');
    expect(firstHex('Fill #FFFFFF · stroke #E5E5E5')).toBe('#FFFFFF');
    expect(firstHex('Fill gradient')).toBeNull();
    expect(firstHex('')).toBeNull();
  });
});

describe('sizeSketch', () => {
  it('draws a target that meets the minimum at the unit size', () => {
    expect(sizeSketch(44, 44, 44)).toEqual({ width: 16, height: 16 });
  });

  it('scales smaller targets down and stops wide ones at the tile edge', () => {
    expect(sizeSketch(24, 24, 44)).toEqual({ width: 8.5, height: 8.5 });
    expect(sizeSketch(343, 52, 44)).toEqual({ width: 26, height: 19 });
  });

  it('keeps a hairline visible', () => {
    expect(sizeSketch(88, 2, 44)).toEqual({ width: 26, height: 3 });
  });
});

describe('type helpers', () => {
  it('reads a CSS weight out of a style name', () => {
    expect(weightOf('Regular')).toBe(400);
    expect(weightOf('SemiBold')).toBe(600);
    expect(weightOf('Semi Bold Italic')).toBe(600);
    expect(weightOf('Extra-Light')).toBe(200);
    expect(weightOf('ExtraBold')).toBe(800);
    expect(weightOf('Bold')).toBe(700);
    expect(weightOf('Light')).toBe(300);
    expect(weightOf('Condensed')).toBe(400);
  });

  it('draws specimens at their real size within limits', () => {
    expect(specimenSize(6)).toBe(9);
    expect(specimenSize(13)).toBe(13);
    expect(specimenSize(24)).toBe(24);
    expect(specimenSize(96)).toBe(24);
  });

  it('flags hand-set sizes that no text style uses', () => {
    const rows = [
      { key: 'a', size: 16, styled: 'all' as const },
      { key: 'b', size: 14, styled: 'some' as const },
      { key: 'c', size: 14, styled: 'none' as const },
      { key: 'd', size: 18, styled: 'none' as const },
      { key: 'e', size: 10, styled: 'none' as const },
    ];
    expect(offScaleKeys(rows)).toEqual(['d', 'e']);
  });

  it('flags nothing when no text style is in use', () => {
    expect(offScaleKeys([{ key: 'a', size: 16, styled: 'none' }])).toEqual([]);
  });

  it('orders the issues of a row by how much they matter', () => {
    expect(issuesOf({ flags: ['small', 'tight', 'unstyled'] }, true)).toEqual(['small', 'offscale', 'tight', 'unstyled']);
    expect(issuesOf({ flags: ['missing', 'unstyled'] }, false)).toEqual(['missing', 'unstyled']);
    expect(issuesOf({ flags: [] }, false)).toEqual([]);
  });

  it('selects only the layers without a text style when that is the issue', () => {
    const mixed = { ids: ['1', '2', '3'], unstyledIds: ['3'] };
    expect(layersBehind(mixed, ['unstyled'])).toEqual(['3']);
    expect(layersBehind(mixed, ['offscale', 'unstyled'])).toEqual(['3']);
    expect(layersBehind(mixed, ['tight', 'unstyled'])).toEqual(['1', '2', '3']);
    expect(layersBehind(mixed, [])).toEqual([]);
  });
});

describe('keyColours', () => {
  const image = (pixels: number[][]): Uint8ClampedArray => {
    const out = new Uint8ClampedArray(pixels.length * 4);
    pixels.forEach((p, i) => out.set(p, i * 4));
    return out;
  };

  it('returns the distinct colours of an image in hue order, greys last', () => {
    const data = image([
      [0, 0, 255, 255],
      [255, 0, 0, 255],
      [255, 0, 0, 255],
      [240, 240, 240, 255],
      [240, 240, 240, 255],
      [240, 240, 240, 255],
    ]);
    const colours = keyColours(data, 6, 1, 4);
    expect(colours).toEqual([
      { r: 1, g: 0, b: 0 },
      { r: 0, g: 0, b: 1 },
      { r: 240 / 255, g: 240 / 255, b: 240 / 255 },
    ]);
  });

  it('skips transparent pixels and near-duplicates, and respects the count', () => {
    const data = image([
      [255, 0, 0, 255],
      [250, 4, 4, 255],
      [0, 200, 0, 0],
      [0, 0, 255, 255],
    ]);
    const colours = keyColours(data, 4, 1, 1);
    expect(colours.length).toBe(1);
    expect(colours[0].r).toBeGreaterThan(0.9);
    expect(keyColours(data, 4, 1, 5).length).toBe(2);
  });

  it('is empty for an empty image', () => {
    expect(keyColours(new Uint8ClampedArray(0), 0, 0, 5)).toEqual([]);
  });
});
