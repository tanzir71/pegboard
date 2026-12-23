// Slides, UI side: the slides in order, then the .pptx package written in this window.
import { useEffect, useState } from 'preact/hooks';
import { Badge, Body, Button, Empty, Field, Footer, Notice, Progress, PropertyRow, Segmented, saveFile, useStored, useToast, type Option } from '@ofp/kit';
import { formatBytes, pluralize } from '@ofp/shared';
import { client } from '../client';
import { PageList } from '../components/PageList';
import type { PageOrder } from '../lib/order';
import { buildPptx, otherShapes, pptxFileName, type DeckSlide } from '../lib/pptx';
import { asBytes } from '../ui/bytes';
import { nextFrame } from '../ui/canvas';
import { useOnSelection, usePageOrder, useTask } from '../ui/hooks';
import type { SlideLayer, SlideList } from './slides.main';

type Mode = 'image' | 'text';

interface Options {
  mode: Mode;
  order: PageOrder;
  title: string;
  author: string;
}

const DEFAULTS: Options = { mode: 'image', order: 'canvas', title: '', author: '' };
const NO_LAYERS: SlideLayer[] = [];
const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
/** Pictures are exported at twice the frame size so they stay sharp on a projector. */
const PICTURE_SCALE = 2;

const MODES: ReadonlyArray<Option<Mode>> = [
  { value: 'image', label: 'Pictures' },
  { value: 'text', label: 'Editable text' },
];

interface Result {
  slides: number;
  textBoxes: number;
  keptAsPixels: number;
  failed: string[];
}

export function Slides() {
  const toast = useToast();
  const [options, setOptions] = useStored<Options>('slides.settings', DEFAULTS);
  const { value: list, error } = useOnSelection<SlideList>(() => client.call('slides.list'));
  const [result, setResult] = useState<Result | null>(null);
  const task = useTask();

  const patch = (next: Partial<Options>) => setOptions({ ...options, ...next });
  const { pages: frames, own, move, reset } = usePageOrder(list ? list.layers : NO_LAYERS, options.order);
  // The note about the last file goes when the slides or the mode change.
  useEffect(() => setResult(null), [list, options.mode]);
  const odd = otherShapes(frames);
  const busy = task.state.busy;

  const run = async () => {
    if (busy || frames.length === 0) return;
    const slides: DeckSlide[] = [];
    const failed: string[] = [];
    let textBoxes = 0;
    let keptAsPixels = 0;
    task.start(frames.length);
    setResult(null);
    try {
      for (let i = 0; i < frames.length; i++) {
        if (task.stopped()) break;
        const frame = frames[i];
        task.step(i, frame.name);
        try {
          const slide = await client.call('slides.export', { id: frame.id, mode: options.mode, scale: PICTURE_SCALE });
          slides.push({ name: frame.name, width: slide.frameWidth, height: slide.frameHeight, image: asBytes(slide.bytes), texts: slide.texts });
          textBoxes += slide.texts.length;
          keptAsPixels += slide.keptAsPixels;
        } catch (err) {
          failed.push(`${frame.name}: ${(err as Error).message}`);
        }
      }
      if (task.stopped()) return;
      if (slides.length === 0) {
        toast(failed[0] || 'No frame could be exported.', true);
        return;
      }
      await nextFrame();
      const bytes = buildPptx({ title: options.title.trim() || slides[0].name, author: options.author.trim(), slides });
      const name = pptxFileName(options.title, slides[0].name);
      saveFile(name, bytes, PPTX_MIME);
      setResult({ slides: slides.length, textBoxes, keptAsPixels, failed });
      toast(`Saved ${name}, ${formatBytes(bytes.length)}`);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      task.finish();
    }
  };

  if (list && frames.length === 0) {
    return (
      <Body>
        <Empty icon="slides" title="Select frames to make slides" hint="Each selected frame becomes one slide. The slide size follows the first frame." />
        {list.skipped > 0 && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
      </Body>
    );
  }

  const first = frames[0];
  const name = first ? pptxFileName(options.title, first.name) : '';
  const meta = busy ? `Slide ${task.state.done + 1} of ${task.state.total} · ${task.state.label}` : name;

  return (
    <>
      <Body>
        <Segmented value={options.mode} options={MODES} onChange={(mode) => patch({ mode })} />
        <div class="export-group">
          <span class="export-hint is-wrap">
            {options.mode === 'image'
              ? 'Each slide is one picture, exactly like its frame.'
              : 'Text can be edited. Everything else is one picture behind it.'}
          </span>
          <PropertyRow label="Title, author">
            <div class="k-grow">
              <Field value={options.title} placeholder="Title" onInput={(title) => patch({ title })} />
            </div>
            <div class="k-grow">
              <Field value={options.author} placeholder="Author" onInput={(author) => patch({ author })} />
            </div>
          </PropertyRow>
        </div>
        {busy && <Progress value={task.progress} />}
        {error && <Notice kind="warn">{error}</Notice>}
        {result && result.textBoxes + result.keptAsPixels + result.failed.length > 0 && (
          <Notice kind={result.failed.length > 0 ? 'warn' : 'info'}>
            Saved {pluralize(result.slides, 'slide')}
            {result.textBoxes > 0 ? ` with ${pluralize(result.textBoxes, 'text box', 'text boxes')}` : ''}.
            {result.keptAsPixels > 0 ? ` ${pluralize(result.keptAsPixels, 'text layer')} stayed in the picture.` : ''}
            {result.failed.length > 0 ? ` ${pluralize(result.failed.length, 'frame')} could not be exported. ${result.failed[0]}` : ''}
          </Notice>
        )}
        <PageList
          pages={frames}
          noun="slide"
          order={options.order}
          own={own}
          onOrder={(order) => {
            reset();
            patch({ order });
          }}
          onMove={move}
          note={options.mode === 'text' ? (frame) => (frame.texts > 0 ? pluralize(frame.texts, 'text layer') : 'no text') : undefined}
          trail={(frame) => first && otherShapes([first, frame]) > 0 && <Badge kind="warn">Other shape</Badge>}
          locked={busy}
        />
        {odd > 0 && <Notice kind="warn">{pluralize(odd, 'frame')} {odd === 1 ? 'has' : 'have'} another shape than the first. They are centred on the slide with empty space beside them.</Notice>}
        {list && list.skipped > 0 && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
        {options.mode === 'text' && (
          <span class="export-hint is-wrap">
            PowerPoint and Keynote use the fonts on the machine that opens the file, so lines can break in other places than in Figma. Text with a gradient or picture fill, and mirrored text, stays in the picture.
            While a frame is exported its text layers are made transparent for a moment and then put back.
          </span>
        )}
      </Body>
      <Footer meta={meta}>
        {busy && <Button onClick={task.stop}>Stop</Button>}
        <Button variant="primary" disabled={busy || frames.length === 0} onClick={run}>
          {frames.length === 0 ? 'Export' : `Export ${pluralize(frames.length, 'slide')}`}
        </Button>
      </Footer>
    </>
  );
}
