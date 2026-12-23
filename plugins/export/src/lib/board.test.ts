import { describe, expect, it } from 'vitest';
import { BOARD_PIXELS, BOARD_SIDE, boardOf, gridColumns, type BoardOptions } from './board';

const wide = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const options: BoardOptions = { layout: 'column', gap: 0, margin: 0, columns: 0, size: 1440 };

describe('boardOf', () => {
  it('stacks frames without a line between them', () => {
    const board = boardOf([wide, { width: 1440, height: 1333 }, wide], { ...options, size: 1000 });
    for (let i = 1; i < board.tiles.length; i++) expect(board.tiles[i].y).toBe(board.tiles[i - 1].y + board.tiles[i - 1].height);
    expect(board.width).toBe(1000);
    const last = board.tiles[2];
    expect(Math.abs(last.y + last.height - board.height)).toBeLessThanOrEqual(1);
  });
  it('gives every frame of a strip the same height', () => {
    const board = boardOf([wide, phone], { ...options, layout: 'row', size: 800, gap: 20, margin: 40 });
    expect(board.tiles.map((t) => t.height)).toEqual([720, 720]);
    expect(board.tiles[1].x - (board.tiles[0].x + board.tiles[0].width)).toBe(20);
    expect(board.height).toBe(800);
  });
  it('starts a new row of a grid under the tallest frame above', () => {
    const board = boardOf([wide, phone, wide], { ...options, layout: 'grid', columns: 2, gap: 10, size: 1010 });
    expect(board.tiles[2].x).toBe(0);
    expect(board.tiles[2].y).toBe(Math.round((844 / 390) * 500) + 10);
  });
  it('shrinks everything together when the picture would be too large', () => {
    const board = boardOf(new Array(40).fill(wide), { ...options, size: 1600 });
    expect(board.reduced).toBe(true);
    expect(board.height).toBeLessThanOrEqual(BOARD_SIDE);
    expect(board.width * board.height).toBeLessThanOrEqual(BOARD_PIXELS);
    expect(board.tiles[0].width / board.tiles[0].height).toBeCloseTo(1.6, 1);
  });
  it('keeps a long page at the width asked for', () => {
    const board = boardOf([{ width: 1440, height: 9000 }], { ...options, size: 1440 });
    expect(board).toMatchObject({ width: 1440, height: 9000, reduced: false });
  });
  it('answers for no frames', () => {
    expect(boardOf([], options).tiles).toEqual([]);
  });
});

describe('gridColumns', () => {
  it('keeps the picture close to square', () => {
    expect(gridColumns(new Array(12).fill(wide), 0)).toBe(3);
    expect(gridColumns(new Array(12).fill(phone), 0)).toBe(5);
    expect(gridColumns([wide], 0)).toBe(1);
  });
  it('never has more columns than frames', () => {
    expect(gridColumns([wide, wide], 6)).toBe(2);
  });
});
