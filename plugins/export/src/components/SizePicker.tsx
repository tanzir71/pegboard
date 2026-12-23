// The list of sizes to tick, by site, with a search and sizes of one's own.
import { Body, Button, Empty, Footer, Icon, IconButton, NumberField, SearchField, Segmented, cx, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { useMemo, useState } from 'preact/hooks';
import { MOST, ownSize, sizesOf } from '../lib/resize';
import { SIZES, type Preset, type SizeKind } from '../lib/sizes';

const KINDS: ReadonlyArray<Option<SizeKind>> = [
  { value: 'social', label: 'Social' },
  { value: 'ads', label: 'Ads' },
  { value: 'stores', label: 'Stores' },
  { value: 'web', label: 'Other' },
];

/** A size as a small outline of its shape. */
export function Shape(props: { width: number; height: number; box?: number }) {
  const box = props.box ?? 16;
  const k = box / Math.max(props.width, props.height);
  return (
    <span class="export-outline" style={{ width: `${box}px`, height: `${box}px` }}>
      <span style={{ width: `${Math.max(3, Math.round(props.width * k))}px`, height: `${Math.max(3, Math.round(props.height * k))}px` }} />
    </span>
  );
}

const has = (size: Preset, words: ReadonlyArray<string>): boolean => {
  const text = `${size.group} ${size.label} ${size.width}x${size.height} ${size.width} × ${size.height}`.toLowerCase();
  return words.every((word) => text.indexOf(word) !== -1);
};

export function SizePicker(props: { value: ReadonlyArray<string>; onChange: (ids: string[]) => void; onClose: () => void }) {
  const { value, onChange } = props;
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SizeKind>('social');
  const [width, setWidth] = useState(1200);
  const [height, setHeight] = useState(800);
  const own = sizesOf(value).filter((s) => ownSize(s.id));
  const groups = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const out = new Map<string, Preset[]>();
    for (const size of SIZES) if (words.length > 0 ? has(size, words) : size.kind === kind) out.set(size.group, (out.get(size.group) || []).concat(size));
    return Array.from(out);
  }, [query, kind]);
  /** Own sizes lie under Other, and under a search that finds nothing. */
  const showOwn = query.trim() === '' ? kind === 'web' : groups.length === 0;
  const isOn = (id: string) => value.indexOf(id) !== -1;
  const set = (ids: ReadonlyArray<string>, on: boolean) => onChange(on ? value.concat(ids.filter((id) => !isOn(id))) : value.filter((id) => ids.indexOf(id) === -1));
  const row = (size: Preset) => (
    <label key={size.id} class={cx('k-check export-size')}>
      <input type="checkbox" checked={isOn(size.id)} onChange={(e) => set([size.id], (e.currentTarget as HTMLInputElement).checked)} />
      <span class="k-box">
        <Icon name="check" size={12} />
      </span>
      <Shape width={size.width} height={size.height} />
      <span class="k-grow k-clip">{size.label}</span>
      <span class="k-muted">
        {size.width} {'\u00d7'} {size.height}
      </span>
    </label>
  );
  const addOwn = () => {
    const id = `${Math.round(width)}x${Math.round(height)}`;
    if (ownSize(id)) set([id], true);
  };

  return (
    <>
      <div class="export-top">
        <SearchField value={query} onInput={setQuery} placeholder="Story, banner, 1200…" />
        {query.trim() === '' && <Segmented value={kind} options={KINDS} onChange={setKind} />}
      </div>
      <Body flush>
        {groups.map(([group, sizes]) => {
          const all = sizes.every((s) => isOn(s.id));
          return (
            <section key={group} class="export-sizes">
              <div class="k-line k-between">
                <h3>{group}</h3>
                <button type="button" class="k-link" onClick={() => set(sizes.map((s) => s.id), !all)}>
                  {all ? 'None' : 'All'}
                </button>
              </div>
              {sizes.map(row)}
            </section>
          );
        })}
        {groups.length === 0 && <Empty icon="search" title="No size like that" hint="Add it as your own size." />}
        {showOwn && (
          <section class="export-sizes">
            <h3>Own size</h3>
            {own.map(row)}
            <div class="export-own">
              <NumberField label="W" value={width} min={1} max={MOST} onInput={setWidth} />
              <NumberField label="H" value={height} min={1} max={MOST} onInput={setHeight} />
              <IconButton icon="plus" label="Add this size" onClick={addOwn} />
            </div>
          </section>
        )}
      </Body>
      <Footer meta={`${pluralize(sizesOf(value).length, 'size')} chosen`}>
        <Button disabled={value.length === 0} onClick={() => onChange([])}>
          Clear
        </Button>
        <Button variant="primary" onClick={props.onClose}>
          Done
        </Button>
      </Footer>
    </>
  );
}
