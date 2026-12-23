// Arrange, UI side: a drawing of the grid the layers will get, the layout as tiles, and one call that moves them.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Chips, Empty, Field, Footer, Notice, PropertyRow, Segmented, Slider, Stage, TilePicker, Toggle, useSelection, useStored, useToast, type Option, type TileOption } from '@ofp/kit';
import { client } from '../client';
import { LayoutGlyph, LayoutPlan } from '../components/LayoutPlan';
import { MiniField } from '../components/MiniField';
import { DEFAULT_ARRANGE, arrangeGroups, movedCount, sectionBox, type ArrangeGroup, type ArrangeOptions, type ArrangeSort } from '../lib/arrange';
import { countOf, dots } from '../lib/labels';
import type { ArrangeRead } from './arrange.main';

type Layout = 'grid' | 'row' | 'column' | 'custom';

interface Stored {
  layout: Layout;
  /** Used by the custom layout. */
  columns: number;
  gapX: number;
  gapY: number;
  sort: ArrangeSort;
  wrap: boolean;
  sectionName: string;
  group: ArrangeGroup;
}

const DEFAULTS: Stored = { layout: 'grid', columns: DEFAULT_ARRANGE.columns, gapX: DEFAULT_ARRANGE.gapX, gapY: DEFAULT_ARRANGE.gapY, sort: DEFAULT_ARRANGE.sort, wrap: false, sectionName: 'Arranged', group: 'none' };
const LAYOUTS: ReadonlyArray<TileOption<Layout>> = [
  {
    value: 'grid',
    label: 'Grid',
    preview: (
      <LayoutGlyph
        blocks={[
          [1, 1, 6, 6],
          [9, 1, 6, 6],
          [17, 1, 6, 6],
          [1, 9, 6, 6],
          [9, 9, 6, 6],
          [17, 9, 6, 6],
        ]}
      />
    ),
  },
  {
    value: 'row',
    label: 'Row',
    preview: (
      <LayoutGlyph
        blocks={[
          [1, 2, 4, 12],
          [7, 2, 4, 12],
          [13, 2, 4, 12],
          [19, 2, 4, 12],
        ]}
      />
    ),
  },
  {
    value: 'column',
    label: 'Column',
    preview: (
      <LayoutGlyph
        blocks={[
          [5, 0, 14, 4],
          [5, 6, 14, 4],
          [5, 12, 14, 4],
        ]}
      />
    ),
  },
  {
    value: 'custom',
    label: 'Custom',
    preview: (
      <LayoutGlyph
        blocks={[
          [2, 0, 9, 4],
          [13, 0, 9, 4],
          [2, 6, 9, 4],
          [13, 6, 9, 4],
          [2, 12, 9, 4],
          [13, 12, 9, 4],
        ]}
      />
    ),
  },
];
const SORTS: ReadonlyArray<Option<ArrangeSort>> = [
  { value: 'position', label: 'Place' },
  { value: 'name', label: 'Name' },
  { value: 'size', label: 'Size' },
  { value: 'flow', label: 'Flow' },
];
const GROUPS: ReadonlyArray<Option<ArrangeGroup>> = [
  { value: 'none', label: 'Together' },
  { value: 'prefix', label: 'Name' },
  { value: 'size', label: 'Size' },
];
const GAPS = ['40', '80', '100', '160', '240'];
/** Between two groups that are not in sections of their own. */
const GROUP_SPACE = 2;
const SECTION_PADDING = 80;
const MAX_COLUMNS = 12;

