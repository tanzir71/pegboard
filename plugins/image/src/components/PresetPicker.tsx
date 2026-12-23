// Ready-made settings as pictures: one strip that scrolls sideways, filtered by group, or all of them as a grid.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon, IconButton } from '@ofp/kit';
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
  /** Takes a preset out for good. Only those that `removable` names have the button. */
  onRemove?: (preset: T) => void;
  removable?: (preset: T) => boolean;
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

  const { onRemove, removable } = props;
  const tile = (preset: T) => {
    const own = onRemove && removable && removable(preset);
    const body = (
      <PresetTile key={preset.id} label={preset.label} title={preset.note} selected={preset.id === props.value} onClick={() => props.onPick(preset)}>
        {props.picture(preset)}
      </PresetTile>
    );
    if (!own) return body;
    return (
      <span key={preset.id} class="image-preset-own">
        {body}
        <button type="button" class="image-preset-remove" aria-label={`Delete ${preset.label}`} title={`Delete ${preset.label}`} onClick={() => onRemove(preset)}>
          <Icon name="x" size={12} />
        </button>
      </span>
    );
  };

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

/** Finished thumbnails by what they show, oldest first. Enough for every look and effect of one picture. */
const drawn = new Map<string, HTMLCanvasElement>();
const MOST_DRAWN = 480;

function keep(key: string, canvas: HTMLCanvasElement): void {
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(canvas, 0, 0);
  drawn.set(key, copy);
  for (const old of drawn.keys()) {
    if (drawn.size <= MOST_DRAWN) break;
    drawn.delete(old);
  }
}

function recall(key: string, canvas: HTMLCanvasElement): boolean {
  const copy = drawn.get(key);
  if (!copy) return false;
  canvas.width = copy.width;
  canvas.height = copy.height;
  const ctx = canvas.getContext('2d');
  if (ctx) ctx.drawImage(copy, 0, 0);
  return true;
}

/**
 * A canvas filled in turn with the other thumbnails, once it scrolls into view. `watch` says when to draw it again.
 * With `cache`, `watch` names the picture for good: the finished one is kept and shown again at once.
 */
export function Thumb(props: { watch: string; cache?: boolean; draw: (canvas: HTMLCanvasElement) => void | Promise<void> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || (props.cache && recall(props.watch, canvas))) return;
    let alive = true;
    const start = () => {
      enqueue(async () => {
        if (!alive) return;
        await props.draw(canvas);
        if (props.cache) keep(props.watch, canvas);
      });
    };
    const watcher = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        watcher.disconnect();
        start();
      },
      { rootMargin: '120px' },
    );
    watcher.observe(canvas);
    return () => {
      alive = false;
      watcher.disconnect();
    };
  }, [props.watch]);
  return <canvas ref={ref} />;
}
