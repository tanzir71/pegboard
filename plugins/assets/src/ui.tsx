// The UI half of Pegboard Assets: the list of tools and the panel each one opens.
import './styles.css';
import { mountSuite } from '@ofp/kit';
import { Avatars } from './tools/avatars.ui';
import { Emoji } from './tools/emoji.ui';
import { Flags } from './tools/flags.ui';
import { Icons } from './tools/icons.ui';
import { Mockups } from './tools/mockups.ui';
import { Photos } from './tools/photos.ui';
import { Placeholders } from './tools/placeholders.ui';

mountSuite({
  name: 'Pegboard Assets',
  tagline: 'Open libraries only. Licences shown beside every set.',
  tools: [
    { id: 'icons', title: 'Icons', description: '8,500 Montro icons, and ten more open sets', icon: 'shapes', group: 'Search and insert', view: Icons },
    { id: 'flags', title: 'Flags and logos', description: 'Country flags and brand marks as vectors', icon: 'flag', group: 'Search and insert', view: Flags },
    { id: 'emoji', title: 'Emoji', description: 'Four open sets in any skin tone, as vectors', icon: 'smile', group: 'Search and insert', view: Emoji },
    { id: 'photos', title: 'Photos', description: 'Search free photos and drop them into layers', icon: 'camera', group: 'Fill and frame', view: Photos },
    { id: 'avatars', title: 'Avatars', description: 'Generate people and initials offline', icon: 'user', group: 'Fill and frame', view: Avatars },
    { id: 'placeholders', title: 'Placeholders', description: 'Photos and wireframe boxes for empty layers', icon: 'image', group: 'Fill and frame', view: Placeholders },
    { id: 'mockups', title: 'Mockups', description: 'A frame on a device in 3D, flat or on your own photo', icon: 'phone', group: 'Fill and frame', view: Mockups },
  ],
});
