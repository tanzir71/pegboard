import { describe, expect, it } from 'vitest';
import { completeStyle, connectedLinks, mixedFields } from './flowStyle';

describe('completeStyle', () => {
  it('reads a connector saved before the newer settings existed, and keeps its look', () => {
    expect(completeStyle({ style: 'elbow', start: 'none', end: 'triangle', weight: 3, color: '#6A4366', dash: 'dashed', label: 'yes' })).toEqual({
      style: 'elbow',
      start: 'none',
      end: 'triangle',
      weight: 3,
      color: '#6A4366',
      dash: 'dashed',
      label: 'yes',
      fromSide: 'auto',
      toSide: 'auto',
      radius: 0,
      labelAt: 'middle',
      avoid: false,
      spread: true,
    });
  });

  it('replaces values it cannot read', () => {
    const odd = { style: 'zigzag', end: 'crowfoot', weight: -1, fromSide: 'middle', labelAt: 5 } as unknown as Parameters<typeof completeStyle>[0];
    expect(completeStyle(odd)).toMatchObject({ style: 'elbow', end: 'arrow', weight: 2, fromSide: 'auto', labelAt: 'middle' });
  });
});

describe('mixedFields', () => {
  it('names the settings that differ', () => {
    const base = completeStyle({});
    expect(mixedFields([base])).toEqual([]);
    expect(mixedFields([base, { ...base, weight: 4 }, { ...base, avoid: true }])).toEqual(['weight', 'avoid']);
  });
});

describe('connectedLinks', () => {
  const links = [
    { from: 'a', to: 'b' },
    { from: 'x', to: 'y' },
    { from: 'b', to: 'c' },
    { from: 'd', to: 'c' },
  ];
  it('gathers everything that shares a layer, directly or through another one', () => {
    expect(connectedLinks(links, [3])).toEqual([0, 2, 3]);
    expect(connectedLinks(links, [1])).toEqual([1]);
    expect(connectedLinks(links, [])).toEqual([]);
  });
});
