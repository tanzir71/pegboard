// UI entry. Runs in the plugin iframe.
import './styles.css';
import { mountSuite } from '@ofp/kit';
import { Blobs } from './tools/blobs.ui';
import { Charts } from './tools/charts.ui';
import { Flows } from './tools/flows.ui';
import { Isometric } from './tools/isometric.ui';
import { Patterns } from './tools/patterns.ui';
import { Polygons } from './tools/polygons.ui';
import { QrCodes } from './tools/qr.ui';

mountSuite({
  name: 'Pegboard Draw',
  tagline: 'Lands as vectors you can edit, or as an image fill.',
  tools: [
    { id: 'charts', title: 'Charts', description: '32 types, from data you can edit again later', icon: 'chart', group: 'Data and diagrams', view: Charts },
    { id: 'flows', title: 'Flows', description: 'Arrows that follow the layers they connect', icon: 'flow', group: 'Data and diagrams', view: Flows },
    { id: 'qr', title: 'QR codes', description: 'Styled codes with a logo, one or a whole list', icon: 'qr', group: 'Data and diagrams', view: QrCodes },
    { id: 'blobs', title: 'Blobs and waves', description: 'Blobs, waves and peaks from a seed', icon: 'wave', group: 'Shapes and texture', view: Blobs },
    { id: 'patterns', title: 'Patterns', description: '150 seamless tiles, from polka dots to plaids', icon: 'grid-dots', group: 'Shapes and texture', view: Patterns },
    { id: 'polygons', title: 'Polygon backgrounds', description: 'Low-poly triangles and Voronoi cells', icon: 'triangle', group: 'Shapes and texture', view: Polygons },
    { id: 'isometric', title: 'Isometric', description: 'Layers on isometric planes, boxes and grids', icon: 'cube', group: 'Shapes and texture', view: Isometric },
  ],
});
