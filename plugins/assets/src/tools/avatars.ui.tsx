// Avatars, UI side: avatars drawn from names with DiceBear (offline), shown as a grid to pick from,
// then set as fills on the selected layers or inserted as a vector grid.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Cell, Cells, ColorField, Empty, Footer, IconButton, Notice, Progress, SectionHeader, Segmented, Slider, Stage, TextArea, TilePicker, Toggle, useStored, useToast, type Option, type TileOption } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { errorText, useTargets } from '../components/hooks';
import { svgToPng } from '../components/raster';
import { makeAvatar, toAvatarItem } from '../lib/avatar-art';
import { AVATAR_STYLES, DEFAULT_BACKGROUND, GROUP_LETTERS, MAX_SEEDS, backgroundColors, counterFont, parseSeeds, randomNames, rasterSize, seedsForLayers, stackLook, stackOf, styleCredit, styleInfo, type AvatarStyleId, type BackgroundMode } from '../lib/avatars';
import { hexOr } from '../lib/hex';
import { svgDataUri } from '../lib/svg';

type Source = 'list' | 'layers';
type Layout = 'grid' | 'group';

interface Prefs {
  style: AvatarStyleId;
  source: Source;
  size: number;
  background: BackgroundMode;
  color: string;
  round: boolean;
  layout: Layout;
  /** Avatars in a group before the counter. */
  most: number;
}

const DEFAULTS: Prefs = { style: 'lorelei', source: 'list', size: 48, background: 'auto', color: DEFAULT_BACKGROUND, round: true, layout: 'grid', most: 5 };
const LAYOUTS: ReadonlyArray<Option<Layout>> = [
  { value: 'grid', label: 'Grid' },
  { value: 'group', label: 'Overlapping group' },
];
const STARTER_NAMES = ['Amara Okafor', 'Jonas Lindqvist', 'Priya Nakamura', 'Mateo Garcia', 'Leila Haddad', 'Viktor Petrov', 'Hana Sato', 'Omar Yilmaz', 'Chloe Martin', 'Kofi Mensah', 'Ines Rossi', 'Felix Fischer', 'Sana Usman', 'Tomas Novak', 'Yara Castillo'].join('\n');
const SOURCES: ReadonlyArray<Option<Source>> = [
  { value: 'list', label: 'My list' },
  { value: 'layers', label: 'Layer names' },
];
const BACKGROUNDS: ReadonlyArray<Option<BackgroundMode>> = [
  { value: 'auto', label: 'From style' },
  { value: 'solid', label: 'One colour' },
  { value: 'none', label: 'None' },
];
const SIZES: ReadonlyArray<Option> = ['32', '48', '64', '96', '128'].map((v) => ({ value: v, label: v }));
const COLUMNS = 5;
const SHOWN_MAX = COLUMNS * 6;

