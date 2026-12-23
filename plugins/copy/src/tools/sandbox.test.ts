// The sandbox handlers, run against a small fake Figma document (src/sandbox/fake-figma.ts).
// The fake keeps a style per character and refuses text edits until the font is loaded, so these tests show
// that edits keep styling and that fonts are loaded first. They do not replace a check in a real file.
import { beforeEach, describe, expect, it } from 'vitest';
import { handlers } from '../handlers';
import { pseudoEdits, pseudoLocalize } from '../lib/pseudo';
import { duplicateBeside } from '../sandbox/duplicate';
import { FakeParent, FakeText, installFakeFigma, type FakeFigma } from '../sandbox/fake-figma';
import { applyNodeEdits, collectText, replaceRange, setText } from '../sandbox/text';

let f: FakeFigma;
beforeEach(() => {
  f = installFakeFigma();
});

const real = (node: FakeText) => node as unknown as TextNode;
const scene = (node: unknown) => node as SceneNode;
const load = (node: FakeText) => (f.api as { loadFontAsync(font: unknown): Promise<void> }).loadFontAsync(node.fontName);
const runs = (node: FakeText) => {
  // "bold×4 regular×1" reads better in a failure than a long array.
  const out: string[] = [];
  let count = 0;
  node.styles.forEach((style, i) => {
    count++;
    if (node.styles[i + 1] !== style) {
      out.push(`${style}×${count}`);
      count = 0;
    }
  });
  return out.join(' ');
};

describe('text edits keep styling', () => {
  it('replaces a range and leaves the characters around it as they were', async () => {
    const t = f.text('Title', 'Save changes now').paint(0, 4, 'bold').paint(5, 12, 'link');
    await load(t);
    replaceRange(real(t), 5, 12, 'draft');
    expect(t.characters).toBe('Save draft now');
    expect(runs(t)).toBe('bold×4 regular×1 link×5 regular×4');
  });
  it('gives inserted text the style of the character it lands on, or of the last one at the end', async () => {
    const t = f.text('Title', 'Save now').paint(0, 4, 'bold');
    await load(t);
    replaceRange(real(t), 0, 0, '[');
    replaceRange(real(t), t.characters.length, t.characters.length, ']');
    expect(t.characters).toBe('[Save now]');
    expect(runs(t)).toBe('bold×5 regular×5');
  });
  it('deletes a range without touching the rest', async () => {
    const t = f.text('Title', 'Save all changes').paint(9, 16, 'bold');
    await load(t);
    replaceRange(real(t), 4, 8, '');
    expect(t.characters).toBe('Save changes');
    expect(runs(t)).toBe('regular×5 bold×7');
  });
  it('applies several edits written against the same text', async () => {
    const t = f.text('Label', 'Save changes').paint(0, 4, 'bold');
    await load(t);
    const options = { accents: false, expand: 30, brackets: true };
    applyNodeEdits(real(t), pseudoEdits('Save changes', options));
    expect(t.characters).toBe(pseudoLocalize('Save changes', options));
    expect(t.characters).toBe('[Saavee chaangees]');
    expect(runs(t)).toBe('bold×7 regular×11');
  });
  it('sets new text by changing only the part that differs, loading the font itself', async () => {
    const t = f.text('Button', 'Open file').paint(4, 9, 'muted');
    expect(await setText(real(t), 'Close file')).toBe('changed');
    expect(t.characters).toBe('Close file');
    expect(runs(t)).toBe('regular×5 muted×5');
    expect(await setText(real(t), 'Close file')).toBe('same');
  });
  it('leaves a layer alone when its font is missing', async () => {
    const t = f.text('Button', 'Open file');
    t.hasMissingFont = true;
    expect(await setText(real(t), 'Close file')).toBe('font');
    expect(t.characters).toBe('Open file');
  });
  it('refuses to edit before the font is loaded, which is what the helpers guard against', () => {
    const t = f.text('Title', 'Save');
    expect(() => replaceRange(real(t), 0, 4, 'Send')).toThrow('font is not loaded');
  });
});

