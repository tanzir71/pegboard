// Rewrite, against the fake document in src/sandbox/fake-figma.ts: characters are 7 px wide and lines 20 px high there.
import { beforeEach, describe, expect, it } from 'vitest';
import { handlers } from '../handlers';
import { installFakeFigma, type FakeFigma, type FakeText } from '../sandbox/fake-figma';

let f: FakeFigma;
beforeEach(() => {
  f = installFakeFigma();
});

/** A text box that keeps its width and grows in height. */
async function growing(name: string, text: string, width: number): Promise<FakeText> {
  const node = f.text(name, text);
  await (globalThis as unknown as { figma: PluginAPI }).figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
  node.resize(width, node.height);
  node.textAutoResize = 'HEIGHT';
  return node;
}

describe('rewrite', () => {
  it('reads the selected texts with the room they have', async () => {
    const frame = f.frame('Cart');
    const button = f.text('Label', 'Continue', frame).fix(105, 20);
    const box = f.text('Body', 'Short', frame).fix(140, 60);
    const label = f.text('Tag', 'New', frame);
    const hidden = f.text('Hidden', 'No', frame);
    hidden.visible = false;
    label.paint(0, 1, 'bold');
    f.select(frame);
    const read = await handlers['rewrite.gather']();
    expect(read.hidden).toBe(1);
    expect(read.layers.map((l) => [l.text, l.room])).toEqual([
      ['Continue', { lines: 1, characters: 15, fixed: true }],
      // 20 characters on each of 3 lines, less a little for wrapping.
      ['Short', { lines: 3, characters: 55, fixed: true }],
      ['New', { lines: 1, characters: 3, fixed: false }],
    ]);
    expect(read.layers[2].marked).toBe('<x1>N</x1>ew');
    // Measuring leaves nothing behind and changes nothing.
    expect(frame.children).toHaveLength(4);
    expect(f.page.children).toEqual([frame]);
    expect([button.characters, box.height, f.undoSteps()]).toEqual(['Continue', 60, 0]);
  });

  it('leaves out text that shows a variable, unless the layer itself is picked', async () => {
    const frame = f.frame('Cart');
    const title = f.text('Title', 'Your cart', frame).bind();
    f.text('Body', 'Nothing here yet', frame);
    f.select(frame);
    const inside = await handlers['rewrite.gather']();
    expect([inside.layers.map((l) => l.text), inside.bound]).toEqual([['Nothing here yet'], 1]);
    f.select(title);
    const picked = await handlers['rewrite.gather']();
    expect([picked.layers.map((l) => [l.text, l.bound]), picked.bound]).toEqual([[['Your cart', true]], 0]);
    // Reading measures on a copy, so the layer still follows its variable. Applying a version ends that.
    expect(Object.keys(title.boundVariables)).toEqual(['characters']);
    expect((await handlers['rewrite.apply']({ changes: [{ id: title.id, was: 'Your cart', marked: 'Your basket' }] })).applied).toEqual([title.id]);
    expect([title.characters, Object.keys(title.boundVariables)]).toEqual(['Your basket', []]);
  });

  it('knows a text property that a variable fills, on the instance and in the component', async () => {
    const alias = { type: 'VARIABLE_ALIAS', id: 'V:1' };
    const build = (parent: ReturnType<typeof f.frame>, key: string) => {
      const label = f.text('Label', 'New', parent);
      label.componentPropertyReferences = { characters: key };
    };
    const badge = f.instance('Badge');
    badge.componentProperties = { 'Label#1:0': { type: 'TEXT', value: 'New', boundVariables: { value: alias } }, 'Hint#1:1': { type: 'TEXT', value: 'New' } };
    build(badge, 'Label#1:0');
    build(badge, 'Hint#1:1');
    const set = Object.assign(f.frame('Button'), { type: 'COMPONENT_SET', componentPropertyDefinitions: { 'Label#2:0': { type: 'TEXT', defaultValue: 'New', boundVariables: { defaultValue: alias } }, 'Hint#2:1': { type: 'TEXT', defaultValue: 'New' } } });
    const variant = Object.assign(f.frame('State=Default', set), { type: 'COMPONENT' });
    build(variant, 'Label#2:0');
    build(variant, 'Hint#2:1');
    f.select(badge, set);
    const read = await handlers['rewrite.gather']();
    expect([read.layers.length, read.bound]).toEqual([2, 2]);
  });

  it('measures versions: lines, and what a set box would cut off', async () => {
    const button = f.text('Label', 'Go').fix(105, 20);
    const body = await growing('Body', 'Short', 70);
    const sizes = await handlers['rewrite.measure']({
      items: [
        { id: button.id, texts: ['Keep browsing', 'Browse all of our products'] },
        { id: body.id, texts: ['Twenty characters ok'] },
        { id: '404:1', texts: ['Gone'] },
      ],
    });
    expect(sizes.map((s) => s.texts)).toEqual([
      [
        { lines: 1, cut: false },
        { lines: 2, cut: true },
      ],
      [{ lines: 2, cut: false }],
      [null],
    ]);
  });

  it('writes the chosen versions in one step, and leaves what changed since alone', async () => {
    const title = f.text('Title', 'Your cart is empty').paint(5, 9, 'bold');
    const stale = f.text('Body', 'Edited by someone');
    const broken = f.text('Note', 'No font');
    broken.hasMissingFont = true;
    const done = await handlers['rewrite.apply']({
      changes: [
        { id: title.id, was: 'Your cart is empty', marked: 'Nothing in your <x1>basket</x1>' },
        { id: stale.id, was: 'As it was read', marked: 'New' },
        { id: broken.id, was: 'No font', marked: 'New' },
        { id: '404:1', was: '', marked: 'New' },
      ],
    });
    expect(done).toEqual({ applied: [title.id], stale: [stale.id], missingFont: [broken.id], gone: ['404:1'], oneStyle: 0 });
    expect(title.characters).toBe('Nothing in your basket');
    expect(title.styles.slice(15, 17)).toEqual(['regular', 'bold']);
    expect([stale.characters, f.undoSteps()]).toEqual(['Edited by someone', 1]);
    await handlers['rewrite.apply']({ changes: [{ id: stale.id, was: 'x', marked: 'y' }] });
    expect(f.undoSteps()).toBe(1);
  });
});
