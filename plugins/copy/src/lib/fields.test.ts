import { describe, expect, it } from 'vitest';
import { autoMap, dataRows, dataSources, fieldKey, isMarked, listFields, orderTargets, parseData, planPopulate, type ScanTarget, type Source } from './fields';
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
