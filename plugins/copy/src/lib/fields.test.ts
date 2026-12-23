import { describe, expect, it } from 'vitest';
import {
  autoMap,
  columnsOf,
  dataRows,
  dataSources,
  dataToTable,
  fieldKey,
  isMarked,
  keyColumn,
  listFields,
  orderTargets,
  parseData,
  planPopulate,
  readColor,
  readFlag,
  rowKeys,
  tableToData,
  tagFor,
  tagsOf,
  toggleTag,
  type PlanOptions,
  type ScanTarget,
  type Source,
} from './fields';
import { GENERATORS, generateRow } from './generate';

const card = (id: string, x: number, y: number, names: string[]): ScanTarget => ({
  id,
  name: `Card ${id}`,
  x,
  y,
  direct: false,
  layers: names.map((name, i) => ({ id: `${id}:${i}`, name, text: `old ${name}` })),
});

const CARDS: ScanTarget[] = [card('c', 0, 300, ['#name', 'Role', 'Footnote']), card('a', 0, 0, ['#name', 'Role', 'Footnote']), card('b', 400, 0, ['#name', 'Role', 'Footnote'])];

describe('fieldKey', () => {
  it('reads #name, {name} and plain names the same way', () => {
    expect(fieldKey('#name')).toBe('name');
    expect(fieldKey('{name}')).toBe('name');
    expect(fieldKey('{{ Name }}')).toBe('name');
    expect(fieldKey('Name')).toBe('name');
    expect(fieldKey('  NAME ')).toBe('name');
  });
  it('ignores spacing, dashes, underscores and case', () => {
    expect(fieldKey('#First Name')).toBe('firstname');
    expect(fieldKey('first_name')).toBe('firstname');
    expect(fieldKey('first-name')).toBe('firstname');
    expect(fieldKey('firstName')).toBe('firstname');
    expect(fieldKey('address.city')).toBe('addresscity');
  });
  it('keeps letters from other scripts', () => {
    expect(fieldKey('#Prénom')).toBe('prénom');
    expect(fieldKey('#名前')).toBe('名前');
  });
  it('knows which names were written as fields on purpose', () => {
    expect(isMarked('#name')).toBe(true);
    expect(isMarked('{name}')).toBe(true);
    expect(isMarked('{{name}}')).toBe(true);
    expect(isMarked('name')).toBe(false);
    expect(isMarked('# of items')).toBe(false);
    expect(isMarked('Save {count} files')).toBe(false);
  });
});

describe('parseData', () => {
  it('reads CSV with a header row', () => {
    const data = parseData('name,role\nAda Radcliffe,Staff engineer\n"Okafor, Maya",Designer');
    expect(data.headers).toEqual(['name', 'role']);
    expect(data.records).toEqual([
      { name: 'Ada Radcliffe', role: 'Staff engineer' },
      { name: 'Okafor, Maya', role: 'Designer' },
    ]);
  });
  it('reads TSV pasted from a spreadsheet', () => {
    const data = parseData('name\tteam\nHugo\tPlatform\nYara\tGrowth\n');
    expect(data.headers).toEqual(['name', 'team']);
    expect(data.records[1]).toEqual({ name: 'Yara', team: 'Growth' });
  });
  it('numbers repeated headers and names blank ones', () => {
    const data = parseData('name,name,\nA,B,C');
    expect(data.headers).toEqual(['name', 'name 2', 'column 3']);
    expect(data.records[0]).toEqual({ name: 'A', 'name 2': 'B', 'column 3': 'C' });
  });
  it('reads a JSON array and flattens nested objects', () => {
    const data = parseData('[{"name":"Ada","address":{"city":"Lisbon","zip":1100},"tags":["a","b"],"active":true},{"name":"Hugo","team":null}]');
    expect(data.headers).toEqual(['name', 'address.city', 'address.zip', 'tags', 'active', 'team']);
    expect(data.records[0]).toEqual({ name: 'Ada', 'address.city': 'Lisbon', 'address.zip': '1100', tags: 'a, b', active: 'true', team: '' });
    expect(data.records[1]).toEqual({ name: 'Hugo', 'address.city': '', 'address.zip': '', tags: '', active: '', team: '' });
  });
  it('finds the rows inside a JSON wrapper object', () => {
    const data = parseData('{"total":2,"data":[{"title":"One"},{"title":"Two"}]}');
    expect(data.headers).toEqual(['title']);
    expect(data.records.map((r) => r.title)).toEqual(['One', 'Two']);
  });
  it('treats a single JSON object as one row', () => {
    expect(parseData('{"name":"Ada","role":"Engineer"}').records).toEqual([{ name: 'Ada', role: 'Engineer' }]);
  });
  it('explains what is wrong', () => {
    expect(() => parseData('   ')).toThrow('Paste some rows first, or drop a CSV, TSV or JSON file.');
    expect(() => parseData('name,role')).toThrow('Add a header row and at least one row of data.');
    expect(() => parseData('[]')).toThrow('That JSON has no rows. Use an array of objects, one per row.');
    expect(() => parseData('[{"name": }]')).toThrow(/^That is not valid JSON\./);
  });
});

