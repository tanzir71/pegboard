// The start screen: the selected image as each tool would leave it. Five results tell the tools apart faster than a list.
import { useEffect, useRef } from 'preact/hooks';
import { Body, Empty, Footer, type ToolDef } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { applyStack } from '../lib/filters';
import { renderMesh, softnessToPower } from '../lib/mesh';
import { meshFromImage } from '../lib/mesh-image';
import { DEFAULT_NOISE, renderNoise, tileOptions } from '../lib/noise';
import { buildShadows, cssShadows } from '../lib/shadows';
import { traceRaster } from '../lib/trace';
import { LOOKS, buildLook } from '../presets/filters';
import { MESH_PRESETS } from '../presets/mesh';
import { NOISE_PRESETS } from '../presets/noise';
import { SHADOW_PRESETS } from '../presets/shadows';
import { TRACE_PRESETS } from '../presets/trace';
import { cover, drawSvg, paint, pixelsAt, toBlend } from './canvas';
import { enqueue } from './queue';
import { useShown } from './sample';

/** How many ready-made settings each tool holds, in its own words. */
const COUNTS: Record<string, string> = {
  trace: `${TRACE_PRESETS.length} styles`,
  filters: `${LOOKS.length - 1} looks`,
  noise: `${NOISE_PRESETS.length} textures`,
  mesh: `${MESH_PRESETS.length} gradients`,
  shadows: `${SHADOW_PRESETS.length} shadows`,
};
/** The looks shown side by side on the Filters tile, left to right. */
const BANDS = ['warm', 'mono', 'duotone', 'halftone'];
const find = <T extends { id: string }>(list: ReadonlyArray<T>, id: string): T => list.filter((item) => item.id === id)[0] || list[0];

type Draw = (canvas: HTMLCanvasElement, source: HTMLCanvasElement) => void | Promise<void>;

const DRAW: Record<string, Draw> = {
  async trace(canvas, source) {
    cover(canvas, source);
    const small = pixelsAt(canvas, 260);
    await drawSvg(canvas, traceRaster(small, find(TRACE_PRESETS, 'poster').settings, 0.4).svg, canvas.width / 2);
  },
  filters(canvas, source) {
    const ctx = cover(canvas, source);
    if (!ctx) return;
    const { width, height } = canvas;
    const pixels = ctx.getImageData(0, 0, width, height);
    const band = Math.ceil(width / (BANDS.length + 1));
    BANDS.forEach((id, i) => {
      const done = new ImageData(new Uint8ClampedArray(applyStack(pixels.data, width, height, buildLook(find(LOOKS, id)), 0.8)), width, height);
      ctx.putImageData(done, 0, 0, band * (i + 1), 0, band, height);
    });
  },
  noise(canvas, source) {
    const ctx = cover(canvas, source);
    if (!ctx) return;
    const settings = { ...DEFAULT_NOISE, ...find(NOISE_PRESETS, 'film-pushed').settings };
    const tile = document.createElement('canvas');
    paint(tile, renderNoise(tileOptions(settings)), settings.size, settings.size);
    toBlend(ctx, tile, settings.blend, settings.opacity / 100, 1.5);
  },
  mesh(canvas, source) {
    const points = meshFromImage(pixelsAt(source, 60)) || MESH_PRESETS[0].points;
    const w = Math.round(canvas.width / 2);
    const h = Math.round(canvas.height / 2);
    paint(canvas, renderMesh(points, w, h, softnessToPower(70)), w, h);
  },
  shadows(canvas, source) {
    cover(canvas, source);
  },
};

function Picture(props: { tool: string; source: HTMLCanvasElement | null; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    const { source, tool } = props;
    if (source && DRAW[tool]) enqueue(() => (alive && ref.current ? DRAW[tool](ref.current, source) : undefined));
    return () => {
      alive = false;
    };
  }, [props.source, props.tool]);
  const shadow = props.tool === 'shadows' ? { boxShadow: cssShadows(buildShadows(SHADOW_PRESETS[0].settings), SHADOW_PRESETS[0].settings.color, 0.6).join(', ') } : undefined;
  return <canvas ref={ref} width={props.width * 2} height={props.height * 2} style={shadow} />;
}

export function Gallery(props: { tools: ToolDef[]; onOpen: (id: string) => void }) {
  const shown = useShown();
  const tile = (tool: ToolDef, width: number, height: number) => (
    <button key={tool.id} type="button" class={`image-tool is-${tool.id}`} title={tool.description} onClick={() => props.onOpen(tool.id)}>
      <span class="image-tool-picture" style={{ height: `${height}px` }}>
        <Picture tool={tool.id} source={shown && shown.canvas} width={tool.id === 'shadows' ? 60 : width} height={tool.id === 'shadows' ? 44 : height} />
      </span>
      <span class="image-tool-name">{tool.title}</span>
      <span class="image-tool-count">{COUNTS[tool.id]}</span>
    </button>
  );
  const note = !shown ? '' : !shown.name ? 'Sample photo. Select an image to see yours here.' : shown.selected > 1 ? `${shown.name}, first of ${pluralize(shown.selected, 'layer')}` : shown.name;
  if (props.tools.length === 0) return <Empty title="No tools" />;
  return (
    <>
      <Body>
        <div class="image-tools">
          {props.tools.slice(0, 2).map((tool) => tile(tool, 336, 158))}
          <div class="image-tools-row">{props.tools.slice(2).map((tool) => tile(tool, 104, 84))}</div>
        </div>
      </Body>
      <Footer meta={note} />
    </>
  );
}
