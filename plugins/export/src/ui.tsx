// UI entry. Runs in the plugin iframe.
import { mountSuite } from '@ofp/kit';
import { SelectionCard } from './components/SelectionCard';
import './styles.css';
import { Batch } from './tools/batch.ui';
import { Combine } from './tools/combine.ui';
import { Compare } from './tools/compare.ui';
import { Compress } from './tools/compress.ui';
import { DeckImport } from './tools/deck.ui';
import { Favicons } from './tools/favicons.ui';
import { Resize } from './tools/resize.ui';
import { Saved } from './tools/saved.ui';
import { Shots } from './tools/shots.ui';

mountSuite({
  home: SelectionCard,
  name: 'Pegboard Export',
  tagline: 'Files are made on your machine. Nothing is uploaded.',
  tools: [
    { id: 'combine', title: 'One file', description: 'Many frames to one PDF, PowerPoint, GIF or picture', icon: 'layers', group: 'Sets of frames', view: Combine },
    { id: 'shots', title: 'Portfolio shots', description: 'Your screens in layouts for Dribbble and Behance', icon: 'layout', group: 'Sets of frames', view: Shots },
    { id: 'saved', title: 'Saved exports', description: 'Run the same export again in one click', icon: 'history', group: 'Sets of frames', view: Saved },
    { id: 'deck', title: 'PowerPoint to frames', description: 'Slides as frames you can edit', icon: 'slides', group: 'Sets of frames', view: DeckImport },
    { id: 'batch', title: 'Batch export', description: 'Every size and name in one pass', icon: 'images', group: 'Images', view: Batch },
    { id: 'resize', title: 'Resize', description: 'One design fitted to social posts, ads and stores', icon: 'crop', group: 'Images', view: Resize },
    { id: 'compress', title: 'Compress', description: 'Smaller PNG, JPG and WebP exports', icon: 'image-down', group: 'Images', view: Compress },
    { id: 'favicons', title: 'Favicons', description: 'The full icon set and the HTML for it', icon: 'panel-top', group: 'Images', view: Favicons },
    { id: 'compare', title: 'Compare', description: 'Check the build against the design', icon: 'git-compare', group: 'Check', view: Compare },
  ],
});