export function Arrange() {
  const sel = useSelection();
  const toast = useToast();
  const [stored, setStored] = useStored<Stored>('arrange.options', DEFAULTS);
  const options: Stored = { ...DEFAULTS, ...stored };
  const patch = (next: Partial<Stored>) => setStored({ ...options, ...next });
  const [read, setRead] = useState<ArrangeRead | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    client.call('arrange.read').then(
      (next) => alive && setRead(next),
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [sel]);

  const count = read ? read.items.length : 0;
  // A row is a grid with a column for every layer, a column is a grid of one.
  const grid: ArrangeOptions = {
    auto: options.layout === 'grid',
    columns: options.layout === 'row' ? Math.max(1, count) : options.layout === 'column' ? 1 : options.columns,
    gapX: options.gapX,
    gapY: options.gapY,
    sort: options.sort,
  };
  const wrap = options.wrap && !!read && !read.inSection;
  // Two sections need room for their padding, their titles and a gap. Without them a wider gap keeps groups apart.
  const space = wrap ? SECTION_PADDING * 2 + Math.max(options.gapY, 80) : options.gapY * GROUP_SPACE;
  const plan = useMemo(() => (read ? arrangeGroups(read.items, options.group, grid, space, read.flow) : null), [read, options.group, space, JSON.stringify(grid)]);
  const result = plan ? plan.all : null;
  const groups = plan ? plan.groups : [];
  const grouped = options.group !== 'none';
  const moving = read && result ? movedCount(read.items, result) : 0;
  const noun = read && read.source === 'page' ? 'frame' : 'layer';

  const apply = async () => {
    if (!result) return;
    setBusy(true);
    try {
      const done = await client.call('arrange.apply', {
        placements: result.placements.map((p) => ({ id: p.id, x: p.x, y: p.y })),
        sections: wrap ? groups.map((g) => ({ name: g.name || options.sectionName || 'Section', ...sectionBox(g.result, SECTION_PADDING), ids: g.result.placements.map((p) => p.id) })) : [],
      });
      toast(dots([`Arranged ${countOf(count - done.gone, noun)} in ${grouped ? countOf(groups.length, 'group') : countOf(result.columns, 'column')}`, done.sections > 0 && `wrapped in ${countOf(done.sections, 'section')}`, done.gone > 0 && `${done.gone} no longer exist`]));
      setRead(await client.call('arrange.read'));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  if (read && count === 0) {
    return (
      <Body>
        <Empty
          icon="frame"
          title="Nothing to arrange"
          hint={
            read.source === 'selection'
              ? 'The selected layers sit inside a frame. Select layers that are directly on the page or in a section, or select nothing to arrange every top-level frame.'
              : 'This page has no top-level frames. Add some, or select the layers to arrange.'
          }
        />
      </Body>
    );
  }

  return (
    <>
      <Body>
        <Stage height={152}>{result && count > 0 && <LayoutPlan result={result} width={296} height={120} />}</Stage>
        <TilePicker value={options.layout} options={LAYOUTS} onChange={(layout) => patch({ layout })} />
        <div>
          {options.layout === 'custom' && (
            <Slider label="Columns" value={Math.min(options.columns, Math.max(2, Math.min(count, MAX_COLUMNS)))} min={1} max={Math.max(2, Math.min(count, MAX_COLUMNS))} onInput={(columns) => patch({ columns: Math.round(columns) })} />
          )}
          <PropertyRow label="Gap">
            <MiniField icon="columns" hint="Space between columns, in pixels" width={88} value={options.gapX} min={0} max={10000} onInput={(gapX) => patch({ gapX: Math.round(gapX) })} />
            <MiniField icon="rows" hint="Space between rows, in pixels" width={88} value={options.gapY} min={0} max={10000} onInput={(gapY) => patch({ gapY: Math.round(gapY) })} />
          </PropertyRow>
          <PropertyRow label="">
            <Chips value={options.gapX === options.gapY ? String(options.gapX) : ''} options={GAPS.map((gap) => ({ value: gap, label: gap }))} onChange={(gap) => patch({ gapX: Number(gap), gapY: Number(gap) })} />
          </PropertyRow>
          <PropertyRow label="Order by">
            <div class="k-grow">
              <Segmented value={options.sort} options={SORTS} onChange={(sort) => patch({ sort })} />
            </div>
          </PropertyRow>
          <PropertyRow label="Group by">
            <div class="k-grow">
              <Segmented value={options.group} options={GROUPS} onChange={(group) => patch({ group })} />
            </div>
          </PropertyRow>
          {read && !read.inSection && <Toggle label={grouped ? 'A section per group' : 'Wrap in a section'} checked={options.wrap} onChange={(on) => patch({ wrap: on })} />}
          {wrap && !grouped && (
            <PropertyRow label="Section name">
              <div class="k-grow">
                <Field value={options.sectionName} placeholder="Arranged" onInput={(sectionName) => patch({ sectionName })} />
              </div>
            </PropertyRow>
          )}
        </div>
        {read && options.sort === 'flow' && read.flow.links.length === 0 && <Notice>No prototype links between these {noun}s, so they keep the order they have now.</Notice>}
        {read && read.source === 'page' && <Notice>Nothing is selected, so every top-level frame on this page is arranged.</Notice>}
        {read && read.leftOut > 0 && <Notice>{countOf(read.leftOut, 'selected layer')} left out: nested in a frame, or in a different section from the first.</Notice>}
        {read && read.lockedOrHidden > 0 && <Notice>{countOf(read.lockedOrHidden, 'frame')} left out: locked or hidden.</Notice>}
      </Body>
      <Footer meta={result ? dots([grouped ? countOf(groups.length, 'group') : `${countOf(result.columns, 'column')}, ${countOf(result.rows, 'row')}`, moving < count && `${moving} will move`]) : 'Reading the page'}>
        <Button variant="primary" disabled={busy || !result || count === 0 || (moving === 0 && !wrap)} onClick={apply}>
          Arrange {count > 0 ? countOf(count, noun) : ''}
        </Button>
      </Footer>
    </>
  );
}
