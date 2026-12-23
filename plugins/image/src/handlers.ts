// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { filtersHandlers } from './tools/filters.main';
import { meshHandlers } from './tools/mesh.main';
import { noiseHandlers } from './tools/noise.main';
import { shadowsHandlers } from './tools/shadows.main';
import { traceHandlers } from './tools/trace.main';

export const handlers = {
  ...traceHandlers,
  ...filtersHandlers,
  ...noiseHandlers,
  ...meshHandlers,
  ...shadowsHandlers,
};

export type Api = typeof handlers;