describe('collectText', () => {
  it('walks in layer order and counts what the options leave out', async () => {
    const card = f.frame('Card');
    f.text('Title', 'Team plan', card);
    const hiddenGroup = f.frame('Tooltip', card);
    hiddenGroup.visible = false;
    f.text('Tip', 'Hidden tip', hiddenGroup);
    const icon = f.instance('Icon button', card);
    f.text('Label', 'Next', icon);
    const all = await collectText([scene(card)], { hidden: true, instances: true });
    expect(all.nodes.map((n) => n.characters)).toEqual(['Team plan', 'Hidden tip', 'Next']);
    const some = await collectText([scene(card)], { hidden: false, instances: false });
    expect(some.nodes.map((n) => n.characters)).toEqual(['Team plan']);
    expect([some.hidden, some.inInstances, some.truncated]).toEqual([1, 1, false]);
    const capped = await collectText([scene(card)], { hidden: true, instances: true, limit: 2 });
    expect(capped.nodes.length).toBe(2);
    expect(capped.truncated).toBe(true);
  });
});

describe('showing a layer', () => {
  it('scrolls to it without changing the selection, unlike focus', async () => {
    const card = f.frame('Card');
    const title = f.text('Title', 'Team plan', card);
    f.select(card);
    expect(await handlers['copy.reveal']({ ids: [title.id, '404:1'] })).toBe(1);
    expect(f.page.selection.map((n) => n.name)).toEqual(['Card']);
    expect(await handlers['copy.focus']({ ids: [title.id] })).toBe(1);
    expect(f.page.selection.map((n) => n.name)).toEqual(['Title']);
  });
});

describe('populate', () => {
  it('reports each selected layer with its visible text layers, then writes the planned text', async () => {
    const one = f.frame('Card 1', undefined, { x: 0, y: 0 });
    const name = f.text('#name', 'Name', one);
    const email = f.text('{email}', 'name@example.com', one);
    const off = f.text('#phone', '000', one);
    off.visible = false;
    const loose = f.text('Caption', 'Caption text');
    loose.x = 400;
    f.select(one, loose);

    const scan = await handlers['populate.scan']();
    expect(scan).toEqual({
      targets: [
        {
          id: one.id,
          name: 'Card 1',
          x: 0,
          y: 0,
          direct: false,
          layers: [
            { id: name.id, name: '#name', text: 'Name' },
            { id: email.id, name: '{email}', text: 'name@example.com' },
          ],
        },
        { id: loose.id, name: 'Caption', x: 400, y: 0, direct: true, layers: [{ id: loose.id, name: 'Caption', text: 'Caption text' }] },
      ],
      hidden: 1,
      truncated: false,
    });

    const broken = f.text('#role', 'Role', one);
    broken.hasMissingFont = true;
    const done = await handlers['populate.apply']({
      changes: [
        { id: name.id, text: 'Ada Radcliffe' },
        { id: email.id, text: 'name@example.com' },
        { id: broken.id, text: 'Designer' },
        { id: '999:9', text: 'Nobody' },
      ],
    });
    expect(done).toEqual({ changed: 1, unchanged: 1, missingFont: 1, gone: 1 });
    expect(name.characters).toBe('Ada Radcliffe');
    expect(broken.characters).toBe('Role');
    expect(f.undoSteps()).toBe(1);
  });
});

