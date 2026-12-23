// The parts that change a document, run against a stand-in for Figma: what is changed, what is left alone, and undo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDoc, link, mixed, solid, type FakeNode } from '../sandbox/fake-figma';
import { annotateHandlers as notes } from './annotate.main';
import { contrastHandlers as contrast } from './contrast.main';
import { lintHandlers as lint } from './lint.main';
import { paletteHandlers as palette } from './palette.main';
import { reportHandlers as report } from './report.main';
import { shapeHandlers as shapes } from './shapes.main';

let doc: FakeDoc;
beforeEach(() => {
  doc = new FakeDoc();
  vi.stubGlobal('figma', doc.api());
});
afterEach(() => vi.unstubAllGlobals());

const colour = (hex: string) => (solid(hex) as { color: unknown }).color;
const hexOf = (paint: unknown) => {
  const c = (paint as { color: { r: number; g: number; b: number } }).color;
  return `#${[c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};
const drawings = () => (doc.page.children as FakeNode[]).filter((n) => n.getPluginData('pegboard.generated') !== '');

describe('lint', () => {
  const setUp = () => {
    const c = doc.collection('Theme');
    doc.variable(c, 'space/4', [16], { scopes: ['GAP'] });
    doc.variable(c, 'bg/card', [{ ...(colour('#F5F5F5') as object), a: 1 }]);
    const inner = doc.frame('Card', { layoutMode: 'VERTICAL', paddingLeft: 16, paddingRight: 16, paddingTop: 15, paddingBottom: 15, fills: [solid('#F5F5F5')] });
    const inside = doc.frame('Inside', { fills: [solid('#F5F5F5')] });
    const instance = doc.frame('Button', { fills: [] }, [inside], 'INSTANCE');
    const page = doc.frame('Screen', { fills: [] }, [inner, instance]);
    doc.add(page);
    return { inner, inside, page };
  };

  it('finds what a variable covers and offers it, exact or nearest', async () => {
    const { inner } = setUp();
    const res = await lint['lint.scan']({ scope: 'page' });
    const of = (rule: string) => res.findings.filter((f) => f.rule === rule && f.id === inner.id);
    expect(of('unboundPaint')[0].fix).toMatchObject({ kind: 'variable', to: 'bg/card', exact: true });
    expect(of('padding').map((f) => [f.detail, f.fix?.exact])).toEqual(expect.arrayContaining([[expect.stringContaining('16'), true], [expect.stringContaining('15'), false]]));
    expect(res.skipped).toEqual({ instances: 1, layers: 1 });
    expect(doc.undos).toBe(0);
  });

  it('fixes by rule only where nothing visible changes, in one undo step, and not inside instances', async () => {
    const { inner, inside } = setUp();
    const res = await lint['lint.fix']({ scope: 'page', rules: ['padding', 'unboundPaint'] });
    expect(res).toEqual({ fixed: 2, layers: 1, skipped: 0 });
    expect(Object.keys(inner.boundVariables as object).sort()).toEqual(['paddingLeft', 'paddingRight']);
    expect(inner.paddingTop).toBe(15);
    expect((inside.fills as Array<{ boundVariables?: unknown }>)[0].boundVariables).toBeUndefined();
    expect(doc.undos).toBe(1);
  });

  it('ignores a rule on a layer, says so, and takes it back', async () => {
    const { inner } = setUp();
    expect(await lint['lint.ignore']({ ids: [inner.id], rule: 'padding', on: true })).toBe(1);
    const quiet = await lint['lint.scan']({ scope: 'page' });
    expect(quiet.counts.padding).toBe(0);
    expect(quiet.ignoredCount).toBe(2);
    expect((await lint['lint.fix']({ scope: 'page', rules: ['padding'] })).fixed).toBe(0);
    await lint['lint.ignore']({ ids: [inner.id], rule: 'padding', on: false });
    expect((await lint['lint.scan']({ scope: 'page' })).counts.padding).toBe(2);
  });

  it('compares a layer with the mode set around it, before anything there uses a variable', async () => {
    const c = doc.collection('Theme', ['Light', 'Dark']);
    doc.variable(c, 'bg/card', [{ ...(colour('#F5F5F5') as object), a: 1 }, { ...(colour('#222222') as object), a: 1 }]);
    const night = doc.frame('Night card', { fills: [solid('#222222')], resolvedVariableModes: {} });
    // In the light mode this would be the same colour. Bound here it would turn dark.
    const pale = doc.frame('Pale card', { fills: [solid('#F5F5F5')], resolvedVariableModes: {} });
    doc.add(doc.frame('Screen', { explicitVariableModes: { [c]: `${c}/Dark` } }, [night, pale]));
    const res = await lint['lint.scan']({ scope: 'page' });
    expect(res.findings.map((f) => [f.name, f.fix ? f.fix.exact : null])).toEqual([['Night card', true], ['Pale card', null]]);
  });

  it('leaves colours an instance takes from its component to the component', async () => {
    const c = doc.collection('Theme');
    doc.variable(c, 'bg/card', [{ ...(colour('#F5F5F5') as object), a: 1 }]);
    const plain = doc.frame('Plain', { fills: [solid('#F5F5F5')], strokes: [solid('#F5F5F5')], overrides: [{ id: 'other', overriddenFields: ['fills'] }] }, [], 'INSTANCE');
    const own = doc.frame('Recoloured', { fills: [solid('#F5F5F5')], strokes: [solid('#F5F5F5')] }, [], 'INSTANCE');
    own.overrides = [{ id: own.id, overriddenFields: ['name', 'fills'] }];
    doc.add(doc.frame('Screen', {}, [plain, own]));
    const res = await lint['lint.scan']({ scope: 'page' });
    expect(res.findings.map((f) => [f.id, f.detail])).toEqual([[own.id, 'Fill #F5F5F5']]);
    expect((await lint['lint.fix']({ scope: 'page', rules: ['unboundPaint'] })).fixed).toBe(1);
    expect((plain.fills as Array<{ boundVariables?: unknown }>)[0].boundVariables).toBeUndefined();
  });

  it('reads each run of text with several colours, and counts a missing font as skipped', async () => {
    const c = doc.collection('Type');
    doc.variable(c, 'text/ink', [{ ...(colour('#111111') as object), a: 1 }]);
    doc.textStyles.push({ id: 'S1', name: 'Body', fontName: { family: 'Inter', style: 'Regular' }, fontSize: 16, lineHeight: { unit: 'AUTO' }, letterSpacing: { unit: 'PERCENT', value: 0 } });
    const two = doc.text('Hello you', { fills: mixed, fillStyleId: mixed, textStyleId: 'S1', runs: [{ characters: 'Hello ', fills: [solid('#111111')] }, { characters: 'you', fills: [{ ...solid('#111111'), boundVariables: { color: link(doc.variables[0]) } }] }] });
    const lost = doc.text('Old', { hasMissingFont: true, fills: [] });
    doc.add(doc.frame('Screen', {}, [two, lost]));
    const res = await lint['lint.scan']({ scope: 'page' });
    expect(res.findings.filter((f) => f.id === two.id).map((f) => f.detail)).toEqual(['Part of the text #111111']);
    expect(res.findings.filter((f) => f.id === lost.id).map((f) => f.rule)).toEqual(['missingFont', 'noTextStyle']);
  });
});

describe('annotations', () => {
  const screen = () => {
    const title = doc.text('Plan your visit', { fontSize: 32, name: 'Title' });
    const body = doc.text('Open every day from nine to five.', { name: 'Copy' });
    const header = doc.frame('Header', { width: 800, height: 80 }, [title]);
    const page = doc.frame('Tour', { width: 800, height: 600 }, [header, body]);
    doc.add(page);
    doc.select(page);
    return { page, header, title };
  };

  it('guesses, keeps what is confirmed and does not bring back what was turned down', async () => {
    const { page, header, title } = screen();
    const first = (await notes['annotate.read']({ scope: 'auto' })).notes;
    expect(first.landmarks.find((l) => l.id === header.id)).toMatchObject({ role: 'banner', guess: true, path: 'Tour / Header' });
    expect(first.headings.find((h) => h.id === title.id)).toMatchObject({ level: 1, guess: true, path: 'Tour / Header / Title' });
    await notes['annotate.save']({ changes: [{ id: header.id, kind: 'landmark', note: null }, { id: title.id, kind: 'heading', note: { level: 2 } }] });
    const next = (await notes['annotate.read']({ scope: [page.id] })).notes;
    expect(next.landmarks.some((l) => l.id === header.id)).toBe(false);
    expect(next.headings.find((h) => h.id === title.id)).toMatchObject({ level: 2, guess: false });
    expect(doc.undos).toBe(1);
  });

  it('draws confirmed notes once and updates the same drawing', async () => {
    const { page, header, title } = screen();
    await expect(notes['annotate.place']({ frame: page.id, mode: 'over' })).rejects.toThrow('No confirmed notes');
    await notes['annotate.save']({ changes: [{ id: header.id, kind: 'landmark', note: { role: 'banner', label: '' } }] });
    expect(await notes['annotate.place']({ frame: page.id, mode: 'over' })).toEqual({ count: 1, skipped: 0 });
    const [sheet] = drawings();
    expect(sheet.locked).toBe(true);
    expect(sheet.children).toHaveLength(2);
    await notes['annotate.save']({ changes: [{ id: title.id, kind: 'heading', note: { level: 1 } }] });
    await notes['annotate.place']({ frame: page.id, mode: 'over' });
    expect(drawings()).toEqual([sheet]);
    expect(sheet.children).toHaveLength(4);
    expect(await notes['annotate.remove']({ frame: page.id })).toEqual({ removed: 1 });
    expect(drawings()).toEqual([]);
    expect((await notes['annotate.read']({ scope: [page.id] })).notes.landmarks[0].guess).toBe(false);
  });

  it('writes Figma annotations beside the ones people made', async () => {
    const { page, header } = screen();
    header.annotations = [{ label: 'Sticky on scroll', labelMarkdown: 'Sticky on scroll' }];
    await notes['annotate.save']({ changes: [{ id: header.id, kind: 'landmark', note: { role: 'banner', label: '' } }] });
    await notes['annotate.place']({ frame: page.id, mode: 'figma' });
    await notes['annotate.place']({ frame: page.id, mode: 'figma' });
    const list = header.annotations as Array<{ labelMarkdown: string }>;
    expect(list).toHaveLength(2);
    expect(list[0].labelMarkdown).toBe('Sticky on scroll');
    await notes['annotate.remove']({ frame: page.id });
    expect(header.annotations).toEqual([{ labelMarkdown: 'Sticky on scroll' }]);
  });

  it('remembers notes on the page for layers that refuse plugin data', async () => {
    const { page, title } = screen();
    title.sealed = true;
    await notes['annotate.save']({ changes: [{ id: title.id, kind: 'heading', note: { level: 3 } }] });
    expect(title.data).toEqual({});
    expect((await notes['annotate.read']({ scope: [page.id] })).notes.headings[0]).toMatchObject({ level: 3, guess: false });
  });
});

describe('palette', () => {
  it('follows links into the mode of the same name and writes where the colour lives', async () => {
    const raw = doc.collection('Palette', ['Light', 'Dark']);
    const theme = doc.collection('Theme', ['Light', 'Dark']);
    const grey = doc.variable(raw, 'grey/500', [{ ...(colour('#949494') as object), a: 1 }, { ...(colour('#6B6B6B') as object), a: 0.5 }]);
    doc.variable(theme, 'text/muted', [link(grey), link(grey)]);
    const light = await palette['palette.read']({ source: 'variables' });
    expect(light.collection).toBe(theme);
    expect(light.colours[0]).toMatchObject({ name: 'text/muted', hex: '#949494', target: { name: 'grey/500', shared: 0 } });
    const dark = await palette['palette.read']({ source: 'variables', collection: theme, mode: `${theme}/Dark` });
    expect(dark.colours[0]).toMatchObject({ hex: '#6B6B6B', alpha: 0.5 });
    await palette['palette.apply']({ target: dark.colours[0].target!, hex: '#FF0000' });
    expect(grey.valuesByMode[`${raw}/Dark`]).toEqual({ r: 1, g: 0, b: 0, a: 0.5 });
    expect(hexOf({ color: grey.valuesByMode[`${raw}/Light`] })).toBe('#949494');
    expect(doc.undos).toBe(1);
  });

  it('does not offer to change a library colour', async () => {
    const lib = doc.collection('Library');
    const own = doc.collection('Theme');
    const far = doc.variable(lib, 'brand', [{ ...(colour('#0055FF') as object), a: 1 }], { remote: true });
    doc.variable(own, 'text/link', [link(far)]);
    const res = await palette['palette.read']({ source: 'variables', collection: own });
    expect(res.colours[0].target).toBe(null);
    await expect(palette['palette.apply']({ target: { kind: 'variable', id: far.id, mode: `${lib}/Default`, name: 'brand', shared: 0 }, hex: '#000000' })).rejects.toThrow('library');
  });

  it('says which colours on the layers already follow a variable or a style', async () => {
    const ink = doc.variable(doc.collection('Theme'), 'text/ink', [{ ...(colour('#111111') as object), a: 1 }]);
    const bound = { ...(solid('#111111') as object), boundVariables: { color: link(ink) } };
    const kids = [
      doc.frame('Bound', { fills: [bound] }),
      doc.frame('Styled', { fills: [solid('#0055FF')], fillStyleId: 'P1' }),
      doc.frame('Bound here', { fills: [{ ...bound, color: colour('#EEEEEE') }] }),
      doc.frame('Loose there', { fills: [solid('#EEEEEE')] }),
    ];
    const frame = doc.frame('Card', { fills: [] }, kids);
    doc.add(frame);
    doc.page.selection = [frame];
    const { colours } = await palette['palette.read']({ source: 'selection' });
    const says = (hex: string) => colours.find((c) => c.hex === hex)!.locked;
    expect(says('#111111')).toContain('Follows a variable or a style');
    expect(says('#0055FF')).toContain('Follows a variable or a style');
    expect(says('#EEEEEE')).toContain('Lint can bind them');
  });

  it('writes a style and keeps its opacity', async () => {
    doc.paintStyles.push({ id: 'P1', name: 'Text/Muted', paints: [solid('#949494', 0.8)] });
    const res = await palette['palette.read']({ source: 'styles' });
    await palette['palette.apply']({ target: res.colours[0].target!, hex: '#737373' });
    const [paint] = doc.paintStyles[0].paints as Array<{ opacity: number }>;
    expect([hexOf(paint), paint.opacity]).toEqual(['#737373', 0.8]);
  });

  it('draws one table and updates it', async () => {
    const c = { id: 'a', name: 'ink', hex: '#111111', alpha: 1 };
    const b = { id: 'b', name: 'page', hex: '#FFFFFF', alpha: 1 };
    const job = { key: 'styles', title: 'Palette contrast', sub: '', method: 'wcag' as const, texts: [c], backs: [b], cells: [[{ score: '18.8', level: 'best' as const, fg: '#111111', bg: '#FFFFFF', same: false }]], note: '' };
    expect(await palette['palette.place'](job)).toEqual({ pairs: 1, updated: false });
    expect(await palette['palette.place'](job)).toEqual({ pairs: 1, updated: true });
    expect(drawings()).toHaveLength(1);
  });
});

describe('icons and borders', () => {
  const setUp = () => {
    const input = doc.frame('Input / Email', { width: 300, height: 40, strokes: [solid('#D1D5DB')] });
    const off = doc.frame('Input / Code', { width: 300, height: 40, strokes: [solid('#D1D5DB')], componentProperties: { State: { type: 'VARIANT', value: 'Disabled' } } }, [], 'INSTANCE');
    const pieces = [doc.box('Path', { width: 10, height: 10, fills: [solid('#C0C0C0')] }, 'VECTOR'), doc.box('Path', { width: 6, height: 6, fills: [solid('#C0C0C0')] }, 'VECTOR')];
    const icon = doc.frame('icon/info', { width: 16, height: 16 }, pieces);
    const art = doc.frame('Drawing', { width: 400, height: 400 }, Array.from({ length: 9 }, () => doc.box('Shape', { width: 30, height: 30, fills: [solid('#EEEEEE')] }, 'VECTOR')));
    doc.add(doc.frame('Screen', { width: 800, height: 800, fills: [solid('#FFFFFF')] }, [input, off, icon, art]));
    return { input, icon, pieces };
  };

  it('finds control borders and icons, and leaves disabled controls and drawings out', async () => {
    const { input, icon } = setUp();
    const res = await shapes['contrast.shapes']({ scope: 'page' });
    expect(res.rows.map((r) => [r.id, r.kind, r.ok])).toEqual([[input.id, 'edge', false], [icon.id, 'icon', false]]);
    expect(res.disabled).toBe(1);
    expect(res.rows[0].ratio).toBeCloseTo(1.47, 1);
  });

  it('recolours them to 3 to 1 in one undo step', async () => {
    const { input, icon, pieces } = setUp();
    expect(await shapes['contrast.fixShapes']({ ids: [input.id, icon.id, '99:9'] })).toEqual({ applied: 2, skipped: 1, reason: 'The layer is gone.' });
    expect(hexOf((pieces[0].fills as unknown[])[0])).toBe(hexOf((pieces[1].fills as unknown[])[0]));
    expect((await shapes['contrast.shapes']({ scope: 'page' })).rows.every((r) => r.ok)).toBe(true);
    expect(doc.undos).toBe(1);
  });

  it('gives a control with only a pale fill a border', async () => {
    const field = doc.frame('Search field', { width: 300, height: 40, fills: [solid('#F3F4F6')], strokeWeight: 0, strokesIncludedInLayout: true });
    doc.add(field);
    const [row] = (await shapes['contrast.shapes']({ scope: 'page' })).rows;
    expect(row.fix?.adds).toBe(true);
    await shapes['contrast.fixShapes']({ ids: [field.id] });
    expect(field.strokeWeight).toBe(1);
    // Counted in the layout it would push the content and make the field larger.
    expect(field.strokesIncludedInLayout).toBe(false);
    expect(hexOf((field.fills as unknown[])[0])).toBe('#F3F4F6');
  });

  it('knows a renamed control by its component', async () => {
    const variant = doc.frame('State=Default', {}, [], 'COMPONENT');
    doc.frame('Input', {}, [variant], 'COMPONENT_SET');
    const make = (name: string, main: FakeNode | null) => doc.frame(name, { width: 300, height: 40, strokes: [solid('#D1D5DB')], main }, [], 'INSTANCE');
    const email = make('Email', variant);
    doc.add(email, make('Banner', doc.frame('Banner', {}, [], 'COMPONENT')), make('Lost', null));
    expect((await shapes['contrast.shapes']({ scope: 'page' })).rows.map((r) => r.id)).toEqual([email.id]);
  });

  it('hands text over a picture on for measuring, unless something of ours lies over it', async () => {
    const text = doc.text('Summer', { fontSize: 40, width: 200, height: 50, fills: [solid('#FFFFFF')] });
    const hero = doc.frame('Hero', { width: 800, height: 400, fills: [{ type: 'IMAGE', visible: true, opacity: 1 }] }, [text]);
    doc.add(hero);
    const res = await contrast['contrast.scan']({ scope: 'page' });
    expect(res.unmeasured[0]).toMatchObject({ id: text.id, reason: 'Image behind the text', fontSize: 40, fontWeight: 400 });
    const [one] = await shapes['contrast.sample']({ ids: [text.id] });
    expect(one.alone && one.seen).toBeTruthy();
    expect(one.place).toEqual({ cuts: [], fade: 1 });
    // The frame cuts the last 60 px off and is half see-through.
    Object.assign(hero, { clipsContent: true, opacity: 0.5, width: 140 });
    const [cut] = await shapes['contrast.sample']({ ids: [text.id] });
    expect(cut.place.fade).toBe(0.5);
    expect(cut.place.cuts.map(([a, b, c]) => [Math.sign(a), Math.abs(b), Math.round(c)])).toEqual([[-1, 0, 140]]);
    Object.assign(hero, { clipsContent: false, opacity: 1, width: 800 });
    const over = doc.frame('Notes', { width: 800, height: 400 });
    over.setPluginData('pegboard.generated', 'annotate');
    doc.add(over);
    const [two] = await shapes['contrast.sample']({ ids: [text.id] });
    expect(two.alone).toBe(null);
    expect(two.why).toContain('Remove them first');
  });
});

describe('the report on the canvas', () => {
  it('is drawn beside the frame and updated in place', async () => {
    const page = doc.frame('Checkout', { width: 400, height: 800 });
    doc.add(page);
    const section = { id: 'text' as const, title: 'Text contrast', verdict: 'fail' as const, found: 12, total: 20, summary: '12 of 20 text layers fail AA', note: '', items: Array.from({ length: 12 }, (_, i) => ({ title: `Text ${i}`, detail: '2.5, needs 4.5', ids: ['1'], where: 'Card' })) };
    const job = { report: { scope: 'Checkout', date: '4 March 2026', sections: [section] }, ids: [page.id] };
    expect(await report['report.place'](job)).toEqual({ updated: false });
    const [sheet] = drawings();
    expect(sheet.x).toBeGreaterThanOrEqual(400);
    sheet.x = 5000;
    expect(await report['report.place'](job)).toEqual({ updated: true });
    expect(drawings()).toEqual([sheet]);
    expect(sheet.x).toBe(5000);
    expect(doc.undos).toBe(2);
  });
});
