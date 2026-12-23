// The frame on the person's own photo: pick a photo, put four corners on a screen or a flat surface in it, place the result.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, DropZone, Footer, Progress, Segmented, Slider, readBytes, saveFile, useStored, useToast, type Option } from '@ofp/kit';
import { client } from '../../client';
import { DEFAULT_PHOTO, cleanPhoto, readRecipe, recall, remember, type CornerBook, type PhotoLook, type PhotoOutput, type Recipe, type ScreenFill } from '../../lib/mockupPlan';
import { firstCorners, halves, type Point, type Raster } from '../../lib/warp';
import type { FrameInfo, PhotoInfo, PlacedInfo } from '../../tools/mockups.main';
import { errorText } from '../hooks';
import { toPng } from '../gl/studio';
import { decode, framePicture, useFramePictures } from '../pictures';
import { boxOf, lay, makeScreen, onClear, rasterOf, smallRaster, swapPhoto } from './make';
import { PhotoStage } from './PhotoStage';

const BLENDS: ReadonlyArray<Option<PhotoLook['blend']>> = [
  { value: 'normal', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
];
const FILLS: ReadonlyArray<Option<ScreenFill>> = [
  { value: 'cover', label: 'Fill' },
  { value: 'stretch', label: 'Stretch' },
];
const OUTPUTS: ReadonlyArray<Option<PhotoOutput>> = [
  { value: 'one', label: 'One layer' },
  { value: 'over', label: 'Layer over the photo' },
];

/** Longest side of a photo placed from a file, in px on the canvas. */
const PLACED_SIDE = 1600;

interface Photo {
  key: string;
  name: string;
  canvas: HTMLCanvasElement;
  light: Raster;
  /** The layer it came from, or null for a file. */
  layer: PhotoInfo | null;
}

/** A name for a file's bytes, so its corners are found again next time. */
function printOf(bytes: Uint8Array): string {
  let a = 2166136261;
  for (let i = 0; i < bytes.length; i++) a = Math.imul(a ^ bytes[i], 16777619);
  return `file-${bytes.length}-${(a >>> 0).toString(36)}`;
}

export interface PhotoPanelProps {
  frames: ReadonlyArray<FrameInfo>;
  /** The photo among the selected layers. */
  selected: PhotoInfo | null;
  editing: PlacedInfo | null;
  stamp: unknown;
  onDone: () => void;
}

export function PhotoPanel(props: PhotoPanelProps) {
  const toast = useToast();
  const { editing } = props;
  const [book, setBook, ready] = useStored<CornerBook>('mockups.corners', []);
  const [output, setOutput] = useStored<PhotoOutput>('mockups.photoOutput', 'one');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [corners, setCorners] = useState<Point[] | null>(null);
  const [look, setLook] = useState<PhotoLook>(DEFAULT_PHOTO);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const recipe = useMemo(() => (editing ? readRecipe(editing.recipe) : null), [editing && editing.recipe]);

  // Selecting a photo must not lose the frame that was selected before it, and the other way round.
  const kept = useRef<ReadonlyArray<FrameInfo>>([]);
  if (props.frames.length > 0) kept.current = props.frames.slice(0, 1);
  const frame = kept.current[0] || null;
  const pictures = useFramePictures(kept.current, props.stamp);
  const levels = useMemo(() => (pictures.length > 0 ? halves(rasterOf(pictures[0])) : null), [pictures]);

  const take = (next: Photo, known: { corners: Point[]; look: PhotoLook } | null) => {
    setPhoto(next);
    const aspect = frame ? frame.width / frame.height : 0.5;
    setCorners(known ? known.corners : firstCorners(next.canvas.width / next.canvas.height, aspect));
    setLook(known ? known.look : DEFAULT_PHOTO);
  };

  // A selected photo is taken over as it looks on the page.
  const selected = props.selected;
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const load = async () => {
      if (editing && recipe && recipe.corners) {
        const got = await client.call('mockups.photo', { id: recipe.over || editing.id, under: !recipe.over });
        if (!got || !alive) return;
        const canvas = await decode(got.bytes, { longest: 4096 });
        if (alive) take({ key: '', name: editing.name, canvas, light: smallRaster(canvas), layer: null }, { corners: recipe.corners, look: cleanPhoto(recipe.photo) });
      } else if (selected && (!photo || !photo.layer || photo.layer.id !== selected.id || photo.key !== selected.key)) {
        const got = await client.call('mockups.photo', { id: selected.id });
        if (!got || !alive) return;
        const canvas = await decode(got.bytes, { longest: 4096 });
        if (alive) take({ key: selected.key, name: selected.name, canvas, light: smallRaster(canvas), layer: selected }, recall(book, selected.key));
      }
    };
    setLoading(!!editing || !!selected);
    load()
      .catch((err) => alive && toast(errorText(err), true))
      .then(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [ready, editing && editing.id, selected && `${selected.id}/${selected.key}`]);

  const open = async (files: File[]) => {
    setLoading(true);
    try {
      const bytes = await readBytes(files[0]);
      const canvas = await decode(bytes, { longest: 4096 });
      const key = printOf(bytes);
      take({ key, name: files[0].name.replace(/\.[a-z0-9]+$/i, ''), canvas, light: smallRaster(canvas), layer: null }, recall(book, key));
    } catch (err) {
      toast(errorText(err), true);
    }
    setLoading(false);
  };

  // Corners are kept a moment after the last change, not on every step of a drag.
  useEffect(() => {
    if (!photo || !photo.key || !corners) return;
    const timer = setTimeout(() => setBook(remember(book, photo.key, corners, look)), 500);
    return () => clearTimeout(timer);
  }, [corners, look]);

  const patch = (next: Partial<PhotoLook>) => setLook({ ...look, ...next });
  const over = editing ? !!(recipe && recipe.over) : output === 'over' && !!photo && !!photo.layer;

  const work = async (job: (screen: NonNullable<Awaited<ReturnType<typeof makeScreen>>>, photo: Photo, corners: Point[]) => Promise<void>) => {
    if (!photo || !corners || !frame || progress !== null) return;
    setProgress(0.02);
    try {
      const picture = await framePicture(frame.id, 4096);
      if (!picture) throw new Error('Figma could not export that frame. It may be empty or hidden.');
      const { width, height } = photo.canvas;
      const screen = await makeScreen({ levels: halves(rasterOf(picture)), corners, look, light: photo.light, width, height }, () => false, (v) => setProgress(0.1 + v * 0.8));
      if (!screen) throw new Error('Move the corners so they go around the surface in order.');
      await job(screen, photo, corners);
    } catch (err) {
      toast(errorText(err), true);
    } finally {
      setProgress(null);
    }
  };

  const place = () =>
    work(async (screen, on, points) => {
      const { width, height } = on.canvas;
      const next: Recipe = { v: 1, mode: 'photo', photo: look, corners: points };
      if (editing) {
        if (recipe && recipe.over) next.over = recipe.over;
        const res = await swapPhoto(editing.id, next, screen, width, height);
        await client.call('mockups.commit');
        toast(res.ok ? `Updated ${editing.name}` : res.reason, !res.ok);
        props.onDone();
        return;
      }
      const sources = frame ? [frame.id] : [];
      const name = `Mockup / ${on.name} / ${frame ? frame.name : ''}`;
      const base = { name, sources, multiply: look.blend === 'multiply', opacity: look.opacity / 100 };
      if (over && on.layer) {
        next.over = on.layer.id;
        const res = await client.call('mockups.place', { ...base, image: await toPng(screen.canvas), width, height, recipe: JSON.stringify(next), over: { id: on.layer.id, ...boxOf(screen, width, height) } });
        toast(res.beside ? 'Placed on the page: the photo is inside an instance, which cannot take new layers' : `Placed over ${on.name}`);
      } else {
        const k = on.layer ? on.layer.width / width : Math.min(1, PLACED_SIDE / Math.max(width, height));
        // A photo is stored as a JPEG unless it has clear parts, which only a picture from a layer can have.
        const under = on.layer ? await toPng(on.canvas) : new Uint8Array(await (await jpeg(on.canvas)).arrayBuffer());
        const res = await client.call('mockups.place', { ...base, image: await toPng(onClear(screen, width, height)), under, width: width * k, height: height * k, recipe: JSON.stringify(next) });
        toast(`Placed ${res.name}, ${res.width} × ${res.height}`);
      }
      props.onDone();
    });

  const save = () =>
    work(async (screen, on) => {
      const canvas = document.createElement('canvas');
      canvas.width = on.canvas.width;
      canvas.height = on.canvas.height;
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      ctx.drawImage(on.canvas, 0, 0);
      lay(ctx, screen, look);
      saveFile(`${on.name.replace(/[\\/:*?"<>|]+/g, '-')}-mockup.png`, await toPng(canvas), 'image/png');
    });

  if (!photo || !corners) {
    return (
      <>
        <Body>
          <DropZone accept="image/png,image/jpeg,image/webp" title={loading ? 'Opening the photo' : 'Drop a photo with a screen or a flat surface in it'} hint="Or select an image layer on the canvas" onFiles={open} />
          {loading && <Progress />}
        </Body>
        <Footer meta={frame ? `${frame.name} · ${frame.width} × ${frame.height}` : 'Select the frame to put on the photo.'}>
          <Button variant="primary" disabled>
            Place on photo
          </Button>
        </Footer>
      </>
    );
  }

  return (
    <>
      <div class="assets-pin">
        <PhotoStage photo={photo.canvas} levels={levels} light={photo.light} corners={corners} look={look} height={252} onCorners={setCorners} />
        {progress !== null && <Progress value={progress} />}
        <div class="assets-photobar">
          <Button size="s" icon="rotate" onClick={() => setCorners([corners[3], corners[0], corners[1], corners[2]])}>
            Turn frame
          </Button>
          <Button size="s" icon="undo" onClick={() => setCorners(firstCorners(photo.canvas.width / photo.canvas.height, frame ? frame.width / frame.height : 0.5))}>
            Reset corners
          </Button>
          <span class="k-grow" />
          {!editing && (
            <Button size="s" onClick={() => setPhoto(null)}>
              Other photo
            </Button>
          )}
        </div>
      </div>
      <Body>
        <div class="k-stack">
          <Segmented label="Frame" value={look.fill} options={FILLS} onChange={(fill) => patch({ fill })} />
          <Slider label="Corners" value={look.corner} min={0} max={50} suffix="%" onInput={(corner) => patch({ corner })} />
          <Segmented label="Blend" value={look.blend} options={BLENDS} onChange={(blend) => patch({ blend })} />
          <Slider label="Opacity" value={look.opacity} min={0} max={100} suffix="%" onInput={(opacity) => patch({ opacity })} />
          <Slider label="Match light" value={look.match} min={0} max={100} suffix="%" onInput={(match) => patch({ match })} />
          <Slider label="Blur" value={look.blur} min={0} max={100} suffix="%" onInput={(blur) => patch({ blur })} />
          {!editing && photo.layer && <Segmented label="Place as" value={output} options={OUTPUTS} onChange={setOutput} />}
        </div>
      </Body>
      <Footer meta={frame ? frame.name : 'Select the frame to put on the photo.'}>
        <Button disabled={!frame || progress !== null} onClick={save}>
          Save PNG
        </Button>
        <Button variant="primary" disabled={!frame || progress !== null} onClick={place}>
          {editing ? 'Update mockup' : 'Place on photo'}
        </Button>
      </Footer>
    </>
  );
}

function jpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The photo is too large to store.'))), 'image/jpeg', 0.93));
}
