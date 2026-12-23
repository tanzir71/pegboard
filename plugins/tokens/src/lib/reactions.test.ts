import { describe, expect, it } from 'vitest';
import { mapReactions, usesIn } from './reactions';

const SET = { type: 'SET_VARIABLE', variableId: 'count', variableValue: { type: 'EXPRESSION', resolvedType: 'FLOAT', value: { expressionFunction: 'ADDITION', expressionArguments: [{ type: 'VARIABLE_ALIAS', value: { type: 'VARIABLE_ALIAS', id: 'step' } }, { type: 'FLOAT', value: 1 }] } } };
const REACTIONS = [
  { trigger: { type: 'ON_CLICK' }, action: SET, actions: [SET, { type: 'SET_VARIABLE_MODE', variableCollectionId: 'theme', variableModeId: 'd' }] },
  { trigger: { type: 'ON_HOVER' }, actions: [{ type: 'CONDITIONAL', conditionalBlocks: [{ condition: { type: 'VARIABLE_ALIAS', value: { type: 'VARIABLE_ALIAS', id: 'open' } }, actions: [SET] }] }] },
];

describe('prototype interactions', () => {
  it('finds variables that are set, read in a sum and tested in a condition', () => {
    expect(usesIn(REACTIONS)).toEqual({ variables: ['count', 'step', 'open'], modes: ['d'] });
    expect(usesIn(null)).toEqual({ variables: [], modes: [] });
  });
  it('points them somewhere else without touching the original', () => {
    const { data, changed } = mapReactions(REACTIONS, { variable: (id) => (id === 'step' ? 'pace' : id), mode: (id) => (id === 'd' ? 'l' : id) });
    expect(changed).toBe(true);
    expect(usesIn(data)).toEqual({ variables: ['count', 'pace', 'open'], modes: ['l'] });
    expect(usesIn(REACTIONS).variables).toContain('step');
    expect('action' in data[0]).toBe(false);
    expect(mapReactions(REACTIONS, { variable: (id) => id }).changed).toBe(false);
  });
});
