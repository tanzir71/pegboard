// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { exportHandlers } from './tools/export.main';
import { importHandlers } from './tools/import.main';
import { modesHandlers } from './tools/modes.main';
import { rebindHandlers } from './tools/rebind.main';
import { scalesHandlers } from './tools/scales.main';
import { stylesHandlers } from './tools/styles.main';

export const handlers = {
  ...exportHandlers,
  ...importHandlers,
  ...stylesHandlers,
  ...scalesHandlers,
  ...modesHandlers,
  ...rebindHandlers,
};

export type Api = typeof handlers;