describe('text sheet', () => {
  const build = () => {
    const card = f.frame('Card');
    const title = f.text('Title', 'Team plan', card);
    const header = f.frame('Header', card);
    const price = f.text('Price', '$49 per month', header);
    const hidden = f.text('Note', 'Internal note', card);
    hidden.visible = false;
    const button = f.instance('Button', card);
    const label = f.text('Label', 'Start free trial', button);
    const stray = f.text('Stray', 'Loose text');
    return { card, title, price, hidden, label, stray };
  };

  it('reads every text layer on the page with id, page and path', async () => {
    const n = build();
    const read = await handlers['sheet.read']({ scope: 'page', skipHidden: true, includeInstances: true });
    expect(read.rows).toEqual([
      { id: n.title.id, page: 'Page 1', path: 'Card / Title', text: 'Team plan' },
      { id: n.price.id, page: 'Page 1', path: 'Card / Header / Price', text: '$49 per month' },
      { id: n.label.id, page: 'Page 1', path: 'Card / Button / Label', text: 'Start free trial' },
      { id: n.stray.id, page: 'Page 1', path: 'Stray', text: 'Loose text' },
    ]);
    expect([read.frames, read.pages, read.hidden, read.inInstances]).toEqual([2, 1, 1, 0]);
  });
  it('follows the options and the scope', async () => {
    const n = build();
    const all = await handlers['sheet.read']({ scope: 'page', skipHidden: false, includeInstances: false });
    expect(all.rows.map((r) => r.text)).toEqual(['Team plan', '$49 per month', 'Internal note', 'Loose text']);
    expect(all.inInstances).toBe(1);
    await expect(handlers['sheet.read']({ scope: 'selection', skipHidden: true, includeInstances: true })).rejects.toThrow('Select something first, or change the scope to the page.');
    f.select(n.stray);
    const picked = await handlers['sheet.read']({ scope: 'selection', skipHidden: true, includeInstances: true });
    expect(picked.rows.map((r) => r.text)).toEqual(['Loose text']);
    const second = f.addPage('Archive');
    f.text('Old title', 'Last year', second);
    const file = await handlers['sheet.read']({ scope: 'file', skipHidden: true, includeInstances: true });
    expect(file.rows.map((r) => [r.page, r.text])).toEqual([
      ['Page 1', 'Team plan'],
      ['Page 1', '$49 per month'],
      ['Page 1', 'Start free trial'],
      ['Page 1', 'Loose text'],
      ['Archive', 'Last year'],
    ]);
    expect(file.pages).toBe(2);
  });
  it('previews an edited sheet and then applies it by id', async () => {
    const n = build();
    n.title.paint(0, 4, 'bold');
    const rows = [
      { id: n.title.id, text: 'Team workspace' },
      { id: n.price.id, text: '$49 per month' },
      { id: n.label.id, text: 'Try it free' },
      { id: '404:1', text: 'Gone' },
      { id: 'not an id', text: 'Typed by hand' },
    ];
    const preview = await handlers['sheet.preview']({ rows });
    expect(preview).toEqual({
      changes: [
        { id: n.title.id, path: 'Card / Title', before: 'Team plan', after: 'Team workspace' },
        { id: n.label.id, path: 'Card / Button / Label', before: 'Start free trial', after: 'Try it free' },
      ],
      changeCount: 2,
      unchanged: 1,
      missing: 2,
      missingIds: ['404:1', 'not an id'],
    });
    expect(n.title.characters).toBe('Team plan');

    const applied = await handlers['sheet.apply']({ rows });
    expect(applied).toEqual({ changed: 2, unchanged: 1, missing: 2, missingFont: 0 });
    expect(n.title.characters).toBe('Team workspace');
    expect(runs(n.title)).toBe('bold×4 regular×10');
    expect(n.label.characters).toBe('Try it free');
    expect(f.undoSteps()).toBe(1);
    expect((await handlers['sheet.preview']({ rows })).changeCount).toBe(0);
  });
});

