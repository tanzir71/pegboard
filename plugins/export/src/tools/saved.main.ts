// Saved exports, sandbox side: they live in the Figma file, so they travel with it and the whole team sees them.
import { afterRun, readSaved, writeSaved, type Ran, type SavedExport } from '../lib/saved';

/** Every saved export has an entry of its own, so the size limit is per export and two people can save at the same time. */
const PREFIX = 'saved-export:';

const keys = (): string[] => figma.root.getPluginDataKeys().filter((key) => key.indexOf(PREFIX) === 0);

/** Oldest first: an id starts with the time it was made. */
function read(): SavedExport[] {
  const out: SavedExport[] = [];
  for (const key of keys().sort()) {
    const entry = readSaved(figma.root.getPluginData(key));
    if (entry) out.push(entry);
  }
  return out;
}

/** Puts a button in Figma's right panel while nothing is selected, so a run is one click away. */
function changed(): SavedExport[] {
  const list = read();
  figma.root.setRelaunchData(list.length > 0 ? { saved: '' } : {});
  return list;
}

export const savedHandlers = {
  'saved.list': (): SavedExport[] => read(),
  /** Adds a saved export, or replaces the one with the same id. */
  'saved.put': (p: { entry: SavedExport }): SavedExport[] => {
    const text = writeSaved(p.entry);
    if (text === null) throw new Error('That is more frames than one saved export can list. Save "Every frame on the page" instead, or split the set.');
    figma.root.setPluginData(PREFIX + p.entry.id, text);
    return changed();
  },
  /**
   * Counts a run. Only what a run changes is written into the export as it is now, so a change that somebody else made
   * meanwhile stays, and an export they deleted stays deleted.
   */
  'saved.ran': (p: Ran): SavedExport[] => {
    const entry = readSaved(figma.root.getPluginData(PREFIX + p.id));
    const text = entry && writeSaved(afterRun(entry, p));
    if (text) figma.root.setPluginData(PREFIX + p.id, text);
    return read();
  },
  'saved.remove': (p: { id: string }): SavedExport[] => {
    figma.root.setPluginData(PREFIX + p.id, '');
    return changed();
  },
};
