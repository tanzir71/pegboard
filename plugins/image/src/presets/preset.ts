// What every ready-made setting has in common, whichever tool it belongs to.

export interface Preset {
  /** Stable, lowercase. Never reused for something else. */
  id: string;
  /** One or two words: it sits under a small picture. */
  label: string;
  /** The heading it is filed under. Presets of one group stand together in the list. */
  group: string;
  /** What it is for, in a few words. Shown on hover. */
  note: string;
}

/** The groups in the order they first appear. */
export function groupsOf(presets: ReadonlyArray<Preset>): string[] {
  const names: string[] = [];
  for (const preset of presets) if (names.indexOf(preset.group) === -1) names.push(preset.group);
  return names;
}
