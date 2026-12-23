// Small samples of the QR shapes for the pickers, drawn by the same code that draws the finished code.
import { eyeBallPath, eyeFramePath, modulesPath, type EyeBall, type EyeFrame, type ModuleShape } from '../lib/qrShapes';

const SAMPLE = ['1101', '1110', '0111', '1010'].map((line) => Array.from(line, (c) => c === '1'));
const ring = Array.from({ length: 7 }, (_, row) => Array.from({ length: 7 }, (_, col) => row === 0 || col === 0 || row === 6 || col === 6));
const ball = Array.from({ length: 7 }, (_, row) => Array.from({ length: 7 }, (_, col) => row > 1 && col > 1 && row < 5 && col < 5));

export function ModuleGlyph(props: { shape: ModuleShape }) {
  return (
    <svg class="draw-glyph" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path d={modulesPath(SAMPLE, 6, 0, props.shape)} fill="currentColor" />
    </svg>
  );
}

/** An eye with one of its two parts picked out. `modules` shows the shape the modules have. */
export function EyeGlyph(props: { frame?: EyeFrame; ball?: EyeBall; modules: ModuleShape }) {
  const m = 16 / 7;
  const d = props.frame
    ? props.frame === 'modules'
      ? modulesPath(ring, m, 0, props.modules)
      : eyeFramePath(props.frame, 0, 0, m, 'top-left')
    : props.ball === 'modules' || !props.ball
      ? modulesPath(ball, m, 0, props.modules)
      : eyeBallPath(props.ball, 0, 0, m, 'top-left');
  return (
    <svg class="draw-glyph" width="16" height="16" viewBox={props.frame ? '0 0 16 16' : '3 3 10 10'} aria-hidden="true">
      <path d={d} fill="currentColor" />
    </svg>
  );
}
