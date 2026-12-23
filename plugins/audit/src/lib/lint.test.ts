import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SWITCHES,
  RULES,
  boundShare,
  emptyCounts,
  fractionalDetail,
  fractionalKeys,
  groupFindings,
  groupSides,
  isDefaultName,
  isFractional,
  isSafe,
  mergeSwitches,
  parseIgnored,
  roundBox,
  totalIssues,
  withIgnored,
  type BoxChecks,
  type Finding,
} from './lint';

const ALL: BoxChecks = { position: true, width: true, height: true };

describe('default names', () => {
  it('catches the names Figma hands out', () => {
    for (const name of ['Frame 12', 'Rectangle 3', 'Group 5', 'Ellipse 1', 'Line 2', 'Vector 44', 'Component 1', 'Section 7', 'image 12', 'Polygon 1', 'Star 9', 'Union', 'Subtract', 'Vector', 'Rectangle', 'Mask group', '  Frame 1321  ']) {
      expect(isDefaultName(name), name).toBe(true);
    }
  });

  it('leaves real names alone', () => {
    for (const name of ['Card', 'Frame 12 copy', 'Framework 2', 'Rectangle 3a', 'Group of 5', 'Button / Primary', 'Step 2', '12', 'Frame-12', 'Frame  12', '']) {
      expect(isDefaultName(name), name).toBe(false);
    }
  });

  it('keeps bare words that can be a real name', () => {
    // An icon called "Star" or a slot called "Image" is named on purpose. "Frame" alone is not.
    for (const name of ['Star', 'Line', 'Image', 'Section', 'Arrow', 'Component', 'Slice']) expect(isDefaultName(name), name).toBe(false);
    for (const name of ['Frame', 'Group', 'Ellipse', 'Exclude', 'Intersect']) expect(isDefaultName(name), name).toBe(true);
  });
});

