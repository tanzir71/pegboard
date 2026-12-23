// UI entry. Runs in the plugin iframe.
import './styles.css';
import { mountSuite } from '@ofp/kit';
import { Blobs } from './tools/blobs.ui';
import { Charts } from './tools/charts.ui';
import { Flows } from './tools/flows.ui';
import { Isometric } from './tools/isometric.ui';
import { Patterns } from './tools/patterns.ui';
import { QrCodes } from './tools/qr.ui';

mountSuite({
  name: 'Pegboard Draw',
  tagline: 'Everything lands on the canvas as editable vectors.',
  tools: [
    { id: 'charts', title: 'Charts', description: 'Bar, line, area, scatter and donut from data', icon: 'chart', group: 'Data and diagrams', view: Charts },
    { id: 'flows', title: 'Flows', description: 'Connect layers with arrows that reroute', icon: 'flow', group: 'Data and diagrams', view: Flows },
    { id: 'qr', title: 'QR codes', description: 'Vector QR codes for links, Wi-Fi and contacts', icon: 'qr', group: 'Data and diagrams', view: QrCodes },
    { id: 'blobs', title: 'Blobs and waves', description: 'Organic shapes from a seed', icon: 'wave', group: 'Shapes and texture', view: Blobs },
    { id: 'patterns', title: 'Patterns', description: 'Tileable dots, grids and lines', icon: 'grid', group: 'Shapes and texture', view: Patterns },
    { id: 'isometric', title: 'Isometric', description: 'Turn flat layers into isometric planes', icon: 'cube', group: 'Shapes and texture', view: Isometric },
  ],
});
