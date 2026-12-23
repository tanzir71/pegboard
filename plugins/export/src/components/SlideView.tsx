// A slide of a PowerPoint file drawn small, so one can see what comes in before it is on the canvas.
import { hexToRgb } from '@ofp/shared';
import type { Fill, Item, Paragraph, Slide, Stroke, TextBlock } from '../lib/deck';
import { outlineOf, type Line as LineShape, type LineEnd } from '../lib/geometry';

type Urls = (media: string) => string;
/** Fonts that are not here, and what is used for them. */
type Stands = Record<string, string>;

let count = 0;

/** Grey first, then from the one colour to the other. */
function Tint(props: { id: string; tint: [string, string] }) {
  const [dark, light] = props.tint.map((hex) => hexToRgb(hex) || { r: 0, g: 0, b: 0 });
  return (
    <filter id={props.id} color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="0.299 0.587 0.114 0 0 0.299 0.587 0.114 0 0 0.299 0.587 0.114 0 0 0 0 0 1 0" />
      <feComponentTransfer>
        <feFuncR type="table" tableValues={`${dark.r} ${light.r}`} />
        <feFuncG type="table" tableValues={`${dark.g} ${light.g}`} />
        <feFuncB type="table" tableValues={`${dark.b} ${light.b}`} />
      </feComponentTransfer>
    </filter>
  );
}

/** Line ends for a line that is 1 px wide and comes from the left. They are three times as wide as the line, as in PowerPoint. */
const ENDS: Record<Exclude<LineEnd, 'none'>, string> = {
  arrow: 'M 0 0 L -3 -1.5 L -3 1.5 Z',
  open: 'M 0 0 L -3.4 -2.2 L -2.8 -3 L 1.2 0 L -2.8 3 L -3.4 2.2 Z',
  dot: 'M -1.5 0 A 1.5 1.5 0 1 1 1.5 0 A 1.5 1.5 0 1 1 -1.5 0 Z',
  diamond: 'M -1.5 0 L 0 -1.5 L 1.5 0 L 0 1.5 Z',
};

function Heads(props: { line: LineShape; stroke: Stroke }) {
  const { line, stroke } = props;
  const { points, curves } = line;
  const head = (end: LineEnd, [x, y]: [number, number], [fx, fy]: [number, number]) => {
    if (end === 'none') return null;
    const turn = (Math.atan2(y - fy, x - fx) * 180) / Math.PI;
    return <path d={ENDS[end]} transform={`translate(${x} ${y}) rotate(${turn}) scale(${stroke.width})`} fill={stroke.hex} fill-opacity={stroke.alpha} />;
  };
  const n = points.length;
  // A curve arrives in the direction of its last handle.
  const [fromX, fromY] = curves ? curves[0] : points[1];
  const [, , toX, toY] = curves ? curves[n - 2] : [0, 0, ...points[n - 2]];
  return (
    <>
      {head(line.start, points[0], [fromX, fromY])}
      {head(line.end, points[n - 1], [toX, toY])}
    </>
  );
}

function Paint(props: { id: string; fill: Fill; width: number; height: number; urls: Urls }) {
  const { id, fill, width, height } = props;
  if (fill.kind === 'gradient') {
    const stops = fill.stops.map((s, i) => <stop key={i} offset={s.at} stop-color={s.hex} stop-opacity={s.alpha} />);
    if (fill.center) {
      // The last colour is reached at the corner that is furthest away.
      const [cx, cy] = [fill.center[0] * width, fill.center[1] * height];
      const reach = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));
      return (
        <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} r={reach}>
          {stops}
        </radialGradient>
      );
    }
    const a = (fill.angle * Math.PI) / 180;
    const half = (Math.abs(width * Math.cos(a)) + Math.abs(height * Math.sin(a))) / 2;
    const [dx, dy] = [Math.cos(a) * half, Math.sin(a) * half];
    return (
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={width / 2 - dx} y1={height / 2 - dy} x2={width / 2 + dx} y2={height / 2 + dy}>
        {stops}
      </linearGradient>
    );
  }
  if (fill.kind === 'picture') {
    const { left, top, right, bottom } = fill.crop;
    const w = width / Math.max(0.01, 1 - left - right);
    const h = height / Math.max(0.01, 1 - top - bottom);
    const picture = <image href={props.urls(fill.media)} x={-left * w} y={-top * h} width={w} height={h} preserveAspectRatio="none" opacity={fill.alpha} filter={fill.tint ? `url(#${id}t)` : undefined} />;
    return (
      <>
        {fill.tint && <Tint id={`${id}t`} tint={fill.tint} />}
        <pattern id={id} patternUnits="userSpaceOnUse" width={width} height={height}>
          {picture}
        </pattern>
      </>
    );
  }
  return null;
}

