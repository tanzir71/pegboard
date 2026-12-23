import { describe, expect, it } from 'vitest';
import { LAYOUTS, SITES, chromeOf, cutRows, drawnAs, kindOf, layoutOf, layoutsFor, pickScreens, placeScreens, planShots, rowActivity, shapeOf, suggested, wholeHeight, widestUse, type LayoutId, type ScreenInfo, type ShotPlanOptions } from './shots';

const phone = (n: number): ScreenInfo => ({ id: `p${n}`, name: `Phone ${n}`, width: 390, height: 844 });
const desk = (n: number): ScreenInfo => ({ id: `d${n}`, name: `Desk ${n}`, width: 1440, height: 900 });
const page = (n: number): ScreenInfo => ({ id: `l${n}`, name: `Page ${n}`, width: 1440, height: 5200 });
const phones = [1, 2, 3, 4, 5].map(phone);
const all = [...phones, desk(1), desk(2), page(1), page(2)];
const options = (over: Partial<ShotPlanOptions> = {}): ShotPlanOptions => ({ sites: ['dribbble'], layouts: ['row'], from: {}, frame: 'none', ...over });
const ids = (list: ReadonlyArray<{ id: string }>) => list.map((x) => x.id);

describe('kinds of screens', () => {
  it('tells them apart by shape and size', () => {
    expect(kindOf(phone(1))).toBe('phone');
    expect(kindOf({ width: 390, height: 3000 })).toBe('phone');
    expect(kindOf(desk(1))).toBe('window');
    expect(kindOf({ width: 1080, height: 1080 })).toBe('window');
    expect(kindOf(page(1))).toBe('page');
    expect(kindOf({ width: 834, height: 1194 })).toBe('page');
  });

  it('shows the first screen of what scrolls, unless the whole page is wanted', () => {
    expect(shapeOf({ width: 390, height: 3000 }, 'phone', 'none')).toBeCloseTo(2.1655, 3);
    expect(shapeOf(page(1), 'window', 'none')).toBeCloseTo(0.66, 3);
    expect(shapeOf({ width: 1080, height: 1080 }, 'window', 'none')).toBe(1);
    expect(shapeOf(page(1), 'page', 'none', true)).toBeCloseTo(5200 / 1440, 3);
    expect(drawnAs(layoutOf('window')!, page(1))).toBe('window');
    expect(drawnAs(layoutOf('long')!, page(1))).toBe('page');
  });

  it('makes room for the rim of a phone and the bar of a window', () => {
    const { rim } = chromeOf('phone', 'dark');
    expect(shapeOf(phone(1), 'phone', 'dark')).toBeCloseTo((844 / 390) * (1 - 2 * rim) + 2 * rim, 4);
    expect(shapeOf(desk(1), 'window', 'light')).toBeCloseTo(0.625 + chromeOf('window', 'light').bar, 4);
  });
});

