// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { arrangeHandlers } from './tools/arrange.main';
import { cleanHandlers } from './tools/clean.main';
import { colorsHandlers } from './tools/colors.main';
import { commonHandlers } from './tools/common.main';
import { componentsHandlers } from './tools/components.main';
import { fontsHandlers } from './tools/fonts.main';
import { instancesHandlers } from './tools/instances.main';
import { renameHandlers } from './tools/rename.main';
import { similarHandlers } from './tools/similar.main';

// Layers are paired by their place, so hidden ones inside an instance have to be listed too. Dev Mode leaves them out.
if (typeof figma !== 'undefined') figma.skipInvisibleInstanceChildren = false;

export const handlers = {
  ...commonHandlers,
  ...renameHandlers,
  ...similarHandlers,
  ...instancesHandlers,
  ...fontsHandlers,
  ...componentsHandlers,
  ...colorsHandlers,
  ...cleanHandlers,
  ...arrangeHandlers,
};

export type Api = typeof handlers;
