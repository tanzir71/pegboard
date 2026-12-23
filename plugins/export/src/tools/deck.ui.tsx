// PowerPoint to frames, UI side: the slides of a dropped file, which ones to bring over, and how wide they come out.
import { Body, Button, DropZone, Footer, Icon, IconButton, Notice, Progress, Select, cx, readBytes, useStored, useToast, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { SlideView } from '../components/SlideView';
import type { FoundFont } from '../lib/fonts';
import { readPptx, type OpenDeck } from '../lib/pptxread';
import { nextFrame } from '../ui/canvas';
import { useTask } from '../ui/hooks';
import { pictureUrl, placeSlides, readFonts, standIns, type PlacedDeck } from '../ui/jobs/deck';

/** Panel minus its padding, the gap and the padding of a tile. */
const tileWidth = (columns: number): number => Math.floor((336 - 8 * (columns - 1)) / columns) - 12;

const damaged = (pictures: number): string => `${pluralize(pictures, 'picture')} left out: ${pictures === 1 ? 'it is' : 'they are'} damaged.`;

interface Opened {
  name: string;
  deck: OpenDeck;
}

export function DeckImport() {
  const toast = useToast();
  const task = useTask();
  const { busy } = task.state;
  const [stored, setStored] = useStored<{ width: number }>('deck.settings', { width: 0 });
  const [file, setFile] = useState<Opened | null>(null);
  const [reading, setReading] = useState('');
  const [problem, setProblem] = useState('');
  const [out, setOut] = useState<ReadonlyArray<number>>([]);
  const [fonts, setFonts] = useState<Record<string, FoundFont>>({});
  const [done, setDone] = useState<PlacedDeck | null>(null);

  const open = async ([dropped]: File[]) => {
    setReading(dropped.name);
    setProblem('');
    setDone(null);
    try {
      const bytes = await readBytes(dropped);
      // Reading a large file takes a moment, so its name shows first.
      await nextFrame();
      const deck = readPptx(bytes);
      setFonts({});
      setOut(deck.slides.flatMap((s, i) => (s.hidden ? [i] : [])));
      setFile({ name: dropped.name, deck });
      readFonts(deck.slides).then(setFonts, () => undefined);
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setReading('');
    }
  };

  const deck = file && file.deck;
  const urls = useMemo(() => {
    const made = new Map<string, string>();
    return {
      of: (media: string) => {
        if (!made.has(media) && deck) made.set(media, pictureUrl(deck, media));
        return made.get(media) || '';
      },
      drop: () => made.forEach((url) => url && URL.revokeObjectURL(url)),
    };
  }, [deck]);
  useEffect(() => urls.drop, [urls]);

  const instead = useMemo(() => (deck ? standIns(deck.slides, fonts) : []), [deck, fonts]);
  const columns = deck && deck.slides.length > 8 ? 3 : 2;
  // The drawings only change with the file and its fonts, not with every click.
  const views = useMemo(() => {
    if (!deck) return [];
    const stands = Object.fromEntries(instead.map((s) => [s.family, s.use]));
    return deck.slides.map((slide, i) => <SlideView key={i} slide={slide} width={deck.width} height={deck.height} show={tileWidth(columns)} urls={urls.of} stands={stands} />);
  }, [deck, instead, urls]);

  if (!file || !deck) {
    return (
      <Body>
        <DropZone
          accept=".pptx,.pptm,.ppsx,.ppsm,.potx"
          title={reading ? `Reading ${reading}\u2026` : 'Drop a PowerPoint file, or click to choose one'}
          hint="Every slide becomes a frame with text, shapes and pictures you can edit. Google Slides and Keynote can save as PowerPoint too."
          onFiles={open}
        />
        {problem && <Notice kind="warn">{problem}</Notice>}
      </Body>
    );
  }

  const chosen = deck.slides.map((slide, i) => ({ slide, number: i + 1 })).filter((_, i) => out.indexOf(i) === -1);
  const own = Math.round(deck.width);
  const widths: Array<Option<string>> = [own, 1440, 1920]
    .filter((w, i, all) => all.indexOf(w) === i)
    .map((w) => ({ value: String(w === own ? 0 : w), label: `${w} \u00d7 ${Math.round((deck.height * w) / deck.width)}${w === own ? ', as in the file' : ''}` }));
  const width = stored.width && stored.width !== own ? stored.width : own;

  const place = async () => {
    if (busy || chosen.length === 0) return;
    setDone(null);
    try {
      const result = await placeSlides({ deck, slides: chosen, width, steps: task });
      if (result.placed === 0 && result.failed.length > 0) toast(result.failed[0], true);
      else if (result.placed > 0) toast(`${pluralize(result.placed, 'slide')} on the canvas.${result.unread > 0 ? ` ${damaged(result.unread)}` : ''}`, result.unread > 0);
      setDone(result);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      task.finish();
    }
  };

  const notes = [
    ...(instead.length > 0 ? [`${instead.length === 1 ? 'One font is' : `${instead.length} fonts are`} not available in Figma here. ${instead.map((s) => `${s.family} becomes ${s.use}`).join(', ')}.`] : []),
    ...deck.notes,
  ];
  let number = 0;

  return (
    <>
      <div class="export-top">
        <div class="k-line">
          <Icon name="file" size={16} />
          <span class="k-grow k-clip" title={file.name}>
            {file.name}
          </span>
          <span class="k-muted">{pluralize(deck.slides.length, 'slide')}</span>
          <IconButton icon="x" label="Close this file" disabled={busy} onClick={() => setFile(null)} />
        </div>
      </div>
      <Body>
        {done && (done.failed.length > 0 || done.unread > 0) && (
          <Notice kind="warn">
            {pluralize(done.placed, 'slide')} placed.
            {done.unread > 0 && ` ${damaged(done.unread)}`}
            {done.failed.length > 0 && (
              <ul class="export-failed">
                {done.failed.slice(0, 6).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
          </Notice>
        )}
        {notes.length > 0 && <Notice>{notes.join(' ')}</Notice>}
        <div class="export-sorter" style={{ '--cols': String(columns), '--shape': String(deck.width / deck.height) }}>
          {views.map((view, i) => {
            const left = out.indexOf(i) !== -1;
            number += left ? 0 : 1;
            const { name, hidden } = deck.slides[i];
            return (
              <button
                key={i}
                type="button"
                role="checkbox"
                aria-checked={!left}
                aria-label={`${name}, slide ${i + 1}`}
                class={cx('export-tile is-slide', left && 'is-out')}
                title={`${name}\n${left ? `${hidden ? 'Hidden in the file.' : 'Left out.'} Click to bring it along.` : 'Click to leave it out.'}`}
                disabled={busy}
                onClick={() => setOut(left ? out.filter((x) => x !== i) : out.concat(i))}
              >
                <span class="export-tile-box">
                  <span class="export-tile-sheet">{view}</span>
                </span>
                <span class="export-tile-name">
                  <span class="export-tile-number">{left ? <Icon name="eye-off" size={12} /> : i + 1}</span>
                  <span class="k-clip">{name}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Body>
      <div class="export-dock">{busy ? <Progress value={task.progress} /> : <Select label="Slide size" value={String(width === own ? 0 : width)} options={widths} onChange={(w) => setStored({ width: Number(w) })} />}</div>
      <Footer meta={busy ? `${Math.min(task.state.done + 1, task.state.total)} of ${task.state.total}` : ''}>
        {busy && <Button onClick={task.stop}>Stop</Button>}
        <Button variant="primary" disabled={busy || chosen.length === 0} onClick={place}>
          {chosen.length === 0 ? 'Place slides' : `Place ${pluralize(chosen.length, 'slide')}`}
        </Button>
      </Footer>
    </>
  );
}
