import { describe, expect, it } from 'vitest';
import { componentName, createNamer, fileStem } from './names';
import { blankNode } from './snapshot';

const layer = (name: string, kind: 'frame' | 'text' | 'vector' = 'frame') => blankNode({ name, kind });

describe('createNamer', () => {
  it('makes a class from the layer name', () => {
    const namer = createNamer('layers', 'kebab');
    expect(namer.assign(layer('Tool Row'), 'a')).toEqual({ name: 'tool-row', fresh: true });
    expect(namer.assign(layer('cardTitle'), 'b').name).toBe('card-title');
    expect(namer.assign(layer('Button/Primary'), 'c').name).toBe('button-primary');
  });
  it('shares one class between layers with the same name and the same declarations', () => {
    const namer = createNamer('layers', 'kebab');
    expect(namer.assign(layer('Item'), 'padding: 8px')).toEqual({ name: 'item', fresh: true });
    expect(namer.assign(layer('Item'), 'padding: 8px')).toEqual({ name: 'item', fresh: false });
  });
  it('numbers a layer with the same name but different declarations', () => {
    const namer = createNamer('layers', 'kebab');
    namer.assign(layer('Item'), 'padding: 8px');
    expect(namer.assign(layer('Item'), 'padding: 12px')).toEqual({ name: 'item-2', fresh: true });
    expect(namer.assign(layer('Item'), 'padding: 16px').name).toBe('item-3');
    expect(namer.assign(layer('Item'), 'padding: 12px')).toEqual({ name: 'item-2', fresh: false });
  });
  it('never hands out a name that another layer already has', () => {
    const namer = createNamer('layers', 'kebab');
    namer.assign(layer('Item'), 'a');
    namer.assign(layer('Item'), 'b');
    expect(namer.assign(layer('Item 2'), 'c').name).toBe('item-2-2');
  });
  it('falls back to the kind of layer for empty names, and keeps digits off the front', () => {
    const namer = createNamer('layers', 'kebab');
    expect(namer.assign(layer('***', 'text'), 'a').name).toBe('text');
    expect(namer.assign(layer('', 'vector'), 'b').name).toBe('icon');
    expect(namer.assign(layer('2 columns'), 'c').name).toBe('layer-2-columns');
  });
  it('names by type when asked, and writes camel case for CSS modules', () => {
    const byType = createNamer('type', 'kebab');
    expect(byType.assign(layer('Anything'), 'a').name).toBe('frame');
    expect(byType.assign(layer('Other'), 'b').name).toBe('frame-2');
    const camel = createNamer('layers', 'camel');
    expect(camel.assign(layer('Tool Row'), 'a').name).toBe('toolRow');
    expect(camel.assign(layer('Tool Row'), 'b').name).toBe('toolRow2');
  });
});

describe('component and file names', () => {
  it('writes a valid component name', () => {
    expect(componentName('tool row')).toBe('ToolRow');
    expect(componentName('Card / Pricing')).toBe('CardPricing');
    expect(componentName('404 page')).toBe('Component404Page');
    expect(componentName('!!!')).toBe('Component');
  });
  it('writes a file stem', () => {
    expect(fileStem('Tool Row')).toBe('tool-row');
    expect(fileStem('')).toBe('layer');
  });
});
