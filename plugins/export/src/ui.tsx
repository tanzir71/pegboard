// UI entry. Runs in the plugin iframe.
import { mountSuite } from '@ofp/kit';
import { SelectionCard } from './components/SelectionCard';
import './styles.css';
import { Batch } from './tools/batch.ui';
import { Compare } from './tools/compare.ui';
import { Compress } from './tools/compress.ui';
import { Favicons } from './tools/favicons.ui';
import { Pdf } from './tools/pdf.ui';
import { Slides } from './tools/slides.ui';

mountSuite({
  home: SelectionCard,
  name: 'Pegboard Export',
  tagline: 'Files are made on your machine. Nothing is uploaded.',
  tools: [
    { id: 'compress', title: 'Compress', description: 'Smaller PNG, JPG and WebP exports', icon: 'image-down', group: 'Images', view: Compress },
    { id: 'batch', title: 'Batch export', description: 'Every size and name in one pass', icon: 'images', group: 'Images', view: Batch },
    { id: 'favicons', title: 'Favicons', description: 'The full icon set and the HTML for it', icon: 'panel-top', group: 'Images', view: Favicons },
    { id: 'pdf', title: 'PDF', description: 'One compact PDF from many frames', icon: 'file-down', group: 'Documents', view: Pdf },
    { id: 'slides', title: 'Slides', description: 'Frames to an editable PowerPoint file', icon: 'slides', group: 'Documents', view: Slides },
    { id: 'compare', title: 'Compare', description: 'Check the build against the design', icon: 'git-compare', group: 'Check', view: Compare },
  ],
});
