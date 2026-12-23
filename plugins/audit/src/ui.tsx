// UI entry. Runs in the plugin iframe.
import { mountSuite } from '@ofp/kit';
import { Annotate } from './tools/annotate.ui';
import { Contrast } from './tools/contrast.ui';
import { FocusOrder } from './tools/focus.ui';
import { Lint } from './tools/lint.ui';
import { Palette } from './tools/palette.ui';
import { Report } from './tools/report.ui';
import { Touch } from './tools/touch.ui';
import { TypeAudit } from './tools/type.ui';
import { Vision } from './tools/vision.ui';
import './styles.css';

mountSuite({
  name: 'Pegboard Audit',
  tagline: 'Checks run on your machine. Nothing is uploaded.',
  tools: [
    { id: 'report', title: 'Report', description: 'Every check at once, as one page to share', icon: 'list-checks', group: 'Overview', view: Report },
    { id: 'contrast', title: 'Contrast', description: 'Text, icons and borders against WCAG', icon: 'contrast', group: 'Accessibility', view: Contrast },
    { id: 'palette', title: 'Palette contrast', description: 'Every colour against every other, with levels', icon: 'palette', group: 'Accessibility', view: Palette },
    { id: 'touch', title: 'Touch targets', description: 'Buttons and links that are too small', icon: 'touch', group: 'Accessibility', view: Touch },
    { id: 'focus', title: 'Focus order', description: 'Number the tab order on a frame', icon: 'focus', group: 'Accessibility', view: FocusOrder },
    { id: 'vision', title: 'Vision', description: 'A frame with colour blindness and low vision', icon: 'eye', group: 'Accessibility', view: Vision },
    { id: 'annotate', title: 'Annotations', description: 'Landmarks, headings and alt text for handoff', icon: 'notes', group: 'Accessibility', view: Annotate },
    { id: 'lint', title: 'Lint', description: 'Layers that break your system', icon: 'shield', group: 'Consistency', view: Lint },
    { id: 'type', title: 'Type audit', description: 'Every size and weight in use, counted', icon: 'type-size', group: 'Consistency', view: TypeAudit },
  ],
});
