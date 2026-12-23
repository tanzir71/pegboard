// A list that only draws the rows in view, so ten thousand of them scroll like ten. Every row has the same height.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';

const SPARE = 6;

export function LongList<T>(props: { items: ReadonlyArray<T>; rowHeight: number; render: (item: T, index: number) => ComponentChildren }) {
  const { items, rowHeight } = props;
  const box = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<[number, number]>([0, 20]);

  // The panel body is what scrolls, so the rows in view follow from where the list sits inside it.
  useEffect(() => {
    const el = box.current;
    const scroller = el && (el.closest('.k-body') as HTMLElement | null);
    if (!el || !scroller) return;
    const measure = () => {
      const above = scroller.getBoundingClientRect().top - el.getBoundingClientRect().top;
      const first = Math.max(0, Math.floor(above / rowHeight) - SPARE);
      const last = Math.min(items.length, Math.ceil((above + scroller.clientHeight) / rowHeight) + SPARE);
      setRange((now) => (now[0] === first && now[1] === last ? now : [first, last]));
    };
    measure();
    scroller.addEventListener('scroll', measure, { passive: true });
    const watcher = new ResizeObserver(measure);
    watcher.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', measure);
      watcher.disconnect();
    };
  });

  const from = Math.min(range[0], items.length);
  const to = Math.max(from, Math.min(range[1], items.length));
  return (
    <div ref={box} style={{ height: `${items.length * rowHeight}px`, position: 'relative' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: `${from * rowHeight}px` }}>{items.slice(from, to).map((item, i) => props.render(item, from + i))}</div>
    </div>
  );
}
