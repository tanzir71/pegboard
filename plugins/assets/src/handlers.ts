// Every sandbox handler of this suite, merged into one object. The UI's typed client is built from its type.
import { avatarsHandlers } from './tools/avatars.main';
import { emojiHandlers } from './tools/emoji.main';
import { flagsHandlers } from './tools/flags.main';
import { iconsHandlers } from './tools/icons.main';
import { mockupsHandlers } from './tools/mockups.main';
import { photosHandlers } from './tools/photos.main';
import { placeholdersHandlers } from './tools/placeholders.main';

export const handlers = {
  ...iconsHandlers,
  ...avatarsHandlers,
  ...mockupsHandlers,
  ...placeholdersHandlers,
  ...photosHandlers,
  ...flagsHandlers,
  ...emojiHandlers,
};

export type Api = typeof handlers;