const ALIGN = { left: 'left', center: 'center', right: 'right', justify: 'justify' } as const;
const ANCHOR = { top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const;

function Line(props: { paragraph: Paragraph; number: number; stands: Stands }) {
  const { paragraph: p } = props;
  const size = p.runs[0].size;
  const hang = Math.max(0, -p.first) || size;
  return (
    <div
      style={{
        textAlign: ALIGN[p.align],
        paddingLeft: `${p.left}px`,
        marginTop: `${p.before}px`,
        marginBottom: `${p.after}px`,
        lineHeight: p.line ? ('px' in p.line ? `${p.line.px}px` : String(p.line.share * 1.2)) : 'normal',
        fontSize: `${size}px`,
        textIndent: `${p.first}px`,
      }}
    >
      {p.bullet !== 'none' && <span style={{ display: 'inline-block', width: `${hang}px`, textIndent: 0, color: p.runs[0].hex }}>{p.bullet === 'number' ? `${props.number}.` : '\u2022'}</span>}
      {p.runs.map((r, i) => (
        <span
          key={i}
          style={{
            fontFamily: `"${props.stands[r.family] || r.family}", Inter, sans-serif`,
            fontSize: `${r.size}px`,
            fontWeight: r.bold ? 700 : 400,
            fontStyle: r.italic ? 'italic' : undefined,
            color: r.hex,
            opacity: r.alpha,
            textTransform: r.caps === 'all' ? 'uppercase' : undefined,
            fontVariantCaps: r.caps === 'small' ? 'small-caps' : undefined,
            letterSpacing: r.spacing ? `${r.spacing}px` : undefined,
            textDecoration: [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].join(' ').trim() || undefined,
          }}
        >
          {r.text === '\u2028' ? <br /> : r.text || '\u200b'}
        </span>
      ))}
    </div>
  );
}

function Words(props: { block: TextBlock; stands: Stands }) {
  const { block } = props;
  const [left, top, right, bottom] = block.inset;
  let number = 0;
  return (
    <div style={{ position: 'absolute', inset: 0, padding: `${top}px ${right}px ${bottom}px ${left}px`, display: 'flex', flexDirection: 'column', justifyContent: ANCHOR[block.anchor], whiteSpace: block.wrap ? 'pre-wrap' : 'pre', boxSizing: 'border-box' }}>
      {block.paragraphs.map((p, i) => {
        number = p.bullet === 'number' ? number + 1 : 0;
        return <Line key={i} paragraph={p} number={number} stands={props.stands} />;
      })}
    </div>
  );
}

function One(props: { item: Item; urls: Urls; stands: Stands }) {
  const { item, urls, stands } = props;
  if (item.items) return <>{item.items.map((inner, i) => <One key={i} item={inner} urls={urls} stands={stands} />)}</>;
  const { width, height, fill, stroke, shadow } = item;
  const id = `sv${++count}`;
  const turned = item.text && item.text.turn !== 0;
  return (
    <div style={{ position: 'absolute', left: `${item.x}px`, top: `${item.y}px`, width: `${width}px`, height: `${height}px`, transform: item.turn ? `rotate(${item.turn}deg)` : undefined }}>
      {(fill || stroke) && (
        <svg width={Math.max(1, width)} height={Math.max(1, height)} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', transform: item.flipX || item.flipY ? `scale(${item.flipX ? -1 : 1}, ${item.flipY ? -1 : 1})` : undefined, transformOrigin: `${width / 2}px ${height / 2}px`, filter: shadow ? `drop-shadow(${shadow.x}px ${shadow.y}px ${shadow.blur / 2}px rgba(0, 0, 0, ${shadow.alpha}))` : undefined }}>
          {fill && fill.kind !== 'solid' && (
            <defs>
              <Paint id={id} fill={fill} width={width} height={height} urls={urls} />
            </defs>
          )}
          <path d={outlineOf(item.shape, width, height)} fill={!fill ? 'none' : fill.kind === 'solid' ? fill.hex : `url(#${id})`} fill-opacity={fill && fill.kind === 'solid' ? fill.alpha : 1} fill-rule="evenodd" stroke={stroke ? stroke.hex : 'none'} stroke-opacity={stroke ? stroke.alpha : 1} stroke-width={stroke ? stroke.width : 0} stroke-dasharray={stroke && stroke.dash.length > 0 ? stroke.dash.join(' ') : undefined} />
          {item.shape.kind === 'line' && stroke && <Heads line={item.shape} stroke={stroke} />}
        </svg>
      )}
      {item.text && (
        <div style={turned ? { position: 'absolute', left: `${(width - height) / 2}px`, top: `${(height - width) / 2}px`, width: `${height}px`, height: `${width}px`, transform: `rotate(${item.text.turn}deg)` } : { position: 'absolute', inset: 0, transform: item.flipY ? 'rotate(180deg)' : undefined }}>
          <Words block={item.text} stands={stands} />
        </div>
      )}
    </div>
  );
}

export function SlideView(props: { slide: Slide; width: number; height: number; /** Width on the screen, in CSS px. */ show: number; urls: Urls; stands: Stands }) {
  const { slide, width, height, show, urls, stands } = props;
  const k = show / width;
  const id = `sv${++count}`;
  return (
    <div class="export-slide" style={{ width: `${show}px`, height: `${Math.floor(height * k)}px` }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: `${width}px`, height: `${height}px`, transform: `scale(${k})`, transformOrigin: '0 0' }}>
        <svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }}>
          <defs>
            <Paint id={id} fill={slide.background} width={width} height={height} urls={urls} />
          </defs>
          <rect width={width} height={height} fill={slide.background.kind === 'solid' ? slide.background.hex : `url(#${id})`} />
        </svg>
        {slide.items.map((item, i) => (
          <One key={i} item={item} urls={urls} stands={stands} />
        ))}
      </div>
    </div>
  );
}
