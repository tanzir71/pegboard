// Clicking a row about a layer brings that layer into view.
import { useToast } from '@ofp/kit';
import { client } from '../client';

/**
 * show(ids) selects the layers and scrolls to them. show(ids, true) only scrolls:
 * use it for lists built from the selection, which would shrink to the clicked layer otherwise.
 */
export function useShow(): (ids: string[], keepSelection?: boolean) => void {
  const toast = useToast();
  return (ids, keepSelection = false) => {
    client.call(keepSelection ? 'copy.reveal' : 'copy.focus', { ids }).then(
      (found) => {
        if (found === 0) toast(ids.length === 1 ? 'That layer is no longer here.' : 'Those layers are no longer here.', true);
      },
      (err: Error) => toast(err.message, true),
    );
  };
}