describe('find and replace', () => {
  const options = { matchCase: false, wholeWord: false, regex: false };
  const build = () => {
    const card = f.frame('Team card');
    const title = f.text('Title', 'Team plan', card);
    const hint = f.text('Invite your team', 'Invite your team', card);
    hint.autoRename = true;
    const seats = f.text('Seats', '3 seats left, 1 seat taken', card);
    return { card, title, hint, seats };
  };

  it('lists matches with context and what each would become', async () => {
    const n = build();
    const found = await handlers['find.search']({ query: 'team', options, names: false, scope: 'page', replacement: 'crew' });
    expect(found.matches).toEqual([
      { id: n.title.id, kind: 'text', path: 'Team card / Title', start: 0, end: 4, before: '', match: 'Team', after: ' plan', raw: 'Team', next: 'crew' },
      { id: n.hint.id, kind: 'text', path: 'Team card / Invite your team', start: 12, end: 16, before: 'Invite your ', match: 'team', after: '', raw: 'team', next: 'crew' },
    ]);
    expect([found.total, found.layers, found.truncated]).toEqual([2, 2, false]);
  });
  it('also searches layer names, but not names that mirror the text', async () => {
    const n = build();
    const found = await handlers['find.search']({ query: 'team', options, names: true, scope: 'page', replacement: null });
    expect(found.matches.map((m) => [m.kind, m.id, m.next])).toEqual([
      ['name', n.card.id, null],
      ['text', n.title.id, null],
      ['text', n.hint.id, null],
    ]);
  });
  it('honours match case and whole word, and reports a bad pattern as a sentence', async () => {
    build();
    const exact = await handlers['find.search']({ query: 'team', options: { ...options, matchCase: true }, names: false, scope: 'page', replacement: null });
    expect(exact.matches.map((m) => m.raw)).toEqual(['team']);
    const word = await handlers['find.search']({ query: 'seat', options: { ...options, wholeWord: true }, names: false, scope: 'page', replacement: null });
    expect(word.matches.map((m) => [m.start, m.end])).toEqual([[16, 20]]);
    await expect(handlers['find.search']({ query: '(seat', options: { ...options, regex: true }, names: false, scope: 'page', replacement: null })).rejects.toThrow('That pattern is not valid');
  });
  it('replaces every match, with capture groups, and keeps styling', async () => {
    const n = build();
    n.seats.paint(0, 1, 'bold');
    const done = await handlers['find.replaceAll']({ query: '(\\d+) seats?', options: { ...options, regex: true }, names: false, scope: 'page', replacement: '$1 people' });
    expect(done).toEqual({ replaced: 2, layers: 1, missingFont: 0, lockedNames: 0 });
    expect(n.seats.characters).toBe('3 people left, 1 people taken');
    expect(runs(n.seats)).toBe('bold×8 regular×21');
    expect(f.undoSteps()).toBe(1);
  });
  it('renames layers when names are included, and skips a layer with a missing font', async () => {
    const n = build();
    n.title.hasMissingFont = true;
    const done = await handlers['find.replaceAll']({ query: 'Team', options: { ...options, matchCase: true }, names: true, scope: 'page', replacement: 'Crew' });
    expect(done).toEqual({ replaced: 1, layers: 1, missingFont: 1, lockedNames: 0 });
    expect(n.card.name).toBe('Crew card');
    expect(n.title.characters).toBe('Team plan');
  });
  it('replaces one listed match only if the layer still reads the same there', async () => {
    const n = build();
    const found = await handlers['find.search']({ query: 'team', options, names: false, scope: 'page', replacement: 'crew' });
    const second = found.matches[1];
    const ask = { id: second.id, kind: second.kind, start: second.start, end: second.end, raw: second.raw, next: 'crew' };
    expect(await handlers['find.replaceOne'](ask)).toBe('done');
    expect(n.hint.characters).toBe('Invite your crew');
    expect(await handlers['find.replaceOne'](ask)).toBe('stale');
    expect(await handlers['find.replaceOne']({ ...ask, id: '404:1' })).toBe('gone');
    expect(await handlers['find.replaceOne']({ id: n.card.id, kind: 'name', start: 0, end: 4, raw: 'Team', next: 'Crew' })).toBe('done');
    expect(n.card.name).toBe('Crew card');
  });
});

