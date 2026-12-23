// Vision, UI side: the selected frame on a stage as each kind of colour vision sees it. The pixels are worked out here, in slices.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Body, Button, Empty, Footer, Notice, Progress, PropertyRow, Segmented, Stage, TilePicker, bytesToCanvas, canvasToBytes, useSelection, useStored, useToast, type Option, type TileOption } from '@ofp/kit';
import { pluralize, rgbToHex, type VisionType } from '@ofp/shared';
import { client } from '../client';
import { keyColours } from '../components/model';
import { Strip } from '../components/parts';
import { VISION_TYPES, simulateColor, simulatePixels, slices, visionInfo } from '../lib/vision';

type Mode = 'original' | VisionType;
type Placing = 'one' | 'all';

const MODES: ReadonlyArray<{ value: Mode; label: string }> = [{ value: 'original' as Mode, label: 'Normal' }].concat(VISION_TYPES.map((v) => ({ value: v.value as Mode, label: v.short })));
const PLACING: ReadonlyArray<Option<Placing>> = [
  { value: 'one', label: 'This view' },
  { value: 'all', label: 'All four' },
];

/** Pixels per slice. About a quarter of a 2048 px square, so the bar moves and the panel stays responsive. */
const SLICE = 1 << 20;

interface Loaded {
  id: string;
  name: string;
  width: number;
  height: number;
  reduced: boolean;
  image: ImageData;
}

interface Work {
  label: string;
  value: number;
}

