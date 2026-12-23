// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { annotateHandlers } from './tools/annotate.main';
import { commonHandlers } from './tools/common.main';
import { contrastHandlers } from './tools/contrast.main';
import { focusHandlers } from './tools/focus.main';
import { lintHandlers } from './tools/lint.main';
import { paletteHandlers } from './tools/palette.main';
import { reportHandlers } from './tools/report.main';
import { shapeHandlers } from './tools/shapes.main';
import { systemHandlers } from './tools/system.main';
import { touchHandlers } from './tools/touch.main';
import { typeHandlers } from './tools/type.main';
import { visionHandlers } from './tools/vision.main';

export const handlers = {
  ...commonHandlers,
  ...lintHandlers,
  ...systemHandlers,
  ...contrastHandlers,
  ...visionHandlers,
  ...touchHandlers,
  ...typeHandlers,
  ...focusHandlers,
  ...annotateHandlers,
  ...paletteHandlers,
  ...shapeHandlers,
  ...reportHandlers,
};

export type Api = typeof handlers;
