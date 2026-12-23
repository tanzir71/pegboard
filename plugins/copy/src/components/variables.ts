// The words for text that comes from a variable. Writing over it ends that, so each tool says when it does or does not.
import { pluralize } from '@ofp/shared';

/** Beside a layer that can be changed all the same. */
export const UNTIES = 'Shows a variable, would stop following it';

/** Under a list, for the layers that are not in it. */
export const leftOut = (count: number): string => `${pluralize(count, 'text layer')} ${count === 1 ? 'shows a variable and is' : 'show a variable and are'} left out.`;
