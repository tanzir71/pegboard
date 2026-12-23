// Ready-made settings as pictures: one strip that scrolls sideways, filtered by group, or all of them as a grid.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { IconButton } from '@ofp/kit';
import { groupsOf, type Preset } from '../presets/preset';
import { enqueue } from './queue';

export function PresetPicker<T extends Preset>(props: {
  /** What these are, in the plural: "looks", "textures". */
  noun: string;
  presets: ReadonlyArray<T>;
  /** The id in use, or '' once a setting was changed by hand. */
  value: string;
  picture: (preset: T) => ComponentChildren;
  onPick: (preset: T) => void;
  /** Tiles that stand before the presets, such as a random one. Shown while no group is picked. */
  children?: ComponentChildren;
}) {
  const [group, setGroup] = useState('');
  const [open, setOpen] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const groups = groupsOf(props.presets);
  const shown = group ? props.presets.filter((p) => p.group === group) : props.presets;

  // Keep the one in use in sight, without moving the panel itself.
  useEffect(() => {
    const box = strip.current;
    const tile = box && box.querySelector<HTMLElement>('.is-selected');
    if (box && tile && !open) box.scrollLeft = tile.offsetLeft - (box.clientWidth - tile.offsetWidth) / 2;
  }, [props.value, group, open]);

  const tile = (preset: T) => (
    <PresetTile key={preset.id} label={preset.label} title={preset.note} selected={preset.id === props.value} onClick={() => props.onPick(preset)}>
      {props.picture(preset)}
    </PresetTile>
  );

  return (
    <div class="image-presets">
      <div class="image-presets-bar">
        <div class="image-presets-groups" role="tablist" aria-label={`Kinds of ${props.noun}`}>
          {[''].concat(groups).map((name) => (
            <button key={name} type="button" role="tab" aria-selected={name === group} class={name === group ? 'is-selected' : undefined} onClick={() => setGroup(name)}>
              {name || `All ${props.presets.filter((p) => p.id !== 'none').length}`}
            </button>
          ))}
        </div>
        <IconButton size="s" icon={open ? 'chevron-up' : 'grid'} label={open ? 'Show one row' : `Show all ${props.noun}`} active={open} onClick={() => setOpen(!open)} />
      </div>
      {open && !group ? (
        <>
          {props.children && <div class="image-presets-grid">{props.children}</div>}
          {groups.map((name) => (
            <div key={name}>
              <div class="image-presets-head">{name}</div>
              <div class="image-presets-grid">{props.presets.filter((p) => p.group === name).map(tile)}</div>
            </div>
          ))}
        </>
      ) : (
        <div ref={strip} class={open ? 'image-presets-grid' : 'image-presets-strip'}>
          {!group && props.children}
          {shown.map(tile)}
        </div>
      )}
    </div>
  );
}

export function PresetTile(props: { label: string; title?: string; selected?: boolean; onClick: () => void; children?: ComponentChildren }) {
  return (
    <button type="button" class={props.selected ? 'image-preset is-selected' : 'image-preset'} aria-pressed={props.selected === true} title={props.title} onClick={props.onClick}>
      <span class="image-preset-picture">{props.children}</span>
      <span class="image-preset-label">{props.label}</span>
    </button>
  );
}

/** A canvas filled in turn with the other thumbnails. `watch` says when to draw it again. */
export function Thumb(props: { watch: string; draw: (canvas: HTMLCanvasElement) => void | Promise<void> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    enqueue(() => (alive && ref.current ? props.draw(ref.current) : undefined));
    return () => {
      alive = false;
    };
  }, [props.watch]);
  return <canvas ref={ref} />;
}
