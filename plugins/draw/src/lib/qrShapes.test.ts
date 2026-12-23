import { describe, expect, it } from 'vitest';
import { encodeQr, qrParts, qrSvg, type QrStyle } from './qr';
import { placeLogo } from './qrCover';
import { eyeBallPath, eyeFramePath, modulesPath, outlines, type ModuleShape } from './qrShapes';

const grid = (...lines: string[]) => lines.map((line) => Array.from(line, (c) => c === '1'));
const area = (loop: Array<[number, number]>) => loop.reduce((sum, [x, y], i) => sum + x * loop[(i + 1) % loop.length][1] - loop[(i + 1) % loop.length][0] * y, 0) / 2;

describe('outlines', () => {
  it('traces a joined area once, with a hole running the other way', () => {
    const loops = outlines(grid('111', '101', '111'));
    expect(loops).toHaveLength(2);
    expect(loops.map(area).sort((p, q) => p - q)).toEqual([-1, 9]);
    // Four corners each: no points left over in the middle of a side.
    expect(loops.map((l) => l.length)).toEqual([4, 4]);
  });

  it('keeps two modules that only touch at a corner apart', () => {
    expect(outlines(grid('10', '01')).map(area)).toEqual([1, 1]);
    expect(outlines(grid('01', '10')).map(area)).toEqual([1, 1]);
  });

  it('covers exactly the dark modules of a real code', () => {
    const { modules } = encodeQr('https://example.com/spring-menu', 'M');
    const dark = modules.reduce((sum, line) => sum + line.filter(Boolean).length, 0);
    expect(outlines(modules).reduce((sum, loop) => sum + area(loop), 0)).toBe(dark);
    for (const loop of outlines(modules)) {
      loop.forEach(([x, y], i) => {
        const [px, py] = loop[(i + loop.length - 1) % loop.length];
        const [qx, qy] = loop[(i + 1) % loop.length];
        // Every point is a real corner, so rounding it never leaves a nick in a straight side.
        expect((x - px) * (qy - y) - (y - py) * (qx - x)).not.toBe(0);
      });
    }
  });
});

describe('modulesPath', () => {
  const pair = grid('11', '00');
  it('joins neighbours into capsules along rows or columns', () => {
    expect(modulesPath(pair, 10, 0, 'row').match(/M/g)).toHaveLength(1);
    expect(modulesPath(pair, 10, 0, 'column').match(/M/g)).toHaveLength(2);
    expect(modulesPath(grid('1'), 10, 0, 'row')).toBe('M5 0.8H5A4.2 4.2 0 0 1 5 9.2H5A4.2 4.2 0 0 1 5 0.8z');
  });

  it('rounds a joined pair at its four outer corners only', () => {
    const d = modulesPath(pair, 10, 0, 'rounded');
    expect(d.match(/A/g)).toHaveLength(4);
    expect(d.match(/A5 5 0 0 1/g)).toHaveLength(4);
    // An L has one inner corner, which is filled the other way.
    expect(modulesPath(grid('10', '11'), 10, 0, 'rounded').match(/A5 5 0 0 0/g)).toHaveLength(1);
  });

  it('draws every shape differently', () => {
    const shapes: ModuleShape[] = ['square', 'rounded', 'tile', 'dot', 'diamond', 'cross', 'column', 'row'];
    expect(new Set(shapes.map((s) => modulesPath(grid('110', '011', '101'), 10, 0, s))).size).toBe(8);
  });
});

describe('eyes', () => {
  it('leaves a ring one module wide around a gap one module wide', () => {
    expect(eyeFramePath('square', 0, 0, 10, 'top-left')).toBe('M0 0H70V70H0V0zM10 10V60H60V10z');
    expect(eyeBallPath('square', 0, 0, 10, 'top-left')).toBe('M20 20H50V50H20V20z');
  });

  it('points a shield at the middle of the code from each corner', () => {
    const sharp = (corner: 'top-left' | 'top-right' | 'bottom-left') => eyeFramePath('shield', 0, 0, 10, corner).split('z')[0];
    expect(sharp('top-left')).toContain('V70H'); // bottom right
    expect(sharp('top-right')).toContain('H0V'); // bottom left
    expect(sharp('bottom-left')).toContain('H70V'); // top right
  });

  it('become parts of their own only when they differ from the modules', () => {
    const qr = encodeQr('https://example.com', 'M');
    const style: QrStyle = { size: 250, quiet: 0, shape: 'square', fg: '#000000', bg: null };
    expect(qrParts(qr, style).map((p) => p.name)).toEqual(['Modules']);
    expect(qrParts(qr, { ...style, eyeColor: '#000000' }).map((p) => p.name)).toEqual(['Modules']);
    const red = qrParts(qr, { ...style, eyeColor: '#B3261E' });
    expect(red.map((p) => [p.name, p.fill])).toEqual([['Modules', '#000000'], ['Eye frames', '#B3261E'], ['Eye centres', '#B3261E']]);
    // Nothing of an eye stays behind in the modules: the first row starts after the eye and its gap.
    expect(red[0].d.startsWith('M80 0') || Number(/^M(\d+)/.exec(red[0].d)![1]) >= 80).toBe(true);
  });
});

describe('a logo in the SVG', () => {
  it('sits in the middle, over an empty patch, and only when there is a picture', () => {
    const qr = encodeQr('https://example.com', 'H');
    const style: QrStyle = { size: (qr.count + 8) * 10, quiet: 4, shape: 'square', fg: '#000000', bg: '#FFFFFF' };
    const place = placeLogo(qr.count, 1, { share: 0.2, pad: 0.5, area: 'square' });
    const svg = qrSvg(qr, style, true, place, 'data:image/png;base64,AA==');
    const [, x, y, w, h] = /<image x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(svg)!.map(Number);
    expect(x + w / 2).toBeCloseTo(style.size / 2, 1);
    expect(y + h / 2).toBeCloseTo(style.size / 2, 1);
    expect(qrSvg(qr, style, true, place)).not.toContain('<image');
  });
});
