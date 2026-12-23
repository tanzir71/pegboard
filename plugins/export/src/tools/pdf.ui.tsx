// PDF, UI side: the pages in order, then one file built from them with pdf-lib in this window.
import { useState } from 'preact/hooks';
import { Body, Button, Empty, Field, Footer, Notice, Progress, PropertyRow, Segmented, Select, Slider, saveFile, useStored, useToast, type Option } from '@ofp/kit';
import { formatBytes, pluralize } from '@ofp/shared';
import { client } from '../client';
import { PageList } from '../components/PageList';
import type { PageOrder } from '../lib/order';
import { pdfFileName, startPdf, type PdfMode } from '../lib/pdf';
import type { LayerInfo, LayerList } from '../lib/types';
import { asBytes } from '../ui/bytes';
import { decode, encode, nextFrame, onWhite } from '../ui/canvas';
import { useOnSelection, usePageOrder, useTask } from '../ui/hooks';

interface Options {
  mode: PdfMode;
  /** JPEG quality in compact mode, 1 to 100. */
  quality: number;
  /** Pixels per point in compact mode, as text. */
  resolution: string;
  order: PageOrder;
  title: string;
  author: string;
}

const DEFAULTS: Options = { mode: 'vector', quality: 80, resolution: '2', order: 'canvas', title: '', author: '' };
const NO_LAYERS: LayerInfo[] = [];

const MODES: ReadonlyArray<Option<PdfMode>> = [
  { value: 'vector', label: 'Vector' },
  { value: 'compact', label: 'Compact' },
];
const RESOLUTIONS: ReadonlyArray<Option> = [
  { value: '1', label: '1x, 72 dpi' },
  { value: '1.5', label: '1.5x, 108 dpi' },
  { value: '2', label: '2x, 144 dpi' },
  { value: '3', label: '3x, 216 dpi' },
];

/** What the last build produced. It describes the panel only while `signature` still matches it. */
interface Built {
  signature: string;
  size: number;
  failed: string[];
}

export function Pdf() {
  const toast = useToast();
  const [options, setOptions] = useStored<Options>('pdf.settings', DEFAULTS);
  const { value: list, error } = useOnSelection<LayerList>(() => client.call('pdf.list'));
  const [built, setBuilt] = useState<Built | null>(null);
  const task = useTask();

  const patch = (next: Partial<Options>) => setOptions({ ...options, ...next });
  const { pages, own, move, reset } = usePageOrder(list ? list.layers : NO_LAYERS, options.order);
  const signature = JSON.stringify([options, pages.map((p) => [p.id, p.width, p.height])]);
  const fresh = built && built.signature === signature ? built : null;
  const busy = task.state.busy;

  const build = async (save: boolean) => {
    if (busy || pages.length === 0) return;
    const failed: string[] = [];
    task.start(pages.length);
    try {
      const pdf = await startPdf({ title: options.title, author: options.author });
      const scale = parseFloat(options.resolution) || 1;
      for (let i = 0; i < pages.length; i++) {
        if (task.stopped()) break;
        const page = pages[i];
        task.step(i, page.name);
        try {
          if (options.mode === 'vector') {
            const file = await client.call('pdf.export', { id: page.id, format: 'PDF', scale: 1 });
            await pdf.add({ kind: 'pdf', bytes: asBytes(file.bytes) });
          } else {
            const file = await client.call('pdf.export', { id: page.id, format: 'PNG', scale });
            await nextFrame();
            const jpg = await encode(onWhite(await decode(asBytes(file.bytes))), 'jpg', options.quality / 100);
            // One px of the frame is one point on the page, whatever resolution the picture has.
            await pdf.add({ kind: 'jpg', bytes: jpg, width: page.width, height: page.height });
          }
        } catch (err) {
          failed.push(`${page.name}: ${(err as Error).message}`);
        }
      }
      if (task.stopped()) return;
      if (pdf.pageCount() === 0) {
        setBuilt(null);
        toast(failed[0] || 'No page could be exported.', true);
        return;
      }
      const bytes = await pdf.finish();
      setBuilt({ signature, size: bytes.length, failed });
      if (save) {
        const name = pdfFileName(options.title, pages[0].name);
        saveFile(name, bytes, 'application/pdf');
        toast(`Saved ${name}, ${formatBytes(bytes.length)}`);
      }
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      task.finish();
    }
  };

  if (list && pages.length === 0) {
    return (
      <Body>
        <Empty icon="file-down" title="Select frames to make pages" hint="Each selected frame becomes one page, at the frame's own size." />
        {list.skipped > 0 && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
      </Body>
    );
  }

  const name = pages.length > 0 ? pdfFileName(options.title, pages[0].name) : '';
  const meta = busy ? `Page ${task.state.done + 1} of ${task.state.total} · ${task.state.label}` : fresh ? `${formatBytes(fresh.size)} in total` : name;

  return (
    <>
      <Body>
        <Segmented value={options.mode} options={MODES} onChange={(mode) => patch({ mode })} />
        <div class="export-group">
          {options.mode === 'compact' ? (
            <>
              <Slider label="Quality" value={options.quality} min={30} max={100} onInput={(quality) => patch({ quality })} />
              <PropertyRow label="Resolution">
                <div class="k-grow">
                  <Select hint="Resolution of the page pictures" value={options.resolution} options={RESOLUTIONS} onChange={(resolution) => patch({ resolution })} />
                </div>
              </PropertyRow>
            </>
          ) : (
            <span class="export-hint is-wrap">Sharp at any zoom, and text can be selected.</span>
          )}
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
        {fresh && fresh.failed.length > 0 && (
          <Notice kind="warn">
            {pluralize(fresh.failed.length, 'frame')} could not be exported and {fresh.failed.length === 1 ? 'is' : 'are'} not in the file. {fresh.failed[0]}
          </Notice>
        )}
        <PageList
          pages={pages}
          noun="page"
          order={options.order}
          own={own}
          onOrder={(order) => {
            reset();
            patch({ order });
          }}
          onMove={move}
          locked={busy}
        />
        {list && list.skipped > 0 && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
        <span class="export-hint is-wrap">
          {options.mode === 'compact' ? 'Compact turns every page into one picture, so its text cannot be selected.' : 'Pages full of pictures or effects make a large file. Compact makes those smaller.'}
        </span>
        <span class="export-hint is-wrap">Colours are RGB. Figma has no CMYK export for plugins, so this is not a press-ready file.</span>
      </Body>
      <Footer meta={meta}>
        {busy ? (
          <Button onClick={task.stop}>Stop</Button>
        ) : (
          <Button title="Build the file without saving it, to see how large it gets" disabled={pages.length === 0} onClick={() => build(false)}>
            Check size
          </Button>
        )}
        <Button variant="primary" disabled={busy || pages.length === 0} onClick={() => build(true)}>
          {pages.length === 0 ? 'Export' : `Export ${pluralize(pages.length, 'page')}`}
        </Button>
      </Footer>
    </>
  );
}
