// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { batchHandlers } from './tools/batch.main';
import { commonHandlers } from './tools/common.main';
import { compareHandlers } from './tools/compare.main';
import { compressHandlers } from './tools/compress.main';
import { faviconsHandlers } from './tools/favicons.main';
import { pdfHandlers } from './tools/pdf.main';
import { slidesHandlers } from './tools/slides.main';

export const handlers = {
  ...commonHandlers,
  ...compressHandlers,
  ...batchHandlers,
  ...pdfHandlers,
  ...slidesHandlers,
  ...faviconsHandlers,
  ...compareHandlers,
};

export type Api = typeof handlers;
