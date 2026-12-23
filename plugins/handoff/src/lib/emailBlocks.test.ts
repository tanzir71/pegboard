import { describe, expect, it } from 'vitest';
import { checkMarkup } from '../testing/checkMarkup';
import { buildEmail, DEFAULT_EMAIL_OPTIONS } from './email';
import { DEFAULT_ACCENT, drawBlock, drawEmail, EMAIL_BLOCKS, EMAIL_STARTS } from './emailBlocks';
import { eachNode } from './snapshot';

describe('the blocks', () => {
  it('has the sections an email needs, each once', () => {
    const ids = EMAIL_BLOCKS.map((b) => b.id);
    expect(ids).toEqual(['header', 'header-centre', 'hero', 'hero-colour', 'text', 'image', 'image-text', 'two-columns', 'three-columns', 'quote', 'button', 'product', 'order', 'divider', 'spacer', 'social', 'footer']);
    for (const start of EMAIL_STARTS) expect(start.blocks.filter((b) => ids.indexOf(b) === -1)).toEqual([]);
  });
  it('spans the email and keeps every layer inside its parent', () => {
    for (const block of EMAIL_BLOCKS) {
      const box = drawBlock(block, DEFAULT_ACCENT);
      expect([block.id, box.width]).toEqual([block.id, 600]);
      expect(box.height).toBeGreaterThan(0);
      eachNode(box, (node, parent) => {
        if (parent) expect([node.name, node.x >= -0.01, node.x + node.width <= parent.width + 0.01, node.y + node.height <= parent.height + 0.01]).toEqual([node.name, true, true, true]);
      });
    }
  });
  it('stacks the sections of an email under each other', () => {
    const email = drawEmail(['header', 'divider', 'footer'], DEFAULT_ACCENT);
    expect(email.children.map((c) => c.name)).toEqual(['Header', 'Divider', 'Footer']);
    expect(email.children[1].y).toBe(email.children[0].height);
    expect(email.height).toBe(email.children.reduce((sum, c) => sum + c.height, 0));
  });
  it('exports without a single picture, so nothing in it depends on images being loaded', () => {
    for (const start of EMAIL_STARTS) {
      const result = buildEmail(drawEmail(start.blocks, DEFAULT_ACCENT), { ...DEFAULT_EMAIL_OPTIONS, dark: true });
      expect([start.id, result.images, result.notes, result.wholeImage]).toEqual([start.id, [], [], false]);
      expect(checkMarkup(result.html).problems).toEqual([]);
    }
  });
  it('stacks its columns on a phone and lists its buttons and links', () => {
    const result = buildEmail(drawEmail(['header', 'product', 'footer'], DEFAULT_ACCENT), DEFAULT_EMAIL_OPTIONS);
    expect(result.rows.map((r) => [r.name, r.stacks])).toEqual([['Products', true]]);
    expect(result.buttons.map((b) => b.label)).toEqual(['View in browser', 'Add to basket', 'Add to basket', 'Unsubscribe', 'Change settings']);
  });
  it('writes dark words on a light accent', () => {
    const block = drawBlock(EMAIL_BLOCKS[10], '#FFE066');
    const label = block.children[0].children[0];
    expect(label.fills[0]).toMatchObject({ kind: 'solid', color: { r: 0x17 / 255 } });
  });
});