describe('tables', () => {
  const rows = [
    ['Plan', 'Seats'],
    ['Starter', '3'],
    ['Team', '10'],
  ];
  const create = (maxWidth = 280) => handlers['tables.create']({ rows, header: true, zebra: true, padding: 12, fontSize: 13, maxWidth });

  it('builds rows of fixed-width cells with rules between them', async () => {
    const made = await create();
    expect(made.rows).toBe(3);
    expect(made.columns).toBe(2);
    expect(made.capped).toBe(0);
    const table = f.page.children[0] as FakeParent;
    expect(table.id).toBe(made.id);
    expect(table.layoutMode).toBe('VERTICAL');
    expect(table.children.map((c) => c.name)).toEqual(['Header', 'Rule', 'Row 1', 'Rule', 'Row 2']);
    const body = table.children[2] as FakeParent;
    expect(body.children.map((c) => c.name)).toEqual(['Cell 1', 'Rule', 'Cell 2']);
    // 7 px a character in the fake: "Starter" is 49 wide and "Seats" 35, plus 12 of padding on each side.
    expect(body.children.filter((c) => c.name !== 'Rule').map((c) => c.width)).toEqual([73, 59]);
    const cells = body.children.filter((c) => c.name !== 'Rule') as unknown as Array<{ primaryAxisAlignItems: string; children: Array<{ characters: string; textAlignHorizontal: string }> }>;
    expect(cells.map((c) => [c.children[0].characters, c.primaryAxisAlignItems, c.children[0].textAlignHorizontal])).toEqual([
      ['Starter', 'MIN', 'LEFT'],
      ['3', 'MAX', 'RIGHT'],
    ]);
    const fills = table.children.filter((c) => c.name !== 'Rule').map((c) => (c as unknown as { fills: unknown[] }).fills.length);
    expect(fills).toEqual([1, 0, 1]);
    expect(f.page.selection).toEqual([table]);
    expect(f.undoSteps()).toBe(1);
  });
  it('counts columns that hit the width limit', async () => {
    const made = await create(60);
    expect(made.capped).toBe(1);
    const body = (f.page.children[0] as FakeParent).children[2] as FakeParent;
    expect(body.children.filter((c) => c.name !== 'Rule').map((c) => c.width)).toEqual([60, 59]);
  });
  it('reads a table it made back into rows, from the table or anything inside it', async () => {
    await create();
    const table = f.page.children[0] as FakeParent;
    expect(await handlers['tables.read']()).toEqual({ name: 'Table', header: true, rows });
    const cellText = (((table.children[4] as FakeParent).children[0] as FakeParent).children[0]) as FakeText;
    await setText(real(cellText), 'Business');
    f.select(cellText);
    expect(await handlers['tables.read']()).toEqual({
      name: 'Table',
      header: true,
      rows: [
        ['Plan', 'Seats'],
        ['Starter', '3'],
        ['Business', '10'],
      ],
    });
  });
  it('does not mistake other layers for a table, and refuses an empty one', async () => {
    const frame = f.frame('Hand-made table');
    f.text('Cell', 'Plan', frame);
    f.select(frame);
    expect(await handlers['tables.read']()).toBeNull();
    f.select();
    expect(await handlers['tables.read']()).toBeNull();
    await expect(handlers['tables.create']({ rows: [], header: true, zebra: false, padding: 12, fontSize: 13, maxWidth: 280 })).rejects.toThrow('Paste some rows, or set rows and columns for an empty table.');
  });
});