describe('layouts', () => {
  const kinds: Record<string, ScreenInfo> = { phone: phone(1), window: desk(1), page: page(1) };
  const shapesOf = (id: LayoutId): number[] => {
    const layout = layoutOf(id)!;
    if (layout.kind === 'mix') return [shapeOf(desk(1), 'window', 'none'), shapeOf(phone(1), 'phone', 'none')];
    return Array.from({ length: layout.screens }, () => shapeOf(kinds[layout.kind], layout.kind as 'phone', 'none', layout.kind === 'page'));
  };
  /** Layouts that run off the picture on purpose. */
  const cropped: LayoutId[] = ['close', 'crop', 'steps', 'wall', 'plane', 'corner', 'tilt', 'single', 'long', 'longs'];

  for (const { id } of LAYOUTS) {
    for (const site of SITES) {
      it(`${id} fits ${site.label}`, () => {
        const shapes = shapesOf(id);
        const canvas = { width: site.width, height: id === 'whole' ? wholeHeight(site.width, shapes[0]) : site.height };
        const items = placeScreens(id, shapes, canvas);
        expect(items.length).toBeGreaterThan(0);
        for (const item of items) {
          expect(item.screen).toBeLessThan(shapes.length);
          expect(item.height / item.width).toBeCloseTo(id === 'stack' ? shapes[0] : shapes[item.screen], 3);
          // Every one of them is seen.
          const half = Math.hypot(item.width, item.height) / 2;
          expect(item.cx + half).toBeGreaterThan(0);
          expect(item.cx - half).toBeLessThan(canvas.width);
          if (cropped.indexOf(id) !== -1) continue;
          expect(item.cx - item.width / 2).toBeGreaterThan(canvas.width * 0.04);
          expect(item.cx + item.width / 2).toBeLessThan(canvas.width * 0.96);
          expect(item.cy - item.height / 2).toBeGreaterThan(canvas.height * 0.01);
          expect(item.cy + item.height / 2).toBeLessThan(canvas.height * 0.99);
        }
      });
    }
  }

  it('keeps the measured size of three phones in a row', () => {
    const [first, second] = placeScreens('row', shapesOf('row'), { width: 3200, height: 2400 });
    expect(first.width / 3200).toBeGreaterThan(0.26);
    expect(first.width / 3200).toBeLessThan(0.285);
    const gap = (second.cx - first.cx - first.width) / 3200;
    expect(gap).toBeGreaterThan(0.025);
    expect(gap).toBeLessThan(0.04);
  });

  it('shows short screens whole where tall ones run off the edge', () => {
    const items = placeScreens('crop', [1, 1], { width: 3200, height: 2400 });
    for (const item of items) expect(item.cy + item.height / 2).toBeLessThan(2400);
    const tall = placeScreens('crop', [2.16, 2.16], { width: 3200, height: 2400 });
    for (const item of tall) expect(item.cy + item.height / 2).toBeGreaterThan(2400);
  });

  it('mixes the screens of a wall', () => {
    for (let count = 2; count <= 12; count++) {
      const items = placeScreens('wall', Array.from({ length: count }, () => 2.16), { width: 3200, height: 2400 });
      // There is room for thirteen, some of which only show a corner.
      expect(new Set(items.map((i) => i.screen)).size).toBeGreaterThanOrEqual(Math.min(count, 8));
      // The screen in the middle is the first one, and it has others on both sides.
      const middle = items.find((i) => i.cx === 1600 && i.cy === 1200)!;
      expect(middle.screen).toBe(0);
    }
  });

  it('covers the whole picture with a wall', () => {
    for (const { id, shape } of [{ id: 'wall' as const, shape: 2.16 }, { id: 'plane' as const, shape: 0.62 }]) {
      const canvas = { width: 2400, height: 1350 };
      const items = placeScreens(id, [shape, shape, shape], canvas);
      // Look on a grid of points: each lies in a screen or in the narrow gap beside one.
      let empty = 0;
      for (let x = 0; x <= 20; x++) {
        for (let y = 0; y <= 12; y++) {
          const px = (x / 20) * canvas.width;
          const py = (y / 12) * canvas.height;
          const hit = items.some((i) => {
            const a = (-i.turn * Math.PI) / 180;
            const dx = (px - i.cx) * Math.cos(a) - (py - i.cy) * Math.sin(a);
            const dy = (px - i.cx) * Math.sin(a) + (py - i.cy) * Math.cos(a);
            return Math.abs(dx) <= i.width / 2 + 60 && Math.abs(dy) <= i.height / 2 + 60;
          });
          if (!hit) empty++;
        }
      }
      expect(empty).toBe(0);
    }
  });
});

describe('which layouts to offer', () => {
  it('offers only what the screens can fill', () => {
    expect(ids(layoutsFor([phone(1)]))).toEqual(['one', 'close']);
    expect(ids(layoutsFor([desk(1)]))).toEqual(['window', 'stack', 'tilt', 'corner', 'air']);
    expect(ids(layoutsFor([phone(1), desk(1)]))).toContain('both');
    expect(ids(layoutsFor(phones))).not.toContain('window');
    expect(ids(layoutsFor([page(1)]))).toContain('whole');
    // A long page also fits a window, which shows its first part.
    expect(ids(layoutsFor([page(1)]))).toContain('window');
    expect(ids(layoutsFor([page(1)]))).not.toContain('long');
    expect(layoutsFor([])).toEqual([]);
  });

  it('suggests no more than there are screens, and lists those first', () => {
    expect(suggested([phone(1)])).toEqual(['one']);
    expect(suggested(phones)).toHaveLength(4);
    const list = layoutsFor(all);
    expect(ids(list).slice(0, 4)).toEqual(suggested(all));
    expect(new Set(ids(list)).size).toBe(list.length);
  });

  it('offers a whole page only when a chosen site can show it', () => {
    expect(ids(layoutsFor([page(1)]))).toContain('whole');
    expect(ids(layoutsFor([page(1)], ['dribbble', 'behance']))).toContain('whole');
    expect(ids(layoutsFor([page(1)], ['dribbble']))).not.toContain('whole');
    for (const site of SITES) expect(planShots([page(1)], options({ sites: [site.id], layouts: suggested([page(1)], [site.id]) })).length).toBeGreaterThan(0);
  });

  it('takes screens in order, starts further on when asked, and wraps round', () => {
    const row = layoutOf('row')!;
    expect(ids(pickScreens(row, phones, 0))).toEqual(['p1', 'p2', 'p3']);
    expect(ids(pickScreens(row, phones, 4))).toEqual(['p5', 'p1', 'p2']);
    expect(ids(pickScreens(layoutOf('both')!, all, 1))).toEqual(['d2', 'p2']);
    // A wall shows each once in turn, not the same ones twice.
    expect(ids(pickScreens(layoutOf('wall')!, phones, 0))).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });
});