describe('orderTargets', () => {
  it('sorts in reading order, by column, or keeps the given order', () => {
    expect(orderTargets(CARDS, 'rows').map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(orderTargets(CARDS, 'columns').map((t) => t.id)).toEqual(['a', 'c', 'b']);
    expect(orderTargets(CARDS, 'layers').map((t) => t.id)).toEqual(['c', 'a', 'b']);
    expect(CARDS.map((t) => t.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('listFields and autoMap', () => {
  const sources: Source[] = GENERATORS.map((g) => ({ id: g.id, label: g.label, keys: g.aliases }));
  it('lists marked names and plain names a source knows, and counts the rest', () => {
    const { fields, other } = listFields(CARDS, sources);
    expect(fields).toEqual([
      { key: 'name', label: '#name', layers: 3, marked: true },
      { key: 'role', label: 'Role', layers: 3, marked: false },
    ]);
    expect(other).toBe(3);
  });
  it('lists a marked name even when no source matches it', () => {
    const { fields } = listFields([card('x', 0, 0, ['#avatar-caption'])], sources);
    expect(fields).toEqual([{ key: 'avatarcaption', label: '#avatar-caption', layers: 1, marked: true }]);
    expect(autoMap(fields, sources)).toEqual({});
  });
  it('maps fields to generators by alias and to columns by header', () => {
    const { fields } = listFields(CARDS, sources);
    expect(autoMap(fields, sources)).toEqual({ name: 'fullName', role: 'jobTitle' });
    const data = parseData('Name,ROLE,Team\nA,B,C');
    const cols = dataSources(data);
    expect(cols.map((c) => c.keys[0])).toEqual(['name', 'role', 'team']);
    expect(autoMap(listFields(CARDS, cols).fields, cols)).toEqual({ name: 'Name', role: 'ROLE' });
  });
});

describe('planPopulate', () => {
  const data = parseData('name,role\nAda,Engineer\nHugo,Designer');
  const mapping = { name: 'name', role: 'role' };

  it('gives each selected layer the next row, in reading order', () => {
    const plan = planPopulate(CARDS, dataRows(data, true), { order: 'rows', startRow: 1, mapping, fallback: '' });
    expect(plan.filled).toBe(3);
    expect(plan.withoutRow).toBe(0);
    expect(plan.changes.map((c) => `${c.id}=${c.after}`)).toEqual(['a:0=Ada', 'a:1=Engineer', 'b:0=Hugo', 'b:1=Designer', 'c:0=Ada', 'c:1=Engineer']);
    expect(plan.changes[0]).toEqual({ id: 'a:0', target: 'Card a', layer: '#name', before: 'old #name', after: 'Ada' });
  });
  it('stops when the data runs out unless rows repeat', () => {
    const plan = planPopulate(CARDS, dataRows(data, false), { order: 'rows', startRow: 1, mapping, fallback: '' });
    expect(plan.filled).toBe(2);
    expect(plan.withoutRow).toBe(1);
    expect(plan.changes).toHaveLength(4);
  });
  it('starts at the chosen row', () => {
    const plan = planPopulate(CARDS, dataRows(data, false), { order: 'rows', startRow: 2, mapping, fallback: '' });
    expect(plan.changes.map((c) => c.after)).toEqual(['Hugo', 'Designer']);
    expect(plan.withoutRow).toBe(2);
  });
  it('leaves unmapped layers alone and skips targets with nothing to fill', () => {
    const targets = [card('a', 0, 0, ['Footnote']), card('b', 0, 100, ['#name'])];
    const plan = planPopulate(targets, dataRows(data, false), { order: 'rows', startRow: 1, mapping, fallback: '' });
    expect(plan.withoutField).toBe(1);
    expect(plan.changes).toEqual([{ id: 'b:0', target: 'Card b', layer: '#name', before: 'old #name', after: 'Ada' }]);
  });
  it('fills selected text layers without a field name from the fallback', () => {
    const texts: ScanTarget[] = ['Text 1', 'Text 2'].map((name, i) => ({ id: `t${i}`, name, x: 0, y: i * 40, direct: true, layers: [{ id: `t${i}`, name, text: 'Lorem' }] }));
    const none = planPopulate(texts, dataRows(data, false), { order: 'rows', startRow: 1, mapping, fallback: '' });
    expect(none.changes).toEqual([]);
    expect(none.withoutField).toBe(2);
    const plan = planPopulate(texts, dataRows(data, false), { order: 'rows', startRow: 1, mapping, fallback: 'role' });
    expect(plan.changes.map((c) => c.after)).toEqual(['Engineer', 'Designer']);
  });
  it('works with the built-in generators and reproduces from the seed', () => {
    const rowAt = (i: number) => generateRow(7, i);
    const options = { order: 'rows' as const, startRow: 1, mapping: { name: 'fullName', role: 'jobTitle' }, fallback: '' };
    const plan = planPopulate(CARDS, rowAt, options);
    expect(plan.changes.slice(0, 4).map((c) => c.after)).toEqual(['Ada Radcliffe', 'Backend developer', 'Hugo Lindqvist', 'Product manager']);
    expect(planPopulate(CARDS, rowAt, options)).toEqual(plan);
  });
});

describe('dataRows', () => {
  it('wraps around only when asked', () => {
    const data = parseData('n\n1\n2\n3');
    expect(dataRows(data, true)(4)).toEqual({ n: '2' });
    expect(dataRows(data, false)(3)).toBeNull();
    expect(dataRows(data, false)(2)).toEqual({ n: '3' });
  });
});

describe('tags', () => {
  it('reads several tags from one name, and a tag after a plain name', () => {
    expect(tagsOf('#title #alt')).toEqual(['#title', '#alt']);
    expect(tagsOf('#First name #alt')).toEqual(['#First name', '#alt']);
    expect(tagsOf('Photo #image')).toEqual(['#image']);
    expect(tagsOf('{first} {last}')).toEqual(['{first}', '{last}']);
    expect(tagsOf('Order #2041')).toEqual([]);
    expect(tagsOf('Title')).toEqual([]);
  });
  it('adds a tag to a name and takes it away again', () => {
    expect(tagFor('First name')).toBe('#first-name');
    expect(toggleTag('Heading', '#title')).toBe('Heading #title');
    expect(toggleTag('Heading #title', '#alt')).toBe('Heading #title #alt');
    expect(toggleTag('Heading #title #alt', '#Title')).toBe('Heading #alt');
    expect(toggleTag('#title', '#title')).toBe('title');
    // A text layer that is named after its own text loses that name.
    expect(toggleTag('Where should we send it?', '#title', true)).toBe('#title');
  });
});

describe('what a column holds', () => {
  const data = parseData('name,photo,active,accent,count,note\nAda,ada.jpg,yes,#0D99FF,1,\nHugo,Team/hugo,No,#f24822,0,\nYara,,true,14AE5C,12,');
  it('is judged by its filled cells', () => {
    const columns = columnsOf(data, (v) => v === 'Team/hugo');
    expect(Object.keys(columns).map((h) => [h, columns[h].kind])).toEqual([
      ['name', 'text'],
      ['photo', 'image'],
      ['active', 'visible'],
      ['accent', 'color'],
      ['count', 'text'],
      ['note', 'text'],
    ]);
    expect(columns.active.values).toEqual(['yes', 'No', 'true']);
  });
  it('reads flags and colours the way people write them', () => {
    expect([readFlag('TRUE'), readFlag('no'), readFlag('1'), readFlag('1', true), readFlag('maybe')]).toEqual([true, false, null, true, null]);
    expect([readColor('#0d9'), readColor('14AE5C'), readColor('123456'), readColor('blue')]).toEqual(['#00DD99', '#14AE5C', null, null]);
  });
});

describe('filling more than text', () => {
  const target = (id: string, extra: Partial<ScanTarget> = {}): ScanTarget => ({
    id,
    name: `Card ${id}`,
    x: 0,
    y: Number(id) * 100,
    direct: false,
    layers: [
      { id: `${id}:1`, name: '#name', text: 'Name' },
      { id: `${id}:2`, name: 'Photo', text: '', kind: 'shape', color: '#D9D9D9' },
      { id: `${id}:3`, name: 'Accent bar', text: '', kind: 'shape', color: '#D9D9D9' },
      { id: `${id}:4`, name: '#active', text: 'New', hidden: true },
      {
        id: `${id}:5`,
        name: 'Badge',
        text: '',
        kind: 'instance',
        properties: [
          { key: 'State', name: 'State', type: 'VARIANT', value: 'Default', options: ['Default', 'In progress', 'Done'] },
          { key: 'Label#1:0', name: 'Label', type: 'TEXT', value: 'Badge' },
          { key: 'Icon#1:1', name: 'Icon', type: 'BOOLEAN', value: 'true' },
        ],
      },
    ],
    ...extra,
  });
  const data = parseData('id,name,photo,accent bar,active,state,label,icon\na1,Ada,ada.jpg,#0D99FF,yes,in-progress,Lead,no\nb2,Hugo,gone.png,teal,no,Paused,Member,yes');
  const options = (extra: Partial<PlanOptions> = {}): PlanOptions => {
    const sources = dataSources(data);
    const columns = columnsOf(data, () => false);
    // "teal" is not a colour, so the column is text by itself. The person says what it is for.
    columns['accent bar'] = { kind: 'color' };
    return { order: 'rows', startRow: 1, mapping: autoMap(listFields([target('1')], sources, columns).fields, sources), fallback: '', columns, picture: (v) => (v === 'ada.jpg' ? v : null), ...extra };
  };

  it('sets pictures, colours, component properties and visibility from one row', () => {
    const plan = planPopulate([target('1')], dataRows(data, false), options());
    expect(plan.changes.map((c) => [c.id, c.use || 'text', c.property || '', c.before, c.after])).toEqual([
      ['1:1', 'text', '', 'Name', 'Ada'],
      ['1:2', 'image', '', '', 'ada.jpg'],
      ['1:3', 'color', '', '#D9D9D9', '#0D99FF'],
      ['1:4', 'visible', '', 'Hidden', 'Shown'],
      ['1:5', 'property', 'State', 'Default', 'In progress'],
      ['1:5', 'property', 'Label#1:0', 'Badge', 'Lead'],
      ['1:5', 'property', 'Icon#1:1', 'true', 'false'],
    ]);
    expect(plan.problems).toEqual([]);
  });
  it('names the cells it cannot use and does the rest of the row', () => {
    const plan = planPopulate([target('1')], dataRows(data, false), options({ startRow: 2 }));
    expect(plan.problems).toEqual([
      { layer: 'Photo', value: 'gone.png', reason: 'picture' },
      { layer: 'Accent bar', value: 'teal', reason: 'color' },
      { layer: 'Badge', value: 'Paused', reason: 'option' },
    ]);
    expect(plan.changes.map((c) => c.after)).toEqual(['Hugo', 'Hidden', 'Member', 'true']);
  });
  it('writes into a hidden layer only when the row shows it', () => {
    const layer = { id: '9:1', name: '#label #active', text: 'New', hidden: true };
    const one = target('9', { layers: [layer] });
    const mapping = { label: 'label', active: 'active' };
    expect(planPopulate([one], dataRows(data, false), options({ mapping })).changes.map((c) => c.after)).toEqual(['Lead', 'Shown']);
    expect(planPopulate([one], dataRows(data, false), options({ mapping, startRow: 2 })).changes.map((c) => c.after)).toEqual(['Hidden']);
  });
  it('puts a colour code in a label that shows one, and the colour itself in any other text', () => {
    const columns = { hex: { kind: 'color' as const } };
    const swatch = target('1', {
      layers: [
        { id: 'a', name: '#hex', text: '#FFFFFF' },
        { id: 'b', name: '#hex', text: 'Aa', color: '#000000' },
      ],
    });
    const plan = planPopulate([swatch], () => ({ hex: '#14AE5C' }), { order: 'rows', startRow: 1, mapping: { hex: 'hex' }, fallback: '', columns });
    expect(plan.changes.map((c) => [c.id, c.use || 'text', c.after])).toEqual([
      ['a', 'text', '#14AE5C'],
      ['b', 'color', '#14AE5C'],
    ]);
    const forced = planPopulate([swatch], () => ({ hex: '#14AE5C' }), { order: 'rows', startRow: 1, mapping: { hex: 'hex' }, fallback: '', columns, uses: { hex: 'text' } });
    expect(forced.changes.map((c) => c.use || 'text')).toEqual(['text', 'text']);
  });
  it('fills selected shapes with pictures, one row each', () => {
    const shapes: ScanTarget[] = [1, 2].map((n) => ({ id: `s${n}`, name: `Rectangle ${n}`, x: n * 100, y: 0, direct: true, layers: [{ id: `s${n}`, name: `Rectangle ${n}`, text: '', kind: 'shape' as const }] }));
    const rows = tableToData([['Picture'], ['one.png'], ['two.png']]);
    const plan = planPopulate(shapes, dataRows(rows, false), { order: 'rows', startRow: 1, mapping: {}, fallback: '', fallbackShape: 'Picture', columns: columnsOf(rows, () => true), picture: (v) => v });
    expect(plan.changes.map((c) => [c.id, c.use, c.after])).toEqual([
      ['s1', 'image', 'one.png'],
      ['s2', 'image', 'two.png'],
    ]);
  });
  it('does not fill a label twice when it is also a text property of its instance', () => {
    const one = target('1', {
      layers: [
        { id: '7:1', name: 'Button', text: '', kind: 'instance', properties: [{ key: 'Label#1:0', name: 'Label', type: 'TEXT', value: 'Go' }] },
        { id: 'I7:1;2:2', name: 'Label', text: 'Go' },
      ],
    });
    const plan = planPopulate([one], dataRows(data, false), options({ mapping: { label: 'label' } }));
    expect(plan.changes.map((c) => c.id)).toEqual(['I7:1;2:2']);
  });
  it('picks a variant by its options when the layer is tagged with the column', () => {
    const one = target('1', { layers: [{ id: '7:1', name: 'Chip #stage', text: '', kind: 'instance', properties: [{ key: 'State', name: 'State', type: 'VARIANT', value: 'Default', options: ['Default', 'Done'] }] }] });
    const plan = planPopulate([one], () => ({ stage: 'done' }), { order: 'rows', startRow: 1, mapping: { stage: 'stage' }, fallback: '', columns: { stage: { kind: 'text', values: ['done', 'default'] } } });
    expect(plan.changes[0]).toEqual({ id: '7:1', target: 'Card 1', layer: 'Chip #stage', before: 'Default', after: 'Done', use: 'property', property: 'State' });
  });
});

describe('finding a row again', () => {
  it('uses an id-like column, then any column that tells rows apart, then the row number', () => {
    expect(keyColumn(parseData('name,email\nAda,a@x.io\nHugo,h@x.io'))).toBe('email');
    expect(keyColumn(parseData('team,name\nCore,Ada\nCore,Hugo'))).toBe('name');
    const same = parseData('team\nCore\nCore');
    expect(keyColumn(same)).toBe('');
    expect(rowKeys(same, '')).toEqual(['row 1', 'row 2']);
    expect(rowKeys(same, '', ['rec1', 'rec2'])).toEqual(['rec1', 'rec2']);
  });
  it('gives a refreshed layer the row it had, wherever that row moved', () => {
    const data = parseData('id,name\nh,Hugo Berg\na,Ada Radcliffe');
    const keys = rowKeys(data, keyColumn(data));
    const targets = ['a', 'h', 'z'].map((row, i) => ({ ...card(`${i}`, 0, i * 10, ['#name']), row }));
    const plan = planPopulate(targets, dataRows(data, true), { order: 'rows', startRow: 1, mapping: { name: 'name' }, fallback: '', rowOf: (t) => keys.indexOf(t.row || '') });
    expect(plan.changes.map((c) => c.after)).toEqual(['Ada Radcliffe', 'Hugo Berg']);
    expect(plan.withoutRow).toBe(1);
    expect(plan.rows).toEqual([
      { id: '0', index: 1 },
      { id: '1', index: 0 },
    ]);
  });
  it('turns records back into rows', () => {
    expect(dataToTable(parseData('[{"a":1,"b":true},{"a":2}]'))).toEqual([
      ['a', 'b'],
      ['1', 'true'],
      ['2', ''],
    ]);
  });
});
