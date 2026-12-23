// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { blobsHandlers } from './tools/blobs.main';
import { chartsHandlers } from './tools/charts.main';
import { flowsHandlers } from './tools/flows.main';
import { isometricHandlers } from './tools/isometric.main';
import { patternsHandlers } from './tools/patterns.main';
import { polygonsHandlers } from './tools/polygons.main';
import { qrHandlers } from './tools/qr.main';

export const handlers = {
  ...chartsHandlers,
  ...flowsHandlers,
  ...isometricHandlers,
  ...blobsHandlers,
  ...patternsHandlers,
  ...polygonsHandlers,
  ...qrHandlers,
};

export type Api = typeof handlers;
