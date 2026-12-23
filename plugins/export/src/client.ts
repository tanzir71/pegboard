// The typed bridge to this suite's sandbox handlers: client.call('compress.export', { ... }).
import { createClient } from '@ofp/kit';
import type { Api } from './handlers';

export const client = createClient<Api>();
