// Every walker over a page of ten thousand layers: text, shapes, nested frames, instances and detached frames.
import { beforeAll, describe, expect, it } from 'vitest';
import { handlers } from '../handlers';
import { FakeNode, installFakeFigma, solid } from '../testing/fakeFigma';

let total = 0;
let label: FakeNode;

beforeAll(() => {
  const f = installFakeFigma();
  const hang = (parent: FakeNode, type: string, name: string): FakeNode => {
    const node = new FakeNode(type, name);
    node.parent = parent;
    (parent.children as FakeNode[]).push(node);
    return node;
  };
  const fill = (row: FakeNode, i: number) => {
    row.w = 300;
    row.h = 40;
    hang(row, 'RECTANGLE', 'Icon').fills = [solid(i % 3 ? '#4F46E5' : '#111827')];
    for (const name of ['Title', 'Note']) hang(row, 'TEXT', name).write(`${name} ${i % 40}`);
  };
  const source = hang(f.page, 'FRAME', 'Row');
  fill(source, 0);
  const main = f.component(source);
  for (let s = 0; s < 50; s++) {
    const screen = hang(f.page, 'FRAME', `Screen ${s}`);
    screen.t = [[1, 0, s * 500], [0, 1, 0]];
    for (let i = 0; i < 48; i++) {
      if (i % 12 === 0) {
        const instance = main.createInstance();
        f.page.children = (f.page.children as FakeNode[]).filter((n) => n !== instance);
        instance.parent = screen;
        (screen.children as FakeNode[]).push(instance);
        if (i % 24 === 0) instance.kids[1].write(`Changed ${s}`);
      } else fill(hang(screen, 'FRAME', i % 12 === 1 ? 'Row' : `Item ${i}`), i);
    }
  }
  total = f.page.descendants().length;
  label = f.page.kids[1].kids[2].kids[1];
});

describe('ten thousand layers', () => {
  const timed = async <T>(work: () => Promise<T>): Promise<T> => {
    const start = Date.now();
    const result = await work();
    expect(Date.now() - start).toBeLessThan(25000);
    return result;
  };

  it('has a page that large', () => expect(total).toBeGreaterThan(9600));
  it('fonts', async () => expect((await timed(() => handlers['fonts.scan']({ scope: 'page' }))).families).toHaveLength(1));
  it('colours', async () => expect((await timed(() => handlers['colors.scan']({ scope: 'page' }))).layers).toBe(total));
  it('select similar', async () => {
    const q = { refId: label.id, keys: ['type' as const, 'fontSize' as const, 'fill' as const], scope: 'page' as const, tolerance: 5, spread: 2, hidden: true };
    expect((await timed(() => handlers['similar.count'](q))).scanned).toBe(total);
  });
  it('instances', async () => expect((await timed(() => handlers['instances.scan']({ scope: 'page' }))).totals.instances).toBe(200));
  it('arrange', async () => expect((await timed(() => handlers['arrange.read']())).items).toHaveLength(51));
  it('similar frames', async () => expect((await timed(() => handlers['components.find']({ scope: 'page' }))).sets.length).toBeGreaterThan(0));
  it('component properties', async () => expect((await timed(() => handlers['components.propsScan']({ scope: 'page' }))).components[0].proposals.map((p) => p.name)).toEqual(['Title']));
  it('detached frames', async () => expect(await timed(() => handlers['components.detached']({ scope: 'page' }))).toHaveLength(200));
});
