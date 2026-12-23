import { describe, expect, it } from 'vitest';
import { luminance } from '@ofp/shared';
import { DEVICES, DEVICE_GROUPS, FINISHES, SHELL_DARK, SHELL_LIGHT, deviceDef, deviceGeometry, fitCover, mockupName, screenSize, shellHex, shellIsMetal, shellPalette, snapshotScale, solidShape, type DeviceGeometry } from './devices';

const part = (g: DeviceGeometry, name: string) => {
  const found = g.parts.find((p) => p.name === name);
  if (!found) throw new Error(`no part named ${name}`);
  return found;
};

describe('screenSize', () => {
  it('uses the frame size as it is when the device follows the frame', () => {
    expect(screenSize('phone', 390, 844, 'frame')).toEqual({ width: 390, height: 844 });
    expect(screenSize('laptop', 390.4, 843.6, 'frame')).toEqual({ width: 390, height: 844 });
  });
  it('keeps the device proportions otherwise, at the frame width', () => {
    expect(screenSize('phone', 390, 844, 'device')).toEqual({ width: 390, height: 845 });
    expect(screenSize('laptop', 1440, 3000, 'device')).toEqual({ width: 1440, height: 900 });
    expect(screenSize('monitor', 1920, 500, 'device')).toEqual({ width: 1920, height: 1080 });
    expect(screenSize('browser', 800, 4000, 'device')).toEqual({ width: 800, height: 500 });
  });
  it('turns phones and tablets to landscape for a wide frame, but not laptops', () => {
    expect(screenSize('phone', 780, 360, 'device')).toEqual({ width: 780, height: 360 });
    expect(screenSize('tablet', 1024, 600, 'device')).toEqual({ width: 1024, height: 768 });
    expect(screenSize('laptop', 390, 844, 'device')).toEqual({ width: 390, height: 244 });
  });
  it('never returns a screen smaller than 16 px', () => {
    expect(screenSize('phone', 0, -5, 'frame')).toEqual({ width: 16, height: 16 });
    expect(screenSize('phone', NaN, 100, 'frame')).toEqual({ width: 16, height: 100 });
  });
});