describe('a set of pictures', () => {
  it('numbers them and names them after the first screen', () => {
    const shots = planShots(phones, options({ layouts: ['row', 'one'], from: { one: 2 } }));
    expect(shots.map((s) => s.path)).toEqual(['01-phone-1', '02-phone-3']);
    expect(shots[0]).toMatchObject({ width: 3200, height: 2400, cover: false });
  });

  it('gives each site a folder, and Behance a cover', () => {
    const shots = planShots(phones, options({ sites: ['dribbble', 'behance', 'wide'], layouts: ['row'] }));
    expect(shots.map((s) => s.path)).toEqual(['dribbble/01-phone-1', 'behance/00-cover', 'behance/01-phone-1', '16x9/01-phone-1']);
    expect(shots[1]).toMatchObject({ width: 1616, height: 1264, cover: true });
  });

  it('makes whole pages only where tall pictures are taken', () => {
    const shots = planShots([page(1), phone(1)], options({ sites: ['dribbble', 'behance'], layouts: ['one', 'whole'] }));
    expect(shots.map((s) => `${s.site.id} ${s.layout.id}`)).toEqual(['dribbble one', 'behance one', 'behance one', 'behance whole']);
    const whole = shots[3];
    expect(whole.width).toBe(2800);
    expect(whole.height).toBeGreaterThan(whole.width * 2);
    expect(whole.items[0].height / whole.items[0].width).toBeCloseTo(5200 / 1440, 3);
  });

  it('keeps names usable as file names', () => {
    const shots = planShots([{ ...phone(1), name: 'Início / "Tour" 02' }], options({ layouts: ['one'] }));
    expect(shots[0].path).toBe('01-início-tour-02');
    expect(planShots([{ ...phone(1), name: '///' }], options({ layouts: ['one'] }))[0].path).toBe('01-shot');
  });

  it('shows the first part of a long page in a window', () => {
    const [shot] = planShots([page(1)], options({ layouts: ['window'] }));
    expect(shot.items[0].height / shot.items[0].width).toBeCloseTo(0.66, 3);
    expect(shot.items[0].width / shot.width).toBeCloseTo(0.9, 2);
  });

  it('passes over layouts that the screens cannot fill', () => {
    expect(planShots([phone(1)], options({ layouts: ['row', 'window'] }))).toEqual([]);
  });

  it('knows the largest size a screen is drawn at', () => {
    const shots = planShots(phones, options({ layouts: ['row', 'close'] }));
    expect(widestUse(shots, 'p1', 'none')).toBeCloseTo(0.46 * 3200, 0);
    expect(widestUse(shots, 'p2', 'none')).toBeLessThan(0.3 * 3200);
    expect(widestUse(shots, 'p5', 'none')).toBe(0);
  });
});

describe('long pages', () => {
  it('leaves a picture that fits alone', () => {
    expect(cutRows(900, 1000, [1, 1, 1])).toEqual([]);
  });

  it('cuts at calm rows and never leaves a piece too tall', () => {
    const height = 23000;
    const most = 9000;
    // Busy everywhere, with calm bands near a third and two thirds.
    const busy = Array.from({ length: 1000 }, (_, i) => ((i > 300 && i < 320) || (i > 680 && i < 700) ? 0 : 20));
    const cuts = cutRows(height, most, busy);
    expect(cuts).toHaveLength(2);
    expect(busy[Math.floor((cuts[0] / height) * 1000)]).toBe(0);
    expect(busy[Math.floor((cuts[1] / height) * 1000)]).toBe(0);
    [0, ...cuts].forEach((from, i) => expect((cuts[i] ?? height) - from).toBeLessThanOrEqual(most));
  });

  it('holds for any height', () => {
    for (let height = 500; height < 60000; height += 1777) {
      const cuts = cutRows(height, 5000, Array.from({ length: 300 }, (_, i) => (i * 7919) % 23));
      const edges = [0, ...cuts, height];
      for (let i = 1; i < edges.length; i++) {
        expect(edges[i]).toBeGreaterThan(edges[i - 1]);
        expect(edges[i] - edges[i - 1]).toBeLessThanOrEqual(5000);
      }
      expect(edges.length - 1).toBe(Math.max(1, Math.ceil(height / 5000)));
    }
  });

  it('measures how much happens in a row', () => {
    const pixels = new Uint8ClampedArray([10, 10, 10, 255, 10, 10, 10, 255, 0, 0, 0, 255, 90, 90, 90, 255]);
    expect(rowActivity(pixels, 2, 2)).toEqual([0, 270]);
  });
});
