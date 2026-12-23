import { describe, expect, it } from 'vitest';
import { DEFAULT_PHOTO, DEFAULT_SOLID, MAX_PHOTOS_REMEMBERED, cleanBody, cameraFor, cleanSolid, pictureSize, readRecipe, recall, remember, type CornerBook } from './mockupPlan';

const corners = [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.9 }, { x: 0.1, y: 0.9 }];

describe('pictureSize', () => {
  it('puts the size on the longest side', () => {
    expect(pictureSize('wide', 2048)).toEqual({ width: 2048, height: 1152 });
    expect(pictureSize('story', 1024)).toEqual({ width: 576, height: 1024 });
    expect(pictureSize('square', 9000)).toEqual({ width: 4096, height: 4096 });
  });
});

describe('settings from storage', () => {
  it('fill in what is missing and hold numbers to their range', () => {
    expect(cleanSolid(null)).toEqual(DEFAULT_SOLID);
    const s = cleanSolid({ view: 'iso', shadow: 900, light: 'below' as never });
    expect(s.view).toBe('iso');
    expect(s.camera.yaw).toBe(45);
    expect(s.shadow).toBe(100);
    expect(s.light).toBe('left');
  });
  it('still read what the first version of the panel saved', () => {
    expect(cleanBody({ device: 'laptop', shell: 'light', custom: '#112233', fit: 'device' })).toEqual({ device: 'laptop', shell: 'light', custom: '#112233', fit: 'device' });
    expect(cleanBody({ device: 'fridge' as never, custom: 'red' })).toEqual({ device: 'phone', shell: 'dark', custom: '#6A4366', fit: 'frame' });
  });
});

describe('cameraFor', () => {
  it('follows the device until the person has turned it', () => {
    const look = cleanSolid({ view: 'left' });
    expect(cameraFor(look, 'phone', 'laptop').pitch).toBe(15);
    const own = { ...look, camera: { ...look.camera, yaw: 12 } };
    expect(cameraFor(own, 'phone', 'laptop')).toEqual(own.camera);
  });
});

describe('recipes', () => {
  it('survive being written to a layer', () => {
    const text = JSON.stringify({ v: 1, mode: 'solid', body: cleanBody({ device: 'watch' }), solid: cleanSolid({ view: 'trio', zoom: 140 }) });
    const r = readRecipe(text);
    expect(r && r.body && r.body.device).toBe('watch');
    expect(r && r.solid && [r.solid.view, r.solid.zoom]).toEqual(['trio', 140]);
  });
  it('keep the corners of a photo and the layer it lies over', () => {
    const r = readRecipe(JSON.stringify({ v: 1, mode: 'photo', photo: { opacity: 80 }, corners, over: '1:2' }));
    expect(r).toEqual({ v: 1, mode: 'photo', photo: { ...DEFAULT_PHOTO, opacity: 80 }, corners, over: '1:2' });
  });
  it('are refused when they are something else', () => {
    expect(readRecipe('')).toBeNull();
    expect(readRecipe('{"v":2,"mode":"solid"}')).toBeNull();
    expect(readRecipe('{"v":1,"mode":"photo","corners":[1,2,3,4]}')).toBeNull();
    expect(readRecipe('null')).toBeNull();
  });
});

describe('corners per photo', () => {
  it('come back for the same photo, newest first, and the oldest drop off', () => {
    let book: CornerBook = [];
    for (let i = 0; i < MAX_PHOTOS_REMEMBERED + 5; i++) book = remember(book, `p${i}`, corners, DEFAULT_PHOTO);
    expect(book.length).toBe(MAX_PHOTOS_REMEMBERED);
    expect(recall(book, 'p0')).toBeNull();
    const moved = corners.map((c) => ({ x: c.x + 0.05, y: c.y }));
    book = remember(book, 'p30', moved, { ...DEFAULT_PHOTO, corner: 8 });
    expect(book[0].key).toBe('p30');
    expect(book.length).toBe(MAX_PHOTOS_REMEMBERED);
    const back = recall(book, 'p30');
    expect(back && back.corners[0].x).toBeCloseTo(0.15, 6);
    expect(back && back.look.corner).toBe(8);
  });
});
