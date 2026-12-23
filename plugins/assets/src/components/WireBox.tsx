// A wireframe box as the sandbox will draw it: tint, diagonal cross and size label, from the same measurements.
// The colours come from the tint the person picked (data).
import { rgbToHex } from '@ofp/shared';
import { crossOf, wirePalette, wireframeSpec, type WireWords } from '../lib/placeholders';

export function WireBox(props: { width: number; height: number; tint: string; cross: boolean; label: boolean; words?: WireWords; text?: string }) {
  const { width, height } = props;
  const spec = wireframeSpec(width, height, props.words, props.text);
  const palette = wirePalette(props.tint);
  // Close to Inter Medium's width for digits, enough to size the chip behind the label.
  const chip = { width: spec.label.length * spec.fontSize * 0.6 + spec.pad * 2, height: spec.fontSize * 1.21 + spec.pad };
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Placeholder box, ${spec.label}`}>
      <rect width={width} height={height} fill={rgbToHex(palette.tint)} />
      {props.cross && <path d={crossOf(width, height).path} fill="none" stroke={rgbToHex(palette.line)} stroke-width={spec.stroke} vector-effect="non-scaling-stroke" />}
      {props.label && spec.showLabel && (
        <>
          <rect x={(width - chip.width) / 2} y={(height - chip.height) / 2} width={chip.width} height={chip.height} fill={rgbToHex(palette.tint)} />
          <text x={width / 2} y={height / 2} text-anchor="middle" dominant-baseline="central" font-size={spec.fontSize} font-weight="500" fill={rgbToHex(palette.text)}>
            {spec.label}
          </text>
        </>
      )}
    </svg>
  );
}
