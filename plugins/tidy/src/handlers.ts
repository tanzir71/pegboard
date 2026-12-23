// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { arrangeHandlers } from './tools/arrange.main';
import { cleanHandlers } from './tools/clean.main';
import { fontsHandlers } from './tools/fonts.main';
import { instancesHandlers } from './tools/instances.main';
import { renameHandlers } from './tools/rename.main';
import { similarHandlers } from './tools/similar.main';

export const handlers = {
  ...renameHandlers,
  ...similarHandlers,
  ...instancesHandlers,
  ...fontsHandlers,
  ...cleanHandlers,
  ...arrangeHandlers,
};

export type Api = typeof handlers;
