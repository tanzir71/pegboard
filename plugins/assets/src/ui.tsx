// The UI half of Pegboard Assets: the list of tools and the panel each one opens.
import './styles.css';
import { mountSuite } from '@ofp/kit';
import { Avatars } from './tools/avatars.ui';
import { Flags } from './tools/flags.ui';
import { Icons } from './tools/icons.ui';
import { Mockups } from './tools/mockups.ui';
import { Placeholders } from './tools/placeholders.ui';

mountSuite({
  name: 'Pegboard Assets',
  tagline: 'Open libraries only. Licences shown beside every set.',
  tools: [
    { id: 'icons', title: 'Icons', description: 'Search open icon sets and insert as vectors', icon: 'shapes', group: 'Search and insert', view: Icons },
    { id: 'flags', title: 'Flags and logos', description: 'Country flags and brand marks as vectors', icon: 'flag', group: 'Search and insert', view: Flags },
    { id: 'avatars', title: 'Avatars', description: 'Generate people and initials offline', icon: 'user', group: 'Fill and frame', view: Avatars },
    { id: 'placeholders', title: 'Placeholders', description: 'Photos and wireframe boxes for empty layers', icon: 'image', group: 'Fill and frame', view: Placeholders },
    { id: 'mockups', title: 'Mockups', description: 'Put a frame inside a device', icon: 'phone', group: 'Fill and frame', view: Mockups },
  ],
});