describe('fractional values', () => {
  it('treats what Figma would show as whole as whole', () => {
    expect(isFractional(12)).toBe(false);
    expect(isFractional(12.0000001)).toBe(false);
    expect(isFractional(11.999)).toBe(false);
    expect(isFractional(12.5)).toBe(true);
    expect(isFractional(100.33)).toBe(true);
    expect(isFractional(-0.4)).toBe(true);
    expect(isFractional(12.01)).toBe(true);
  });

  it('lists only the values the layer sets itself', () => {
    const box = { x: 12.5, y: 40, width: 100.33, height: 23.7 };
    expect(fractionalKeys(box, ALL)).toEqual(['x', 'width', 'height']);
    expect(fractionalKeys(box, { position: false, width: true, height: false })).toEqual(['width']);
    expect(fractionalKeys(box, { position: false, width: false, height: false })).toEqual([]);
    expect(fractionalKeys({ x: 1, y: 2, width: 3, height: 4 }, ALL)).toEqual([]);
  });

  it('rounds the checked values and nothing else', () => {
    const box = { x: 12.5, y: -3.4, width: 100.33, height: 23.7 };
    expect(roundBox(box, ALL)).toEqual({ x: 13, y: -3, width: 100, height: 24 });
    expect(roundBox(box, { position: true, width: false, height: false })).toEqual({ x: 13, y: -3, width: 100.33, height: 23.7 });
    expect(roundBox(box, { position: false, width: true, height: false })).toEqual({ x: 12.5, y: -3.4, width: 100, height: 23.7 });
  });

  it('never rounds a size down to nothing', () => {
    expect(roundBox({ x: 0, y: 0, width: 0.4, height: 0.25 }, ALL)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    // A whole zero (the height of a line) is not fractional and stays.
    expect(roundBox({ x: 0, y: 0, width: 10.5, height: 0 }, ALL)).toEqual({ x: 0, y: 0, width: 11, height: 0 });
  });

  it('describes what is off', () => {
    const box = { x: 12.5, y: 40, width: 100.333333, height: 24 };
    expect(fractionalDetail(box, fractionalKeys(box, ALL))).toBe('X 12.5 · W 100.33');
  });
});

describe('summaries', () => {
  const counts = { ...emptyCounts(), unboundPaint: 20, noTextStyle: 5, hidden: 3, fractional: 9 };
  const finding = (rule: Finding['rule'], n: number): Finding => ({ rule, id: `${rule}:${n}`, name: `Layer ${n}`, path: `Screen / Layer ${n}`, detail: '' });
  const findings = [finding('unboundPaint', 1), finding('fractional', 1), finding('noTextStyle', 1), finding('unboundPaint', 2), finding('hidden', 1)];

  it('keeps the first eight rules and has every rule on but fixed sizes', () => {
    const ids = RULES.map((r) => r.id);
    for (const id of ['unboundPaint', 'noTextStyle', 'defaultName', 'hidden', 'missingFont', 'emptyContainer', 'fractional', 'lowOpacity']) expect(ids).toContain(id);
    expect(ids.length).toBe(17);
    expect(Object.keys(DEFAULT_SWITCHES).sort()).toEqual(ids.slice().sort());
    expect(ids.filter((id) => !DEFAULT_SWITCHES[id])).toEqual(['size']);
  });

  it('counts only the rules that are on', () => {
    expect(totalIssues(counts, DEFAULT_SWITCHES)).toBe(37);
    expect(totalIssues(counts, { ...DEFAULT_SWITCHES, unboundPaint: false, hidden: false })).toBe(14);
  });

  it('reads stored switches defensively', () => {
    expect(mergeSwitches(undefined)).toEqual(DEFAULT_SWITCHES);
    expect(mergeSwitches('nonsense')).toEqual(DEFAULT_SWITCHES);
    expect(mergeSwitches({ hidden: false, fractional: 'no', extra: true })).toEqual({ ...DEFAULT_SWITCHES, hidden: false });
  });

  it('works out the bound share', () => {
    expect(boundShare({ bound: 0, unbound: 0 })).toBeNull();
    expect(boundShare({ bound: 91, unbound: 9 })).toBe(91);
    expect(boundShare({ bound: 999, unbound: 1 })).toBe(99);
    expect(boundShare({ bound: 0, unbound: 4 })).toBe(0);
    expect(boundShare({ bound: 4, unbound: 0 })).toBe(100);
  });

  it('groups findings by rule in rule order', () => {
    const groups = groupFindings({ findings, counts }, DEFAULT_SWITCHES, 'all');
    expect(groups.map((g) => g.rule.id)).toEqual(['unboundPaint', 'noTextStyle', 'fractional', 'hidden']);
    expect(groups[0].count).toBe(20);
    expect(groups[0].rows.map((r) => r.id)).toEqual(['unboundPaint:1', 'unboundPaint:2']);
  });

  it('filters groups by tab and by switch', () => {
    expect(groupFindings({ findings, counts }, DEFAULT_SWITCHES, 'layers').map((g) => g.rule.id)).toEqual(['hidden']);
    expect(groupFindings({ findings, counts }, DEFAULT_SWITCHES, 'layout').map((g) => g.rule.id)).toEqual(['fractional']);
    expect(groupFindings({ findings, counts }, { ...DEFAULT_SWITCHES, unboundPaint: false }, 'colour')).toEqual([]);
  });
});

describe('sides with the same value', () => {
  const side = (field: string, label: string, value: number) => ({ field, label, value });
  const four = (l: number, r: number, t: number, b: number) => [side('l', 'Left', l), side('r', 'Right', r), side('t', 'Top', t), side('b', 'Bottom', b)];
  it('names each group', () => {
    expect(groupSides(four(16, 16, 16, 16), 4)).toEqual([{ fields: ['l', 'r', 't', 'b'], label: '', value: 16 }]);
    expect(groupSides(four(16, 16, 12, 8), 4).map((g) => `${g.label} ${g.value}`)).toEqual(['Left and right 16', 'Top 12', 'Bottom 8']);
    // Three alike while the fourth is zero and was never passed in: not "all".
    expect(groupSides(four(16, 16, 16, 0).slice(0, 3), 4)[0].label).toBe('Left, right and top');
  });
});

describe('ignored rules on a layer', () => {
  it('adds, removes and leaves nothing behind', () => {
    const one = withIgnored('', 'padding', true);
    expect(parseIgnored(one)).toEqual(['padding']);
    const two = withIgnored(one, 'gap', true);
    expect(parseIgnored(two)).toEqual(['padding', 'gap']);
    expect(withIgnored(withIgnored(two, 'gap', false), 'padding', false)).toBe('');
  });
  it('reads damaged data as nothing ignored', () => {
    expect(parseIgnored('{')).toEqual([]);
    expect(parseIgnored('{"padding":true}')).toEqual([]);
    expect(parseIgnored('["padding","no such rule"]')).toEqual(['padding']);
  });
});

describe('safe fixes', () => {
  it('are the ones that change nothing visible, and rounding', () => {
    expect(isSafe({})).toBe(false);
    expect(isSafe({ fix: { kind: 'variable', to: 'space/4', value: '16', exact: true } })).toBe(true);
    expect(isSafe({ fix: { kind: 'variable', to: 'space/4', value: '16', exact: false } })).toBe(false);
    expect(isSafe({ fix: { kind: 'round', to: '12', value: '', exact: false } })).toBe(true);
  });
});
