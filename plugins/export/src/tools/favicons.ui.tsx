// Favicons, UI side: the icon on real browser tabs, then the files. The sandbox exports the layer at every icon
// size; the .ico, the padded icons, the manifest and the tags are made in this window.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Card, Chip, CodeBlock, ColorField, Empty, Field, Footer, IconButton, ListRow, Notice, Progress, PropertyRow, Row, SectionHeader, Slider, Thumb, copyText, useBoot, useStored, useToast, type FileEntry } from '@ofp/kit';
import { formatBytes, pluralize } from '@ofp/shared';
import { client } from '../client';
import { IconAt, TabStrips } from '../components/TabStrips';
import { APPLE_SIZE, EXPORT_SIZES, FILES, ICO_SIZES, MASKABLE_PADDING, MASKABLE_SIZE, checkSvg, insideSafeZone, isSquare, linkTags, maskableLayout, normalizeHex, webManifest, type FaviconOptions } from '../lib/favicon';
import { buildIco } from '../lib/ico';
import { fileBase } from '../lib/paths';
import { asBytes, bytesToText } from '../ui/bytes';
import { centreOnSquare, decode, encode } from '../ui/canvas';
import { useObjectUrl, useOnSelection } from '../ui/hooks';
import { tagsFor, toggled, type IconGroup } from '../ui/logic';
import { saveAll } from '../ui/zip';
import type { FaviconSource } from './favicons.main';

interface Options {
  name: string;
  shortName: string;
  themeColor: string;
  backgroundColor: string;
  /** Maskable icon padding, percent of the width on every side. */
  padding: number;
  path: string;
  /** Which icons to make. */
  groups: IconGroup[];
}

const GROUPS: ReadonlyArray<IconGroup> = ['ico', 'svg', 'apple', 'android'];
const GROUP_CHIP: Record<IconGroup, { label: string; title: string }> = {
  ico: { label: 'ICO 16\u201348', title: 'favicon.ico for browser tabs and bookmarks' },
  svg: { label: 'SVG', title: 'favicon.svg, sharp at any size in browsers that read it' },
  apple: { label: 'Apple 180', title: 'apple-touch-icon.png for the iPhone and iPad home screen' },
  android: { label: 'Android 192, 512', title: 'Icons for Android and installed web apps, with their manifest' },
};
const DEFAULTS: Options = { name: '', shortName: '', themeColor: '#FFFFFF', backgroundColor: '#FFFFFF', padding: MASKABLE_PADDING.initial, path: '/', groups: GROUPS.slice() };

interface Artwork {
  layerId: string;
  /** The layer at each size, square and transparent. */
  pngs: Record<number, Uint8Array>;
  /** The layer as SVG when it makes a clean icon. */
  svg: Uint8Array | null;
  /** Why there is no favicon.svg, or ''. */
  svgReason: string;
}

interface Padded {
  apple: Uint8Array;
  maskable: Uint8Array;
}

