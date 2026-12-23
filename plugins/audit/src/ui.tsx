// UI entry. Runs in the plugin iframe.
import { mountSuite } from '@ofp/kit';
import { Contrast } from './tools/contrast.ui';
import { FocusOrder } from './tools/focus.ui';
import { Lint } from './tools/lint.ui';
import { Touch } from './tools/touch.ui';
import { TypeAudit } from './tools/type.ui';
import { Vision } from './tools/vision.ui';
import './styles.css';

mountSuite({
  name: 'Pegboard Audit',
  tagline: 'Checks run on your machine. Nothing is uploaded.',
  tools: [
    { id: 'contrast', title: 'Contrast', description: 'WCAG AA and AAA for every text layer', icon: 'contrast', group: 'Accessibility', view: Contrast },
    { id: 'touch', title: 'Touch targets', description: 'Buttons and links that are too small', icon: 'touch', group: 'Accessibility', view: Touch },
    { id: 'focus', title: 'Focus order', description: 'Number the tab order on a frame', icon: 'focus', group: 'Accessibility', view: FocusOrder },
    { id: 'vision', title: 'Vision', description: 'See a frame as colour-blind people do', icon: 'eye', group: 'Accessibility', view: Vision },
    { id: 'lint', title: 'Lint', description: 'Layers that break your system', icon: 'shield', group: 'Consistency', view: Lint },
    { id: 'type', title: 'Type audit', description: 'Every size and weight in use, counted', icon: 'type-size', group: 'Consistency', view: TypeAudit },
  ],
});
