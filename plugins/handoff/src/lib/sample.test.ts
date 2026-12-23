import { describe, expect, it } from 'vitest';
import { sampleEmail, sampleToolRow } from './sample';
import { eachNode, type SnapNode, type Snapshot } from './snapshot';

// The samples stand in for a real file in the tests and in the preview, so they have to add up the way a real file does.
function check(name: string, make: () => Snapshot, layers: number) {
  describe(name, () => {
    const snapshot = make();
    it('counts its layers', () => {
      expect(snapshot.count).toBe(layers);
      expect(snapshot.truncated).toBe(false);
    });
    it('gives every layer its own id and a name', () => {
      const ids: string[] = [];
      eachNode(snapshot.root, (node) => {
        ids.push(node.id);
        expect(node.name).not.toBe('');
      });
      expect(new Set(ids).size).toBe(ids.length);
    });
    it('keeps every child inside its parent, with page positions that follow from the local ones', () => {
      eachNode(snapshot.root, (node: SnapNode, parent: SnapNode | null) => {
        if (!parent) return;
        expect(node.x).toBeGreaterThanOrEqual(0);
        expect(node.y).toBeGreaterThanOrEqual(0);
        expect(node.x + node.width).toBeLessThanOrEqual(parent.width);
        expect(node.y + node.height).toBeLessThanOrEqual(parent.height);
        expect([node.name, node.pageX, node.pageY]).toEqual([node.name, parent.pageX + node.x, parent.pageY + node.y]);
      });
    });
    it('gives text layers their characters and everything else none', () => {
      eachNode(snapshot.root, (node) => {
        if (node.kind === 'text') expect(node.text && node.text.characters.length).toBeGreaterThan(0);
        else expect(node.text).toBeUndefined();
      });
    });
    it('builds a fresh copy each time', () => {
      const again = make();
      expect(again).toEqual(snapshot);
      expect(again.root).not.toBe(snapshot.root);
    });
  });
}

check('sampleToolRow', sampleToolRow, 9);
check('sampleEmail', sampleEmail, 8);

describe('what the samples exercise', () => {
  it('covers variables, styles, a vector and a hugging tag in the tool row', () => {
    const kinds: string[] = [];
    const variables: string[] = [];
    eachNode(sampleToolRow().root, (node) => {
      if (kinds.indexOf(node.kind) === -1) kinds.push(node.kind);
      for (const paint of node.fills) if (paint.kind === 'solid' && paint.variable) variables.push(paint.variable);
    });
    expect(kinds.sort()).toEqual(['frame', 'text', 'vector']);
    expect(variables).toContain('surface/card');
    expect(sampleToolRow().root.bound).toEqual({ gap: 'space/3', paddingLeft: 'space/4', paddingRight: 'space/4' });
  });
  it('covers a button, a divider and a picture in the email', () => {
    const names = sampleEmail().root.children.map((c) => `${c.name}:${c.kind}`);
    expect(names).toEqual(['Logo:vector', 'Heading:text', 'Body:text', 'Button / Primary:frame', 'Divider:rect', 'Footer:text']);
  });
});