describe('deviceGeometry', () => {
  it('builds a phone around the screen with an even bezel', () => {
    const g = deviceGeometry('phone', 360, 780);
    expect(g.width).toBe(388);
    expect(g.height).toBe(808);
    expect(g.screen).toEqual({ x: 14, y: 14, width: 360, height: 780, radii: [40, 40, 40, 40] });
    expect(g.bezel).toEqual({ top: 14, right: 14, bottom: 14, left: 14 });
    expect(part(g, 'Body')).toEqual({ name: 'Body', shape: 'rect', role: 'body', x: 0, y: 0, width: 388, height: 808, radii: [54, 54, 54, 54], outline: 1 });
    expect(part(g, 'Speaker')).toEqual({ name: 'Speaker', shape: 'rect', role: 'detail', x: 169, y: 5, width: 50, height: 4, radii: [2, 2, 2, 2], outline: 0 });
  });
  it('moves the phone speaker to the short side in landscape', () => {
    const g = deviceGeometry('phone', 780, 360);
    expect(g.width).toBe(808);
    expect(part(g, 'Speaker')).toMatchObject({ x: 5, y: 169, width: 4, height: 50 });
  });
  it('builds a tablet with a camera in the top bezel', () => {
    const g = deviceGeometry('tablet', 768, 1024);
    expect([g.width, g.height]).toEqual([838, 1094]);
    expect(g.screen).toEqual({ x: 35, y: 35, width: 768, height: 1024, radii: [23, 23, 23, 23] });
    expect(part(g, 'Camera')).toMatchObject({ shape: 'ellipse', x: 414, y: 12, width: 11, height: 11 });
  });
  it('builds a laptop: a lid that holds the screen and a wider base', () => {
    const g = deviceGeometry('laptop', 1440, 900);
    expect([g.width, g.height]).toEqual([1731, 995]);
    expect(g.screen).toEqual({ x: 146, y: 26, width: 1440, height: 900, radii: [3, 3, 3, 3] });
    expect(g.bezel).toEqual({ top: 26, right: 26, bottom: 39, left: 26 });
    expect(part(g, 'Lid')).toMatchObject({ x: 120, y: 0, width: 1492, height: 965, radii: [29, 29, 0, 0] });
    expect(part(g, 'Base')).toMatchObject({ x: 0, y: 965, width: 1731, height: 30, radii: [2, 2, 18, 18] });
    expect(part(g, 'Hinge')).toMatchObject({ x: 120, y: 965, width: 1492, height: 9, role: 'detail' });
  });
  it('builds a monitor with a chin, a neck and a foot', () => {
    const g = deviceGeometry('monitor', 1920, 1080);
    expect([g.width, g.height]).toEqual([1966, 1322]);
    expect(g.screen).toEqual({ x: 23, y: 23, width: 1920, height: 1080, radii: [0, 0, 0, 0] });
    expect(g.bezel).toEqual({ top: 23, right: 23, bottom: 55, left: 23 });
    expect(part(g, 'Body')).toMatchObject({ x: 0, y: 0, width: 1966, height: 1158 });
    expect(part(g, 'Neck')).toMatchObject({ x: 885, y: 1158, width: 197, height: 139 });
    expect(part(g, 'Foot')).toMatchObject({ x: 688, y: 1297, width: 590, height: 25 });
    expect(g.parts.map((p) => p.name)).toEqual(['Neck', 'Foot', 'Body', 'Light']);
  });
  it('builds a browser window: a bar with three buttons and an address field, then the page', () => {
    const g = deviceGeometry('browser', 1440, 900);
    expect([g.width, g.height]).toEqual([1440, 946]);
    expect(g.screen).toEqual({ x: 0, y: 46, width: 1440, height: 900, radii: [0, 0, 12, 12] });
    expect(g.bezel).toEqual({ top: 46, right: 0, bottom: 0, left: 0 });
    expect(g.parts.map((p) => p.name)).toEqual(['Window', 'Button 1', 'Button 2', 'Button 3', 'Address field']);
    expect(part(g, 'Button 2')).toMatchObject({ shape: 'ellipse', x: 37, y: 17, width: 12, height: 12 });
    expect(part(g, 'Address field')).toMatchObject({ x: 91, y: 10, width: 1331, height: 26, role: 'field', radii: [8, 8, 8, 8] });
  });
  it('draws a line around windows and sheets, above the picture that would hide it', () => {
    for (const kind of ['browser', 'browser-tabs', 'browser-minimal', 'poster', 'card'] as const) {
      const g = deviceGeometry(kind, 800, 500);
      expect((g.over || []).filter((p) => p.role === 'edge')).toMatchObject([{ x: 0, y: 0, width: g.width, height: g.height, outline: 1 }]);
    }
  });
  it('leaves out what does not fit a very narrow browser', () => {
    const g = deviceGeometry('browser', 60, 200);
    expect(g.parts.map((p) => p.name)).toEqual(['Window', 'Button 1', 'Button 2', 'Button 3']);
    expect(deviceGeometry('browser', 16, 200).parts.map((p) => p.name)).toEqual(['Window']);
  });
  it('keeps every part and the screen inside the outer size, on whole pixels, for any screen', () => {
    const sizes: Array<[number, number]> = [[16, 16], [320, 568], [780, 360], [1024, 768], [1440, 900], [3840, 2160], [333.3, 777.7]];
    for (const device of DEVICES) {
      for (const [w, h] of sizes) {
        const g = deviceGeometry(device.kind, w, h);
        expect(g.screen.width).toBe(Math.round(w));
        expect(g.screen.height).toBe(Math.round(h));
        for (const box of [...g.parts, ...(g.over || []), g.screen]) {
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(g.width);
          expect(box.y + box.height).toBeLessThanOrEqual(g.height);
          expect(box.width).toBeGreaterThan(0);
          expect(box.height).toBeGreaterThan(0);
          for (const v of [box.x, box.y, box.width, box.height]) expect(Number.isInteger(v)).toBe(true);
        }
        // The bezels are exactly the gap between the screen and the part that holds it.
        expect(g.screen.y).toBe(g.bezel.top);
      }
    }
  });
});

describe('the catalogue', () => {
  it('has every device once, in a group that exists', () => {
    const groups = DEVICE_GROUPS.map((g) => g.id);
    expect(new Set(DEVICES.map((d) => d.kind)).size).toBe(DEVICES.length);
    expect(new Set(DEVICES.map((d) => d.label)).size).toBe(DEVICES.length);
    for (const d of DEVICES) expect(groups).toContain(d.group);
    for (const g of groups) expect(DEVICES.some((d) => d.group === g)).toBe(true);
  });
  it('gives every device its own geometry', () => {
    const seen = new Set<string>();
    for (const d of DEVICES) {
      const g = deviceGeometry(d.kind, 900, 900);
      expect(g.kind).toBe(d.kind);
      seen.add(JSON.stringify([g.parts, g.over, g.screen]));
    }
    expect(seen.size).toBe(DEVICES.length);
  });
  it('puts cut-outs at the top, and at the side once turned', () => {
    const up = deviceGeometry('phone-notch', 390, 844);
    const notch = (up.over || [])[0];
    expect(notch).toMatchObject({ name: 'Notch', role: 'glass', y: up.screen.y, width: 179, height: 29 });
    expect(Math.abs(notch.x + notch.width / 2 - up.width / 2)).toBeLessThanOrEqual(0.5);
    const side = deviceGeometry('phone-notch', 844, 390);
    expect((side.over || [])[0]).toMatchObject({ x: side.screen.x, width: 29, height: 179 });
  });
  it('draws a round watch as a circle', () => {
    const g = deviceGeometry('watch-round', 192, 192);
    expect(g.screen.radii).toEqual([96, 96, 96, 96]);
    const c = g.parts.find((p) => p.name === 'Case');
    expect(c && c.radii[0] * 2).toBe(c && c.width);
  });
});

