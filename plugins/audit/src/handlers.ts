// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { commonHandlers } from './tools/common.main';
import { contrastHandlers } from './tools/contrast.main';
import { focusHandlers } from './tools/focus.main';
import { lintHandlers } from './tools/lint.main';
import { touchHandlers } from './tools/touch.main';
import { typeHandlers } from './tools/type.main';
import { visionHandlers } from './tools/vision.main';

export const handlers = {
  ...commonHandlers,
  ...lintHandlers,
  ...contrastHandlers,
  ...visionHandlers,
  ...touchHandlers,
  ...typeHandlers,
  ...focusHandlers,
};

export type Api = typeof handlers;
