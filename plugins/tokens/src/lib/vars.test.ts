import { describe, expect, it } from 'vitest';
import { col, sampleFile, to, v } from '../testing/sample';
import { faultOf, indexVars, leadsBack, makeSignature, resolveVar, reverseRefs } from './vars';

describe('variables by id', () => {
  it('follows references by mode name, then by default mode', () => {
    const ix = indexVars(sampleFile());
    expect(resolveVar(ix, to('text'), 'Dark')).toEqual(col('#FAFAFA'));
    expect(resolveVar(ix, to('text'), 'Whatever')).toEqual(col('#111111'));
    expect(resolveVar(ix, to('lib'), 'Light')).toEqual(col('#6A4366'));
    expect(resolveVar(ix, to('gone'), 'Light')).toBeNull();
  });
  it('flags references to deleted variables and loops', () => {
    const file = sampleFile();
    file.variables.push(v('x', 'x', 'prim', { p: to('y') }), v('y', 'y', 'prim', { p: to('x') }));
    const ix = indexVars(file);
    expect(faultOf(ix, ix.byId.get('lost')!)).toBe('missing');
    expect(faultOf(ix, ix.byId.get('x')!)).toBe('loop');
    expect(faultOf(ix, ix.byId.get('text')!)).toBeNull();
    expect(leadsBack(ix, 'text', 'ink')).toBe(true);
    expect(leadsBack(ix, 'ink', 'text')).toBe(false);
  });
  it('lists what points at a variable, once each', () => {
    const back = reverseRefs(sampleFile());
    expect(back.get('ink')).toEqual(['text', 'icon', 'lost']);
    expect(back.get('s4')).toBeUndefined();
  });
  it('signs variables by what they give in every mode', () => {
    const sign = makeSignature(indexVars(sampleFile()));
    expect(sign('ink')).toBe(sign('ink2'));
    expect(sign('text')).toBe(sign('icon'));
    expect(sign('text')).toBe(sign('raw'));
    expect(sign('text')).not.toBe(sign('ink'));
    expect(sign('lost')).toBeNull();
  });
});
