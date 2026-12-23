// UI entry. Runs in the plugin iframe.
import { mountSuite } from '@ofp/kit';
import { Gallery } from './components/Gallery';
import './styles.css';
import { Filters } from './tools/filters.ui';
import { Mesh } from './tools/mesh.ui';
import { Noise } from './tools/noise.ui';
import { Shadows } from './tools/shadows.ui';
import { Trace } from './tools/trace.ui';

mountSuite({
  name: 'Pegboard Image',
  tagline: 'Pixels are processed on your machine. Nothing is uploaded.',
  gallery: Gallery,
  tools: [
    { id: 'trace', title: 'Trace', description: 'Turn an image into editable vectors', icon: 'spline', group: 'Work on an image', view: Trace },
    { id: 'filters', title: 'Filters', description: 'Adjust, dither and duotone without leaving the file', icon: 'sliders', group: 'Work on an image', view: Filters },
    { id: 'noise', title: 'Noise', description: 'Grain and texture as a seamless tile', icon: 'sparkle', group: 'Make from scratch', view: Noise },
    { id: 'mesh', title: 'Mesh gradients', description: 'Soft multi-point gradients as an image', icon: 'blend', group: 'Make from scratch', view: Mesh },
    { id: 'shadows', title: 'Shadows', description: 'Layered shadows that look natural', icon: 'layers', group: 'Make from scratch', view: Shadows },
  ],
});