/** Bytes arrive as a Uint8Array from Figma. The browser preview answers from JSON, where they are a plain list. */
function asBytes(value: Uint8Array | ArrayLike<number>): Uint8Array {
  return ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(Array.from(value));
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Simulate a whole image in slices. Resolves with null when `cancelled` says the result is no longer wanted. */
async function simulate(image: ImageData, type: VisionType, onProgress: (part: number) => void, cancelled: () => boolean): Promise<ImageData | null> {
  const out = new ImageData(image.width, image.height);
  const total = image.width * image.height;
  for (const [from, to] of slices(total, SLICE)) {
    if (cancelled()) return null;
    simulatePixels(image.data, out.data, type, from, to);
    onProgress(to / total);
    await nextFrame();
  }
  return cancelled() ? null : out;
}

export function Vision() {
  const toast = useToast();
  const sel = useSelection();
  const [mode, setMode] = useStored<Mode>('vision.mode', 'deuteranopia');
  const [placing, setPlacing] = useStored<Placing>('vision.placing', 'all');
  const [source, setSource] = useState<Loaded | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [locked, setLocked] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<Loaded | null>(null);
  const job = useRef(0);

  const read = (quiet: boolean) => {
    if (locked) return;
    setLocked(true);
    setWork({ label: 'Rendering the frame', value: 0 });
    client
      .call('vision.read', { id: null })
      .then(async (src) => {
        const decoded = await bytesToCanvas(asBytes(src.bytes));
        const ctx = decoded.getContext('2d');
        if (!ctx) throw new Error('Canvas is not available');
        setHint(null);
        setSource({ id: src.id, name: src.name, width: src.width, height: src.height, reduced: src.reduced, image: ctx.getImageData(0, 0, decoded.width, decoded.height) });
      })
      .catch((err: Error) => {
        setHint(err.message);
        if (!quiet) toast(err.message, true);
      })
      .then(() => {
        setLocked(false);
        setWork(null);
      });
  };

  // Try the current selection when the panel opens. A wrong selection is explained in the empty state, not shouted.
  useEffect(() => read(true), []);

  // Still empty: read the frame as soon as one is selected, without a click.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current && !source && sel.count === 1) read(true);
    opened.current = true;
  }, [sel]);

  // Draw the chosen view whenever the frame or the mode changes.
  useEffect(() => {
    const el = canvas.current;
    if (!el || !source) return;
    const mine = ++job.current;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    // A new frame shows as drawn until its simulation is ready. Between two views the old one stays, so nothing flashes.
    if (drawn.current !== source) {
      drawn.current = source;
      el.width = source.image.width;
      el.height = source.image.height;
      ctx.putImageData(source.image, 0, 0);
    }
    if (mode === 'original') {
      ctx.putImageData(source.image, 0, 0);
      setWork(null);
      return;
    }
    const label = `Simulating ${visionInfo(mode).name.toLowerCase()}`;
    setWork({ label, value: 0 });
    simulate(source.image, mode, (value) => job.current === mine && setWork({ label, value }), () => job.current !== mine).then((out) => {
      if (!out || job.current !== mine) return;
      ctx.putImageData(out, 0, 0);
      setWork(null);
    });
  }, [source, mode]);

  // Each tile previews the frame's own main colours as that kind of vision sees them.
  const palette = useMemo(() => (source ? keyColours(source.image.data, source.image.width, source.image.height, 6) : []), [source]);
  const tiles: Array<TileOption<Mode>> = MODES.map((m) => ({
    value: m.value,
    label: m.label,
    icon: m.value === 'original' ? 'eye' : 'eye-off',
    preview: palette.length > 0 ? <Strip colors={palette.map((c) => rgbToHex(m.value === 'original' ? c : simulateColor(c, m.value)))} /> : undefined,
  }));

  const types: VisionType[] = placing === 'all' ? VISION_TYPES.map((v) => v.value) : mode === 'original' ? [] : [mode];

  const place = async () => {
    if (!source || locked || types.length === 0) return;
    setLocked(true);
    try {
      const scratch = document.createElement('canvas');
      scratch.width = source.image.width;
      scratch.height = source.image.height;
      const ctx = scratch.getContext('2d');
      if (!ctx) throw new Error('Canvas is not available');
      const items: Array<{ label: string; bytes: Uint8Array }> = [];
      for (let i = 0; i < types.length; i++) {
        const info = visionInfo(types[i]);
        const label = `Preparing ${info.name.toLowerCase()}`;
        const out = await simulate(source.image, types[i], (part) => setWork({ label, value: (i + part) / types.length }), () => false);
        if (!out) continue;
        ctx.putImageData(out, 0, 0);
        items.push({ label: info.name, bytes: await canvasToBytes(scratch, 'image/png') });
      }
      setWork({ label: 'Placing on the canvas', value: 1 });
      const res = await client.call('vision.place', { id: source.id, items });
      toast(`Placed ${pluralize(res.placed, 'copy', 'copies')} beside ${source.name}`);
    } catch (err) {
      toast((err as Error).message, true);
    }
    setWork(null);
    setLocked(false);
  };

  if (!source && !locked) {
    return (
      <>
        <Body>
          <Empty icon="eye" title="Select a frame" hint={sel.count > 0 && hint ? hint : 'Select one frame to see it as colour-blind people do. It is rendered on this machine and never uploaded.'}>
            <Button size="s" onClick={() => read(false)}>
              Read selection
            </Button>
          </Empty>
        </Body>
        <Footer meta={sel.count === 1 ? sel.names[0] : 'Select one frame'} />
      </>
    );
  }

  const info = mode === 'original' ? null : visionInfo(mode);
  // As tall as the frame needs at full panel width, within limits, so a phone screen is not squeezed to a sliver.
  const height = source ? Math.round(Math.min(264, Math.max(140, (336 * source.height) / source.width))) : 210;

  return (
    <>
      <Body>
        {source ? (
          <Stage height={height}>
            <canvas class="audit-picture" ref={canvas} />
          </Stage>
        ) : (
          <Stage height={height} />
        )}
        <div class="audit-slot">{work && <Progress value={work.value} />}</div>
        <TilePicker value={mode} options={tiles} columns={5} onChange={setMode} />
        <span class="k-muted">{work && !source ? work.label : info ? `${info.name}. ${info.note}` : 'Normal vision. The frame as it was drawn, for comparison.'}</span>
        <PropertyRow label="Place">
          <div class="audit-fill">
            <Segmented value={placing} options={PLACING} onChange={setPlacing} />
          </div>
        </PropertyRow>
        <Notice>
          Each view simulates the complete form of that colour blindness. Milder forms see more than this. Use it to spot colours that merge, not as a pass or fail test.
          {source && source.reduced ? ' This frame is rendered below full size so neither side passes 2048 px. Copies placed on the canvas keep its size.' : ''}
        </Notice>
      </Body>
      <Footer meta={source ? source.name : sel.count === 1 ? sel.names[0] : 'Select one frame'}>
        <Button disabled={locked} onClick={() => read(false)}>
          Use selection
        </Button>
        <Button variant="primary" title={types.length === 0 ? 'Pick a simulation to place, or place all four' : undefined} disabled={locked || !source || types.length === 0} onClick={place}>
          {types.length > 0 ? `Place ${pluralize(types.length, 'copy', 'copies')}` : 'Place'}
        </Button>
      </Footer>
    </>
  );
}