export function Avatars() {
  const toast = useToast();
  const targets = useTargets('avatars.targets');
  const [saved, setPrefs] = useStored<Prefs>('avatars.options', DEFAULTS);
  const prefs = { ...DEFAULTS, ...saved };
  const [names, setNames] = useStored<string>('avatars.names', STARTER_NAMES);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const [report, setReport] = useState('');
  const patch = (next: Partial<Prefs>) => setPrefs({ ...prefs, ...next });

  useEffect(() => client.on<{ done: number; total: number }>('avatars.progress', (p) => setRun((prev) => (prev ? p : prev))), []);

  const layers = targets.layers;
  const fromLayers = prefs.source === 'layers';
  const seeds = useMemo(() => (fromLayers ? layers.map((l) => l.name).slice(0, MAX_SEEDS) : parseSeeds(names)), [fromLayers, names, layers]);
  const background = useMemo(() => backgroundColors(prefs.background, hexOr(prefs.color, DEFAULT_BACKGROUND)), [prefs.background, prefs.color]);
  const faces = useMemo(() => seeds.slice(0, SHOWN_MAX).map((seed) => svgDataUri(makeAvatar(prefs.style, seed, { background }).svg)), [seeds, prefs.style, background]);

  // One sample face per style, drawn from the first name, so the picker shows what each style does with it.
  const sampleSeed = seeds[0] || 'Pegboard';
  const styles: TileOption<AvatarStyleId>[] = useMemo(
    () =>
      AVATAR_STYLES.map((s) => ({
        value: s.id,
        label: s.label,
        preview: <img class={prefs.round ? 'assets-sample is-round' : 'assets-sample'} src={svgDataUri(makeAvatar(s.id, sampleSeed, { background }).svg)} alt="" />,
      })),
    [sampleSeed, background, prefs.round],
  );

  // Picks are positions in the list. They stop meaning anything when the list changes.
  useEffect(() => setPicked([]), [seeds.join('\n')]);
  const chosen = picked.filter((i) => i < seeds.length);
  const order = chosen.length > 0 ? chosen : seeds.map((_seed, i) => i);

  // With layer names, each avatar belongs to one layer, so picking avatars picks layers.
  // With a typed list, the picked names are dealt out over every selected layer in reading order.
  const jobs = useMemo(() => {
    if (fromLayers) return order.filter((i) => i < layers.length).map((i) => ({ layer: layers[i], seed: layers[i].name }));
    const dealt = seedsForLayers(order.map((i) => seeds[i]), layers.length);
    return layers.slice(0, dealt.length).map((layer, i) => ({ layer, seed: dealt[i] }));
  }, [fromLayers, order.join(','), layers, seeds]);

  const fill = async () => {
    if (run || jobs.length === 0) return;
    // One pixel size for the whole run: twice the largest layer, so every fill is sharp at 2x.
    const px = rasterSize(Math.max(...jobs.map((j) => Math.max(j.layer.width, j.layer.height))));
    setReport('');
    setRun({ done: 0, total: jobs.length });
    let filled = 0;
    const reasons: string[] = [];
    try {
      for (let i = 0; i < jobs.length; i++) {
        const art = makeAvatar(prefs.style, jobs[i].seed, { background, size: px });
        const bytes = await svgToPng(art.svg, px, px);
        const res = await client.call('avatars.fill', { id: jobs[i].layer.id, bytes, round: prefs.round });
        if (res.ok) filled++;
        else reasons.push(res.reason);
        setRun({ done: i + 1, total: jobs.length });
      }
      if (filled > 0) await client.call('avatars.commit');
      if (reasons.length > 0) setReport(`${pluralize(reasons.length, 'layer')} left as ${reasons.length === 1 ? 'it was' : 'they were'}. ${reasons[0]}`);
      toast(`Filled ${pluralize(filled, 'layer')}`, filled === 0);
    } catch (err) {
      toast(errorText(err), true);
    } finally {
      setRun(null);
    }
  };

  const group = stackOf(order.length, prefs.most);
  const drawn = prefs.layout === 'group' ? order.slice(0, group.shown) : order;

  const insertGrid = async () => {
    if (run || order.length === 0) return;
    setReport('');
    setRun({ done: 0, total: drawn.length });
    try {
      const items = drawn.map((i) => toAvatarItem(makeAvatar(prefs.style, seeds[i], { background })));
      const res = await client.call('avatars.insert', { items, size: prefs.size, round: prefs.round, title: styleInfo(prefs.style).title, stack: prefs.layout === 'group' ? { more: group.more } : undefined });
      if (res.failed > 0) setReport(`${pluralize(res.failed, 'avatar')} could not be drawn by Figma.`);
      toast(prefs.layout === 'group' ? `Inserted a group of ${order.length}` : `Inserted ${pluralize(res.placed, 'avatar')}`);
    } catch (err) {
      toast(errorText(err), true);
    } finally {
      setRun(null);
    }
  };

  const roll = () => {
    setNames(randomNames(Math.min(MAX_SEEDS, Math.max(COLUMNS * 3, layers.length)), Math.random).join('\n'));
    if (fromLayers) patch({ source: 'list' });
  };
  const toggle = (i: number) => setPicked(chosen.indexOf(i) !== -1 ? chosen.filter((p) => p !== i) : chosen.concat(i));
  const canFill = layers.length > 0;
  const count = order.length;

  return (
    <>
      <Body>
        <TilePicker value={prefs.style} options={styles} columns={AVATAR_STYLES.length} onChange={(style) => patch({ style })} />

        <div class="k-stack">
          <SectionHeader title={fromLayers ? 'From layer names' : 'From your names'} meta={chosen.length > 0 ? `${chosen.length} of ${seeds.length} picked` : seeds.length}>
            <IconButton icon="dice" label="Roll new names" size="s" onClick={roll} />
            <IconButton icon="edit" label={editing ? 'Hide the names' : 'Edit the names'} size="s" active={editing && !fromLayers} disabled={fromLayers} onClick={() => setEditing(!editing)} />
          </SectionHeader>
          {editing && !fromLayers && <TextArea value={names} rows={4} placeholder="One name per line" onInput={setNames} />}
          {faces.length > 0 ? (
            <Cells columns={COLUMNS}>
              {faces.map((uri, i) => (
                <Cell key={`${i}:${seeds[i]}`} selected={chosen.indexOf(i) !== -1} title={seeds[i]} onClick={() => toggle(i)}>
                  <img class={prefs.round ? 'assets-avatar is-round' : 'assets-avatar'} src={uri} alt="" />
                </Cell>
              ))}
            </Cells>
          ) : (
            <Empty
              icon="contact"
              title={fromLayers ? 'Select the layers to fill' : 'No names yet'}
              hint={fromLayers ? 'Each layer gets the avatar for its own layer name.' : 'Roll some names with the dice, or open the editor and type one per line.'}
            />
          )}
          {seeds.length > SHOWN_MAX && <span class="k-muted">And {seeds.length - SHOWN_MAX} more.</span>}
        </div>

        {run && <Progress value={run.total > 0 ? run.done / run.total : undefined} />}
        {report && <Notice kind="warn">{report}</Notice>}
        {targets.skipped > 0 && <span class="k-muted">{pluralize(targets.skipped, 'selected layer')} cannot take a fill (text, groups or lines) and will be left alone.</span>}

        <div class="k-stack">
          <Segmented label="Names" value={prefs.source} options={SOURCES} onChange={(source) => patch({ source })} />
          <Segmented label="Background" value={prefs.background} options={BACKGROUNDS} onChange={(bg) => patch({ background: bg })} />
          {prefs.background === 'solid' && <ColorField label="Colour" value={prefs.color} onInput={(color) => patch({ color })} />}
          <Segmented label="Insert as" value={prefs.layout} options={LAYOUTS} onChange={(layout) => patch({ layout })} />
          {prefs.layout === 'group' && (
            <>
              <Group
                faces={drawn.slice(0, SHOWN_MAX).map((i) => (prefs.style === 'initials' ? svgDataUri(makeAvatar('initials', seeds[i], { background, letters: GROUP_LETTERS }).svg) : faces[i]))}
                letters={prefs.style === 'initials'}
                more={group.more}
                round={prefs.round}
              />
              <Slider label="Show" value={prefs.most} min={2} max={12} onInput={(most) => patch({ most })} />
            </>
          )}
          <Segmented label="Insert size" value={String(prefs.size)} options={SIZES} onChange={(size) => patch({ size: Number(size) })} />
          <Toggle label="Round" checked={prefs.round} onChange={(round) => patch({ round })} />
        </div>

        <span class="k-muted">
          Drawn inside the plugin with DiceBear, nothing is sent anywhere. {styleCredit(prefs.style)}. Fills are PNG images. Inserted avatars are vector layers
          {prefs.style === 'initials' ? ', with the letters as Inter text' : ''}.
        </span>
      </Body>
      <Footer meta={canFill ? `${pluralize(layers.length, 'layer')} selected` : `${pluralize(count, 'avatar')} · ${styleInfo(prefs.style).label}`}>
        {canFill && (
          <Button disabled={!!run || count === 0} onClick={insertGrid}>
            {prefs.layout === 'group' ? 'Insert group' : `Insert ${count}`}
          </Button>
        )}
        {canFill ? (
          <Button variant="primary" disabled={!!run || jobs.length === 0} onClick={fill}>
            Fill {pluralize(jobs.length, 'layer')}
          </Button>
        ) : (
          <Button variant="primary" disabled={!!run || count === 0} onClick={insertGrid}>
            {prefs.layout === 'group' ? 'Insert group' : `Insert ${count}`}
          </Button>
        )}
      </Footer>
    </>
  );
}

/** The group as it will be inserted: overlapping, each with a white edge, and the counter at the end. */
function Group(props: { faces: ReadonlyArray<string | undefined>; letters: boolean; more: number; round: boolean }) {
  const count = `+${props.more}`;
  const step = 1 - stackLook(100, props.letters).overlap / 100;
  const size = Math.min(48, Math.floor(300 / (1 + (props.faces.length + (props.more > 0 ? 1 : 0) - 1) * step)));
  const look = stackLook(size, props.letters);
  const style = { width: `${size}px`, height: `${size}px`, marginLeft: `${-look.overlap}px`, borderRadius: props.round ? '50%' : '0', boxShadow: `0 0 0 ${look.ring}px white` };
  return (
    <Stage height={80}>
      <div class="assets-group" style={{ paddingLeft: `${look.overlap}px` }}>
        {props.faces.map((src, i) => (src ? <img key={i} src={src} alt="" style={style} /> : null))}
        {props.more > 0 && (
          <span style={{ ...style, fontSize: `${counterFont(size, count)}px` }}>
            {count}
          </span>
        )}
      </div>
    </Stage>
  );
}