describe('translate', () => {
  const build = () => {
    const card = f.frame('Card', undefined, { x: 0, y: 0, width: 320, height: 200 });
    const title = f.text('Title', 'Team plan', card).paint(0, 4, 'bold');
    const price = f.text('Price', '$49', card);
    f.text('Spacer', '   ', card);
    const off = f.text('Note', 'Internal', card);
    off.visible = false;
    return { card, title, price, off };
  };

  it('gathers the text of each selected layer, leaving out empty and hidden text', async () => {
    const n = build();
    f.select(n.card);
    expect(await handlers['translate.gather']({ hidden: false })).toEqual({
      frames: [
        {
          id: n.card.id,
          name: 'Card',
          strings: [
            { id: n.title.id, text: 'Team plan' },
            { id: n.price.id, text: '$49' },
          ],
        },
      ],
      hidden: 1,
      truncated: false,
    });
    const withHidden = await handlers['translate.gather']({ hidden: true });
    expect(withHidden.frames[0].strings.map((s) => s.text)).toEqual(['Team plan', '$49', 'Internal']);
  });
  it('writes into a duplicate to the right and leaves the original alone', async () => {
    const n = build();
    const french = await handlers['translate.apply']({ frameId: n.card.id, language: 'French', inPlace: false, items: [{ id: n.title.id, text: 'Forfait Équipe' }] });
    expect(french).toEqual({ id: french.id, name: 'Card · French', changed: 1, unchanged: 0, missingFont: 0, unmatched: 0 });
    const copy = f.page.children[1] as FakeParent;
    expect(copy.id).toBe(french.id);
    expect([copy.x, copy.y]).toEqual([400, 0]);
    expect((copy.children[0] as FakeText).characters).toBe('Forfait Équipe');
    // Nothing of the source survives a full translation, so the whole layer takes the style of its first character.
    expect(runs(copy.children[0] as FakeText)).toBe('bold×14');
    expect(n.title.characters).toBe('Team plan');

    const german = await handlers['translate.apply']({ frameId: n.card.id, language: 'German', inPlace: false, items: [{ id: n.title.id, text: 'Teamtarif' }] });
    const second = f.page.children.filter((c) => c.id === german.id)[0];
    expect(second.name).toBe('Card · German');
    expect(second.x).toBe(800);
    // The panel closes the undo step once, after the whole run.
    expect(f.undoSteps()).toBe(0);
  });
  it('translates in place when asked, and says when a layer has gone', async () => {
    const n = build();
    const done = await handlers['translate.apply']({
      frameId: n.card.id,
      language: 'French',
      inPlace: true,
      items: [
        { id: n.title.id, text: 'Forfait Équipe' },
        { id: '404:1', text: 'Perdu' },
      ],
    });
    expect(done).toEqual({ id: n.card.id, name: 'Card', changed: 1, unchanged: 0, missingFont: 0, unmatched: 1 });
    expect(n.title.characters).toBe('Forfait Équipe');
    expect(f.page.children.length).toBe(1);
    n.card.remove();
    await expect(handlers['translate.apply']({ frameId: n.card.id, language: 'French', inPlace: true, items: [] })).rejects.toThrow('This layer was deleted after its text was read.');
  });
  it('puts a copy right after the original inside an auto-layout parent', () => {
    const list = f.frame('List');
    list.layoutMode = 'VERTICAL';
    const first = f.frame('Row', list);
    f.frame('Footer', list);
    const fr = duplicateBeside(scene(first), 'French');
    const de = duplicateBeside(scene(first), 'German');
    expect(list.children.map((c) => c.name)).toEqual(['Row', 'Row · French', 'Row · German', 'Footer']);
    expect([fr.name, de.name]).toEqual(['Row · French', 'Row · German']);
  });
});

