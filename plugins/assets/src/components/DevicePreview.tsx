// Drawings of a device, from the same geometry and tilt the sandbox uses: the mockup about to be built,
// with the selected frame in its screen, and the same at the size of a tile for the picker.
// The shell and backdrop colours are the person's own choice (data). Everything else uses theme variables.
import { useState } from 'preact/hooks';
import { rgbToHex } from '@ofp/shared';
import { SHADE, deviceDef, deviceGeometry, fitCover, screenSize, shellPalette, type DeviceGeometry, type DeviceKind, type Part, type Size } from '../lib/devices';
import { roundedRectPath } from '../lib/svg';
import { placeTilted, svgMatrix, tiltedBounds } from '../lib/tilt';

const partPath = (part: Part) => roundedRectPath(part.x, part.y, part.width, part.height, part.radii);
const screenPath = (g: DeviceGeometry) => roundedRectPath(g.screen.x, g.screen.y, g.screen.width, g.screen.height, g.screen.radii);

export interface DevicePreviewProps {
  geometry: DeviceGeometry;
  shell: string;
  backdrop: string | null;
  tilt: number;
  /** The selected frame: a picture of it, its size and the colour behind it, or null for an empty screen. */
  frame: { src: string; size: Size; ground?: string } | null;
}

let clips = 0;

export function DevicePreview(props: DevicePreviewProps) {
  // Several of these are on screen at once, and an id counts for the whole page.
  const [clip] = useState(() => `assets-screen-${++clips}`);
  const g = props.geometry;
  const bounds = tiltedBounds(g.width, g.height, props.tilt);
  const pad = props.backdrop ? Math.round(Math.max(bounds.width, bounds.height) * 0.1) : 0;
  const width = Math.ceil(bounds.width) + pad * 2;
  const height = Math.ceil(bounds.height) + pad * 2;
  const palette = shellPalette(props.shell);
  const line = rgbToHex(palette.line);
  const fit = props.frame ? fitCover(props.frame.size, g.screen) : null;
  const draw = (part: Part, i: number) => {
    const faint = part.role === 'fold' || part.role === 'edge';
    const fill = part.role === 'edge' ? 'none' : part.role === 'fold' ? '#000000' : rgbToHex(palette[part.role]);
    const opacity = part.role === 'fold' ? SHADE : 1;
    return part.shape === 'ellipse' ? (
      <ellipse key={i} cx={part.x + part.width / 2} cy={part.y + part.height / 2} rx={part.width / 2} ry={part.height / 2} fill={fill} />
    ) : (
      <path key={i} d={partPath(part)} fill={fill} fill-opacity={opacity} stroke={part.outline === 0 ? 'none' : faint ? '#000000' : line} stroke-opacity={faint ? SHADE : 1} stroke-width={part.outline} />
    );
  };
  return (
    <div class="assets-fit">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Preview of the ${g.kind} mockup`}>
        <defs>
          <clipPath id={clip}>
            <path d={screenPath(g)} />
          </clipPath>
        </defs>
        {props.backdrop && <rect width={width} height={height} fill={props.backdrop} />}
        <g transform={svgMatrix(placeTilted(g.width, g.height, props.tilt, pad, pad))}>
          {g.parts.map(draw)}
          <path d={screenPath(g)} style={{ fill: props.frame ? props.frame.ground || 'white' : 'var(--bg-tertiary)' }} />
          {props.frame && fit && (
            <g clip-path={`url(#${clip})`}>
              <image href={props.frame.src} x={g.screen.x + fit.x} y={g.screen.y + fit.y} width={fit.width} height={fit.height} preserveAspectRatio="none" />
            </g>
          )}
          {(g.over || []).map(draw)}
        </g>
      </svg>
    </div>
  );
}

/** One device at the size of a tile, in its own shape, with the frame on it. */
export function DeviceTile(props: { kind: DeviceKind; shell: string; frame: DevicePreviewProps['frame'] }) {
  const size = props.frame ? props.frame.size : deviceDef(props.kind).sample;
  const screen = screenSize(props.kind, size.width, size.height, 'device');
  return (
    <div class="assets-device">
      <DevicePreview geometry={deviceGeometry(props.kind, screen.width, screen.height)} shell={props.shell} backdrop={null} tilt={0} frame={props.frame} />
    </div>
  );
}