export function Favicons() {
  const toast = useToast();
  const boot = useBoot();
  const [options, setOptions] = useStored<Options>('favicons.settings', DEFAULTS);
  const [round, setRound] = useState(0);
  const { value: source, error } = useOnSelection<FaviconSource>(() => client.call('favicons.read'), { round });
  const [made, setArt] = useState<Artwork | null>(null);
  const [padded, setPadded] = useState<Padded | null>(null);
  const [progress, setProgress] = useState(0);
  const [problem, setProblem] = useState('');

  const layer = source ? source.layer : null;
  // Icons made from the layer selected before are not shown, or saved, under the name of the new one.
  const art = made && layer && made.layerId === layer.id ? made : null;
  const busy = progress > 0;
  const layerKey = layer ? `${layer.id}:${layer.width}:${layer.height}` : '';
  const patch = (next: Partial<Options>) => setOptions({ ...options, ...next });
  const background = normalizeHex(options.backgroundColor, '#FFFFFF');

  // Export the layer at every size. Runs again when another layer is selected or Refresh is pressed.
  useEffect(() => {
    if (!layer) {
      setArt(null);
      setProgress(0);
      return undefined;
    }
    let alive = true;
    setProblem('');
    setProgress(0.02);
    (async () => {
      const pngs: Record<number, Uint8Array> = {};
      let done = 0;
      await Promise.all(
        EXPORT_SIZES.map(async (size) => {
          const file = await client.call('favicons.export', { id: layer.id, size });
          const bytes = asBytes(file.bytes);
          // A layer that is not square comes back with one short side. Centre it on a clear square.
          pngs[size] = file.width === size && file.height === size ? bytes : await encode(centreOnSquare(await decode(bytes), size, size), 'png');
          done++;
          if (alive) setProgress(done / (EXPORT_SIZES.length + 1));
        }),
      );
      if (!alive) return;
      let svg: Uint8Array | null = null;
      let svgReason = '';
      try {
        const file = await client.call('favicons.svg', { id: layer.id });
        const bytes = asBytes(file.bytes);
        const check = checkSvg(bytesToText(bytes), layer.width, layer.height);
        if (check.ok) svg = bytes;
        else svgReason = check.reason;
      } catch (_err) {
        svgReason = 'Figma could not export this layer as SVG';
      }
      if (!alive) return;
      setArt({ layerId: layer.id, pngs, svg, svgReason });
      setProgress(0);
    })().catch((err: Error) => {
      if (!alive) return;
      setArt(null);
      setProgress(0);
      setProblem(err.message);
    });
    return () => {
      alive = false;
    };
  }, [layerKey, round]);

  // The Apple and maskable icons sit on the background colour, so they are drawn again when it or the padding changes.
  useEffect(() => {
    if (!art) {
      setPadded(null);
      return undefined;
    }
    let alive = true;
    (async () => {
      const inner = maskableLayout(MASKABLE_SIZE, options.padding).inner;
      const [apple, maskable] = await Promise.all([
        decode(art.pngs[APPLE_SIZE]).then((icon) => encode(centreOnSquare(icon, APPLE_SIZE, APPLE_SIZE, background), 'png')),
        decode(art.pngs[MASKABLE_SIZE]).then((icon) => encode(centreOnSquare(icon, MASKABLE_SIZE, inner, background), 'png')),
      ]);
      if (alive) setPadded({ apple, maskable });
    })().catch((err: Error) => alive && setProblem(err.message));
    return () => {
      alive = false;
    };
  }, [art, background, options.padding]);

  const hasSvg = !!(art && art.svg);
  const groups = options.groups.filter((g) => g !== 'svg' || hasSvg);
  const on = (group: IconGroup) => groups.indexOf(group) !== -1;
  const settings: FaviconOptions = {
    name: options.name.trim() || boot.fileName || 'App',
    shortName: options.shortName,
    themeColor: options.themeColor,
    backgroundColor: options.backgroundColor,
    path: options.path,
    svg: hasSvg,
  };
  const tags = tagsFor(linkTags(settings), groups);

  const files = useMemo<FileEntry[]>(() => {
    if (!art || !padded || groups.length === 0) return [];
    const out: FileEntry[] = [];
    if (on('ico')) out.push({ name: FILES.ico, data: buildIco(ICO_SIZES.map((size) => ({ size, png: art.pngs[size] }))) });
    if (on('svg') && art.svg) out.push({ name: FILES.svg, data: art.svg });
    if (on('apple')) out.push({ name: FILES.apple, data: padded.apple });
    if (on('android')) {
      out.push(
        { name: FILES.icon192, data: art.pngs[192] },
        { name: FILES.icon512, data: art.pngs[512] },
        { name: FILES.maskable, data: padded.maskable },
        { name: FILES.manifest, data: webManifest(settings) },
      );
    }
    out.push({ name: FILES.tags, data: `${tags}\n` });
    return out;
  }, [art, padded, tags, groups.join(','), settings.name, settings.shortName, settings.themeColor, settings.backgroundColor, settings.path]);
  const sourceUrl = useObjectUrl(art ? art.pngs[APPLE_SIZE] : null, 'image/png');

  const download = () => {
    if (files.length === 0) return;
    saveAll(`${fileBase(options.name, layer ? layer.name : '', 'site')}-favicons.zip`, files);
    toast(`Saved ${pluralize(files.length, 'file')}`);
  };

  const copyTags = () => {
    const ok = copyText(tags);
    toast(ok ? 'Tags copied' : 'The tags could not be copied. Select them and copy by hand.', !ok);
  };

  if (source && !layer) {
    return (
      <Body>
        <Empty icon="panel-top" title="Select your icon" hint="One square frame, component or group. Vector artwork also gets a favicon.svg." />
      </Body>
    );
  }

  const lengthOf = (data: Uint8Array | string) => (typeof data === 'string' ? new TextEncoder().encode(data).length : data.length);
  const total = files.reduce((sum, file) => sum + lengthOf(file.data), 0);
  const square = !layer || isSquare(layer.width, layer.height);

  return (
    <>
      <Body>
        <TabStrips pngs={art ? art.pngs : null} title={settings.name} />
        {busy && <Progress value={progress} />}
        {error && <Notice kind="warn">{error}</Notice>}
        {problem && <Notice kind="warn">{problem}</Notice>}
        {layer && (
          <Card>
            <Row
              compact
              lead={<Thumb src={sourceUrl} icon="image" size={32} contain />}
              title={layer.name}
              sub={`${Math.round(layer.width)} \u00d7 ${Math.round(layer.height)}${source && source.count > 1 ? `, the first of ${source.count} selected layers` : ''}`}
              trail={<IconButton icon="refresh" label="Export the layer again after changing it" disabled={busy} onClick={() => setRound(round + 1)} />}
            />
          </Card>
        )}
        {!square && layer && <Notice kind="warn">This layer is not square. It is centred on a square with empty space beside it, and no favicon.svg is made.</Notice>}
        {art && !art.svg && art.svgReason && square && <Notice>No favicon.svg in this set: {art.svgReason}.</Notice>}
        <div class="k-chips">
          {GROUPS.filter((g) => g !== 'svg' || !art || hasSvg).map((group) => (
            <Chip key={group} title={GROUP_CHIP[group].title} selected={options.groups.indexOf(group) !== -1} onClick={() => patch({ groups: toggled(options.groups, group, GROUPS) })}>
              {GROUP_CHIP[group].label}
            </Chip>
          ))}
        </div>
        <div class="export-group">
          <PropertyRow label="Home screen">
            <IconAt bytes={padded ? padded.apple : undefined} size={40} radius="22%" />
            <IconAt bytes={padded ? padded.maskable : undefined} size={40} radius="50%" />
            <IconAt bytes={padded ? padded.maskable : undefined} size={40} radius="32%" />
          </PropertyRow>
          <Slider label="Android padding" value={options.padding} min={MASKABLE_PADDING.min} max={MASKABLE_PADDING.max} suffix="%" onInput={(padding) => patch({ padding })} />
          {!insideSafeZone(options.padding) && <span class="export-hint is-wrap is-below">Some phones cut the corners of square artwork at this padding.</span>}
          <div class="k-stack">
            <ColorField label="Background" value={options.backgroundColor} onInput={(backgroundColor) => patch({ backgroundColor })} />
            <ColorField label="Theme colour" value={options.themeColor} onInput={(themeColor) => patch({ themeColor })} />
            <Field label="App name" value={options.name} placeholder={boot.fileName || 'App'} onInput={(name) => patch({ name })} />
            <Field label="Short name" value={options.shortName} placeholder="Up to 12 letters" onInput={(shortName) => patch({ shortName })} />
            <Field label="Path on site" value={options.path} mono placeholder="/" onInput={(path) => patch({ path })} />
          </div>
        </div>
        {files.length > 0 && (
          <>
            <div class="k-stack">
              <SectionHeader title="Paste into head" />
              <CodeBlock plain code={tags} />
            </div>
            <div>
              <SectionHeader title="Files" meta={files.length} />
              {files.map((file) => (
                <ListRow key={file.name} label={file.name} meta={formatBytes(lengthOf(file.data))} />
              ))}
            </div>
          </>
        )}
      </Body>
      <Footer meta={files.length > 0 ? formatBytes(total) : groups.length === 0 && art ? 'Pick a size' : ''}>
        <Button onClick={copyTags} disabled={busy || files.length === 0}>
          Copy tags
        </Button>
        <Button variant="primary" disabled={busy || files.length === 0} onClick={download}>
          {files.length === 0 ? 'Download' : `Download ${pluralize(files.length, 'file')}`}
        </Button>
      </Footer>
    </>
  );
}
