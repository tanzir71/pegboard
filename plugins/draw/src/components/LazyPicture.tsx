// A small drawing that is made when it comes into view and kept after that, for long grids of thumbnails.
import { useEffect, useRef, useState } from 'preact/hooks';
import { svgUri } from '../lib/patterns';

const drawn = new Map<string, string>();

export function LazyPicture(props: { id: string; draw: () => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState(drawn.get(props.id) ?? '');
  useEffect(() => {
    const box = ref.current;
    if (src || !box) return;
    const watch = new IntersectionObserver(
      (seen) => {
        if (!seen.some((s) => s.isIntersecting)) return;
        watch.disconnect();
        const uri = svgUri(props.draw());
        drawn.set(props.id, uri);
        setSrc(uri);
      },
      { rootMargin: '160px' },
    );
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  return <span ref={ref}>{src && <img src={src} alt="" draggable={false} />}</span>;
}