describe('solidShape', () => {
  it('follows the frame as far as the device can', () => {
    expect(solidShape('phone', 390, 844, 'frame')).toEqual({ aspect: 390 / 844, turned: false });
    expect(solidShape('phone', 390, 3000, 'frame')).toEqual({ aspect: 0.42, turned: false });
    expect(solidShape('laptop', 390, 844, 'frame')).toEqual({ aspect: 1.3, turned: false });
  });
  it('turns a phone for a wide frame and keeps its upright shape', () => {
    expect(solidShape('phone', 844, 390, 'frame')).toEqual({ aspect: 390 / 844, turned: true });
  });
  it('keeps a round watch round and every sample in its own range', () => {
    expect(solidShape('watch-round', 390, 844, 'frame').aspect).toBe(1);
    for (const d of DEVICES) {
      const own = d.sample.width / d.sample.height;
      expect(own).toBeGreaterThanOrEqual(d.range[0]);
      expect(own).toBeLessThanOrEqual(d.range[1]);
      expect(solidShape(d.kind, 500, 400, 'device').aspect).toBe(own);
    }
  });
});

describe('finishes', () => {
  it('are named, valid and different', () => {
    expect(new Set(FINISHES.map((f) => f.hex)).size).toBe(FINISHES.length);
    for (const f of FINISHES) expect(shellHex(f.id, '#000000')).toBe(f.hex);
  });
  it('are metal on devices and paint on paper and windows', () => {
    expect(shellIsMetal('light', 'phone')).toBe(true);
    expect(shellIsMetal('white', 'phone')).toBe(false);
    expect(shellIsMetal('custom', 'laptop')).toBe(true);
    expect(shellIsMetal('light', 'browser')).toBe(false);
    expect(shellIsMetal('gold', 'book')).toBe(false);
    expect(deviceDef('nothing' as never).kind).toBe('phone');
  });
});

describe('fitCover', () => {
  it('keeps a long page at its own scale and shows the top', () => {
    expect(fitCover({ width: 1440, height: 3000 }, { width: 1440, height: 900 })).toEqual({ scale: 1, width: 1440, height: 3000, x: 0, y: 0 });
  });
  it('scales up a short frame and centres the overflow across', () => {
    expect(fitCover({ width: 800, height: 300 }, { width: 800, height: 600 })).toEqual({ scale: 2, width: 1600, height: 600, x: -400, y: 0 });
  });
  it('scales down a frame that is larger than the screen both ways', () => {
    expect(fitCover({ width: 2000, height: 1000 }, { width: 500, height: 500 })).toEqual({ scale: 0.5, width: 1000, height: 500, x: -250, y: 0 });
  });
});

describe('snapshotScale', () => {
  it('exports at 2x until a side would pass 4096 px', () => {
    expect(snapshotScale(390, 844)).toBe(2);
    expect(snapshotScale(2048, 1000)).toBe(2);
    expect(snapshotScale(1440, 6000)).toBeCloseTo(0.6827, 4);
    expect(snapshotScale(3000, 1000)).toBeCloseTo(1.3653, 4);
    expect(Math.round(6000 * snapshotScale(1440, 6000))).toBe(4096);
  });
});

describe('shell colours', () => {
  it('picks the preset or the custom colour', () => {
    expect(shellHex('light', '#123456')).toBe(SHELL_LIGHT);
    expect(shellHex('dark', '#123456')).toBe(SHELL_DARK);
    expect(shellHex('custom', '#123456')).toBe('#123456');
    expect(shellHex('custom', 'nonsense')).toBe(SHELL_DARK);
  });
  it('darkens details on a light shell and lightens them on a dark one', () => {
    const light = shellPalette(SHELL_LIGHT);
    expect(luminance(light.detail)).toBeLessThan(luminance(light.line));
    expect(luminance(light.line)).toBeLessThan(luminance(light.field));
    expect(luminance(light.field)).toBeLessThan(luminance(light.body));
    const dark = shellPalette(SHELL_DARK);
    expect(luminance(dark.detail)).toBeGreaterThan(luminance(dark.line));
    expect(luminance(dark.line)).toBeGreaterThan(luminance(dark.field));
    expect(luminance(dark.field)).toBeGreaterThan(luminance(dark.body));
  });
  it('keeps the body colour exactly', () => {
    const p = shellPalette('#FF8000');
    expect(p.body.r).toBeCloseTo(1, 5);
    expect(p.body.g).toBeCloseTo(128 / 255, 5);
    expect(p.body.b).toBeCloseTo(0, 5);
  });
});

describe('mockupName', () => {
  it('names the layer after the device and the frame', () => {
    expect(mockupName('phone', 'Home / Mobile')).toBe('Mockup / Phone / Home / Mobile');
  });
});
