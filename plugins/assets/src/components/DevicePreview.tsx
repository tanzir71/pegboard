// Drawings of a device, from the same geometry and tilt the sandbox uses: the mockup about to be built,
// with the selected frame in its screen, and a small outline of each device for the picker.
// The shell and backdrop colours are the person's own choice (data). Everything else uses theme variables.
import { rgbToHex } from '@ofp/shared';
import { DEVICES, deviceGeometry, fitCover, shellPalette, type DeviceGeometry, type DeviceKind, type Part, type Size } from '../lib/devices';
import { roundedRectPath } from '../lib/svg';
import { placeTilted, svgMatrix, tiltedBounds } from '../lib/tilt';

const partPath = (part: Part) => roundedRectPath(part.x, part.y, part.width, part.height, part.radii);
const screenPath = (g: DeviceGeometry) => roundedRectPath(g.screen.x, g.screen.y, g.screen.width, g.screen.height, g.screen.radii);

export interface DevicePreviewProps {
  geometry: DeviceGeometry;
  shell: string;
  backdrop: string | null;
  tilt: number;
  /** The selected frame: a picture of it and its size, or null for an empty screen. */
  frame: { src: string; size: Size } | null;
}

export function DevicePreview(props: DevicePreviewProps) {
  const g = props.geometry;
  const bounds = tiltedBounds(g.width, g.height, props.tilt);
  const pad = props.backdrop ? Math.round(Math.max(bounds.width, bounds.height) * 0.1) : 0;
  const width = Math.ceil(bounds.width) + pad * 2;
  const height = Math.ceil(bounds.height) + pad * 2;
  const palette = shellPalette(props.shell);
  const line = rgbToHex(palette.line);
  const fit = props.frame ? fitCover(props.frame.size, g.screen) : null;
  return (
    <div class="assets-fit">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Preview of the ${g.kind} mockup`}>
        <defs>
          <clipPath id="assets-screen">
            <path d={screenPath(g)} />
          </clipPath>
        </defs>
        {props.backdrop && <rect width={width} height={height} fill={props.backdrop} />}
        <g transform={svgMatrix(placeTilted(g.width, g.height, props.tilt, pad, pad))}>
          {g.parts.map((part) => {
            const fill = rgbToHex(palette[part.role]);
            return part.shape === 'ellipse' ? (
              <ellipse key={part.name} cx={part.x + part.width / 2} cy={part.y + part.height / 2} rx={part.width / 2} ry={part.height / 2} fill={fill} />
            ) : (
              <path key={part.name} d={partPath(part)} fill={fill} stroke={part.outline > 0 ? line : 'none'} stroke-width={part.outline} />
            );
          })}
          <path d={screenPath(g)} style={{ fill: props.frame ? 'var(--bg)' : 'var(--bg-tertiary)' }} />
          {props.frame && fit && (
            <g clip-path="url(#assets-screen)">
              <image href={props.frame.src} x={g.screen.x + fit.x} y={g.screen.y + fit.y} width={fit.width} height={fit.height} preserveAspectRatio="none" />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
}

/** One device as a thin outline in the text colour, from its usual screen size. */
export function DeviceGlyph(props: { kind: DeviceKind }) {
  const def = DEVICES.filter((d) => d.kind === props.kind)[0] || DEVICES[0];
  const g = deviceGeometry(def.kind, def.sample.width, def.sample.height);
  const edge = Math.max(g.width, g.height) * 0.04;
  return (
    <svg class="assets-device" viewBox={`${-edge} ${-edge} ${g.width + edge * 2} ${g.height + edge * 2}`} aria-hidden="true">
      {g.parts
        .filter((part) => part.shape === 'rect' && part.role === 'body')
        .map((part) => (
          <path key={part.name} d={partPath(part)} />
        ))}
      {g.kind === 'browser' && <path d={`M0 ${g.screen.y} H${g.width}`} />}
      {g.kind === 'monitor' && <path d={`M${g.width / 2} ${g.screen.y + g.screen.height + g.bezel.bottom} V${g.height}`} />}
    </svg>
  );
}
