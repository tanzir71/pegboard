// The generated code at work, in a frame that can run nothing, with the layer from Figma laid over it.
// Dragging the line shows more of one or the other.
import { useEffect, useRef, useState } from 'preact/hooks';
import { PREVIEW_BLEED } from '../lib/codegen';

/** A picture of the layer, and where it starts relative to the layer's own corner. */
export interface LayerPicture {
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Smaller than this and nothing can be read, so a tall page scrolls instead of shrinking further. */
const SMALLEST = 0.6;

export function CodeStage(props: { doc: string; width: number; height: number; picture: LayerPicture | null; maxHeight: number }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [room, setRoom] = useState(336);
  const [at, setAt] = useState(50);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => el.clientWidth > 0 && setRoom(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // The document cannot run scripts or reach the plugin: the sandbox is set before the document is.
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    el.setAttribute('sandbox', '');
    el.srcdoc = props.doc;
  }, [props.doc]);

  const width = Math.max(1, props.width);
  const height = Math.max(1, props.height);
  const across = Math.min(1, (room - 32) / width);
  const whole = Math.min(across, (props.maxHeight - 48) / height);
  const scale = whole >= Math.min(across, SMALLEST) ? whole : across;
  const b = PREVIEW_BLEED;
  const picture = props.picture;
  const size = { width: `${width * scale}px`, height: `${height * scale}px` };
  return (
    <div class="handoff-result">
      <div ref={box} class={"handoff-result-scroll"} style={{ maxHeight: `${props.maxHeight}px` }}>
        <div class="handoff-result-page" style={size}>
          <iframe ref={frame} title="The code as a page" tabIndex={-1} style={{ left: `${-b * scale}px`, top: `${-b * scale}px`, width: `${width + b * 2}px`, height: `${height + b * 2}px`, transform: `scale(${scale})` }} />
          {picture && (
            <>
              {/* The line cuts through the layer, so what a shadow adds on the left is always on show. */}
              <div class="handoff-result-cut" style={{ left: `${-b * scale}px`, top: `${-b * scale}px`, width: `${(b + (width * at) / 100) * scale}px`, height: `${(height + b * 2) * scale}px` }}>
                <img src={picture.src} alt="The layer in Figma" style={{ left: `${(picture.x + b) * scale}px`, top: `${(picture.y + b) * scale}px`, width: `${picture.width * scale}px`, height: `${picture.height * scale}px` }} />
              </div>
              <i style={{ left: `${at}%` }} />
              <input type="range" min={0} max={100} value={at} aria-label="Compare the layer with the code" onInput={(e) => setAt(Number((e.currentTarget as HTMLInputElement).value))} />
            </>
          )}
        </div>
      </div>
      {picture && (
        <>
          <span class={`handoff-result-tag${at < 12 ? ' is-off' : ''}`}>Layer</span>
          <span class={`handoff-result-tag is-end${at > 88 ? ' is-off' : ''}`}>Code</span>
        </>
      )}
    </div>
  );
}
