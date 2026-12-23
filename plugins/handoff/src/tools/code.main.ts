// Code, sandbox side: reads the selected layer into a snapshot. The UI writes the code from it.
import { snapshotSelection, type SelectionSnapshot } from './snapshot.main';

export const codeHandlers = {
  /** The first selected layer and everything visible inside it. `snapshot` is null when nothing is selected. */
  'code.read': (): Promise<SelectionSnapshot> => snapshotSelection(),
};
