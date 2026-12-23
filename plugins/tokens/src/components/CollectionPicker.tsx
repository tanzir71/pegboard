// A choice of where to write variables: one of the file's collections, or a new one with a name.
// One line each, label beside the control. Used by Import tokens, Styles to variables and Scales.
import { Field, Select, type Option } from '@ofp/kit';
import type { CollectionTarget } from '../lib/plan';

export const NEW_COLLECTION = '__new';

export interface Picked {
  /** A collection id, or NEW_COLLECTION. */
  id: string;
  /** The name to use when a new collection is made. */
  newName: string;
}

export interface PickerCollection {
  id: string;
  name: string;
  count: number;
}

/** The first collection in the file, or a new one with this name when the file has none. */
export function firstPick(collections: ReadonlyArray<PickerCollection>, newName: string): Picked {
  return { id: collections.length > 0 ? collections[0].id : NEW_COLLECTION, newName };
}

/** What to send to the sandbox. Falls back to a new collection when the picked one is gone. */
export function targetOf(collections: ReadonlyArray<PickerCollection>, picked: Picked): CollectionTarget {
  const hit = collections.find((c) => c.id === picked.id);
  return hit ? { id: hit.id, name: hit.name } : { name: picked.newName.trim() };
}

export function CollectionPicker(props: { label?: string; collections: ReadonlyArray<PickerCollection>; value: Picked; onChange: (value: Picked) => void }) {
  const options: Array<Option<string>> = props.collections.map((c) => ({ value: c.id, label: c.name }));
  options.push({ value: NEW_COLLECTION, label: 'New collection' });
  const isNew = !props.collections.some((c) => c.id === props.value.id);
  return (
    <>
      <Select label={props.label ?? 'Collection'} value={isNew ? NEW_COLLECTION : props.value.id} options={options} onChange={(id) => props.onChange({ id, newName: props.value.newName })} />
      {isNew && <Field label="Name" value={props.value.newName} placeholder="Collection name" onInput={(newName) => props.onChange({ id: NEW_COLLECTION, newName })} />}
    </>
  );
}