describe('proofread', () => {
  it('gathers the selection, or the page when nothing is selected', async () => {
    const card = f.frame('Card');
    const title = f.text('Title', 'We recieve orders', card);
    const other = f.text('Other', 'Their is no fee');
    const page = await handlers['proofread.gather']();
    expect(page).toEqual({
      layers: [
        { id: title.id, path: 'Card / Title', text: 'We recieve orders' },
        { id: other.id, path: 'Other', text: 'Their is no fee' },
      ],
      scope: 'page',
      hidden: 0,
      truncated: false,
    });
    f.select(card);
    const picked = await handlers['proofread.gather']();
    expect([picked.scope, picked.layers.length]).toEqual(['selection', 1]);
  });
  it('replaces exactly the named span, and reports what could not be applied', async () => {
    const note = f.text('Note', 'Their is no fee , ever.').paint(0, 5, 'bold');
    const broken = f.text('Broken', 'Teh end');
    broken.hasMissingFont = true;
    const report = await handlers['proofread.apply']({
      fixes: [
        { key: 'i2', id: note.id, original: 'fee ,', suggestion: 'fee,' },
        { key: 'i1', id: note.id, original: 'Their is', suggestion: 'There is' },
        { key: 'i3', id: note.id, original: 'recieve', suggestion: 'receive' },
        { key: 'i4', id: broken.id, original: 'Teh', suggestion: 'The' },
        { key: 'i5', id: '404:1', original: 'x', suggestion: 'y' },
      ],
    });
    expect(report).toEqual({ applied: ['i2', 'i1'], stale: ['i3'], missingFont: ['i4'], gone: ['i5'] });
    expect(note.characters).toBe('There is no fee, ever.');
    expect(runs(note)).toBe('bold×8 regular×14');
    expect(broken.characters).toBe('Teh end');
    expect(f.undoSteps()).toBe(1);
  });
});

describe('pseudo-localize', () => {
  const options = { accents: false, expand: 30, brackets: true };

  it('changes duplicates placed beside the originals and lists what now overflows', async () => {
    const button = f.frame('Button', undefined, { x: 0, y: 0, width: 100, height: 40 });
    const label = f.text('Label', 'Save changes', button);
    label.x = 8;
    const boxed = f.frame('Banner', undefined, { x: 0, y: 200, width: 400, height: 60 });
    f.text('Fixed', 'Save changes', boxed).fix(100, 20);
    f.text('Count', '42%', boxed);
    f.select(button, boxed);

    const result = await handlers['pseudo.apply']({ options, inPlace: false });
    expect([result.frames, result.changed, result.unchanged, result.missingFont, result.unmeasured, result.truncated]).toEqual([2, 2, 1, 0, 0, false]);
    // Originals are untouched.
    expect(label.characters).toBe('Save changes');
    const copies = f.page.children.filter((c) => c.name.indexOf(' · pseudo') !== -1) as FakeParent[];
    expect(copies.map((c) => [c.name, c.x, c.y])).toEqual([
      ['Button · pseudo', 180, 0],
      ['Banner · pseudo', 480, 200],
    ]);
    const newLabel = copies[0].children[0] as FakeText;
    const newFixed = copies[1].children[0] as FakeText;
    expect(newLabel.characters).toBe('[Saavee chaangees]');
    // 18 characters at 7 px is 126: the label starts 8 px in, so it ends 34 px past its 100 px frame.
    // The fixed box is 100 wide and one line tall, and the text now needs two lines of 20 px.
    expect(result.overflow).toEqual([
      { id: newLabel.id, path: 'Button · pseudo / Label', reason: 'parent', by: 34 },
      { id: newFixed.id, path: 'Banner · pseudo / Fixed', reason: 'box', by: 20 },
    ]);
    // The measuring copies are gone again.
    expect(f.page.children.map((c) => c.name)).toEqual(['Button', 'Button · pseudo', 'Banner', 'Banner · pseudo']);
    expect(f.page.selection.map((c) => c.name)).toEqual(['Button · pseudo', 'Banner · pseudo']);
    expect(f.undoSteps()).toBe(1);
  });
  it('changes the selection itself when asked, keeping styling word by word', async () => {
    const title = f.text('Title', 'Save changes').paint(0, 4, 'bold');
    f.select(title);
    const result = await handlers['pseudo.apply']({ options: { accents: false, expand: 30, brackets: false }, inPlace: true });
    expect(result.changed).toBe(1);
    expect(result.overflow).toEqual([]);
    expect(title.characters).toBe('Saavee chaangees');
    expect(runs(title)).toBe('bold×6 regular×10');
    expect(f.page.children.length).toBe(1);
  });
  it('asks for a selection', async () => {
    await expect(handlers['pseudo.apply']({ options, inPlace: true })).rejects.toThrow('Select the frames to pseudo-localize first.');
  });
});
