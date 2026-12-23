// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { assetsHandlers } from './tools/assets.main';
import { codeHandlers } from './tools/code.main';
import { emailHandlers } from './tools/email.main';
import { inspectHandlers } from './tools/inspect.main';
import { notesHandlers } from './tools/notes.main';
import { specsHandlers } from './tools/specs.main';
import { variantsHandlers } from './tools/variants.main';

export const handlers = {
  ...codeHandlers,
  ...inspectHandlers,
  ...specsHandlers,
  ...variantsHandlers,
  ...notesHandlers,
  ...emailHandlers,
  ...assetsHandlers,
};

export type Api = typeof handlers;
