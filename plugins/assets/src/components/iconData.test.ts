import { describe, expect, it } from 'vitest';
import { batchIds, batchUrl, readBatch, sizedSvg } from './iconData';

describe('batchIds', () => {
  it('makes one request per set and splits long lists', () => {
    expect(batchIds(['ph:arrow-up', 'mdi:home', 'ph:arrow-down'])).toEqual([
      { prefix: 'ph', names: ['arrow-up', 'arrow-down'] },
      { prefix: 'mdi', names: ['home'] },
    ]);
    expect(batchIds(['ph:a', 'ph:b', 'ph:c'], 2).map((b) => b.names)).toEqual([['a', 'b'], ['c']]);
  });

  it('leaves out ids that are not icon names', () => {
    expect(batchIds(['ph:../x', 'nope', 'ph:ok'])).toEqual([{ prefix: 'ph', names: ['ok'] }]);
  });

  it('asks the same host for the set’s JSON', () => {
    expect(batchUrl({ prefix: 'ph', names: ['arrow-up', 'arrow-down'] })).toBe('https://api.iconify.design/ph.json?icons=arrow-up,arrow-down');
  });
});

describe('readBatch', () => {
  const json = {
    prefix: 'logos',
    width: 256,
    height: 256,
    icons: {
      google: { body: '<path d="M0 0"/>', height: 128 },
      square: { body: '<path fill="currentColor" d="M1 1"/>' },
      evil: { body: '<script>alert(1)</script><path d="M2 2"/>' },
    },
    aliases: { same: { parent: 'square' }, turned: { parent: 'square', rotate: 1 }, wide: { parent: 'same', width: 512 } },
    not_found: ['gone'],
  };
  const read = readBatch(json, { prefix: 'logos', names: ['google', 'square', 'same', 'turned', 'wide', 'evil', 'gone'] });

  it('uses the icon’s own size, then the set’s', () => {
    expect(read.google).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="2em" height="1em" viewBox="0 0 256 128"><path d="M0 0"/></svg>');
    expect(read.square).toContain('width="1em" height="1em" viewBox="0 0 256 256"');
  });

  it('follows aliases, and leaves turned ones to their own request', () => {
    expect(read.same).toBe(read.square);
    expect(read.wide).toContain('width="2em" height="1em" viewBox="0 0 512 256"');
    expect('turned' in read).toBe(false);
  });

  it('cleans what it reads and marks missing icons', () => {
    expect(read.evil).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 256 256"><path d="M2 2"/></svg>');
    expect(read.gone).toBeNull();
  });

  it('refuses an answer that is not a set', () => {
    expect(() => readBatch('Too Many Requests', { prefix: 'ph', names: ['a'] })).toThrow('cannot read');
  });
});

describe('sizedSvg', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1.333em" height="1em" viewBox="0 0 640 480"><rect width="640" height="480" fill="currentColor"/></svg>';

  it('sets the height, keeps the shape and leaves inner sizes alone', () => {
    expect(sizedSvg(svg, { height: 24 })).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24" viewBox="0 0 640 480"><rect width="640" height="480" fill="currentColor"/></svg>');
  });

  it('applies a colour', () => {
    expect(sizedSvg(svg, { height: 48, color: '#ff0000' })).toMatch(/width="64" height="48".*fill="#ff0000"/i);
  });
});
