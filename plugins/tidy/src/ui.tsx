// UI entry. Runs in the plugin iframe.
import { mountSuite } from '@ofp/kit';
import './styles.css';
import { Arrange } from './tools/arrange.ui';
import { Clean } from './tools/clean.ui';
import { Colors } from './tools/colors.ui';
import { MakeComponents } from './tools/components.ui';
import { Fonts } from './tools/fonts.ui';
import { Instances } from './tools/instances.ui';
import { Rename } from './tools/rename.ui';
import { SelectSimilar } from './tools/similar.ui';

mountSuite({
  name: 'Pegboard Tidy',
  tagline: 'Every change is one undo away.',
  tools: [
    { id: 'rename', title: 'Rename', description: 'Batch rename with patterns and numbers', icon: 'edit', group: 'Layers', view: Rename },
    { id: 'similar', title: 'Select similar', description: 'Select layers that share properties', icon: 'pointer', group: 'Layers', view: SelectSimilar },
    { id: 'components', title: 'Make components', description: 'Turn similar frames into instances', icon: 'puzzle', group: 'Layers', view: MakeComponents },
    { id: 'instances', title: 'Instances', description: 'Count, find and swap instances', icon: 'component', group: 'Swap', view: Instances },
    { id: 'fonts', title: 'Fonts', description: 'List and replace fonts everywhere', icon: 'text', group: 'Swap', view: Fonts },
    { id: 'colors', title: 'Colours', description: 'Replace, merge and swap colours', icon: 'palette', group: 'Swap', view: Colors },
    { id: 'clean', title: 'Clean', description: 'Remove what should not ship', icon: 'wand', group: 'Clean up', view: Clean },
    { id: 'arrange', title: 'Arrange', description: 'Lay frames out in a tidy grid', icon: 'layout', group: 'Clean up', view: Arrange },
  ],
});
