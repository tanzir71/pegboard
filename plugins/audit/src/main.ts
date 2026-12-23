// Sandbox entry. Runs in Figma's main thread: no DOM, no network.
import { startSuite } from '@ofp/sandbox';
import { handlers } from './handlers';

startSuite({ handlers });
