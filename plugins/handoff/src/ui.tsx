// UI entry. Runs in the plugin iframe.
import { Badge, Card, mountSuite, selectionLabel, useSelection } from '@ofp/kit';
import { sentenceCase } from '@ofp/shared';
import { LayerTile } from './components/parts';
import './styles.css';
import { Assets } from './tools/assets.ui';
import { Code } from './tools/code.ui';
import { Email } from './tools/email.ui';
import { Inspect } from './tools/inspect.ui';
import { Notes } from './tools/notes.ui';
import { Specs } from './tools/specs.ui';
import { Variants } from './tools/variants.ui';

/** What the tools will read: the current selection, at the top of the tool list. */
function Selected() {
  const selection = useSelection();
  const type = selection.types[0] ?? '';
  const one = selection.count === 1;
  return (
    <div class="handoff-layer">
      <Card row>
        <LayerTile type={selection.count > 0 ? type : ''} />
        <span class="k-crow-text">
          <span class="k-crow-title">{selection.count === 0 ? 'Select a layer' : selectionLabel(selection)}</span>
          <span class="k-crow-sub">{selection.count === 0 ? 'Every tool here reads the selection' : one ? `Page “${selection.pageName}”` : selection.names.join(', ')}</span>
        </span>
        {one && type !== '' && <Badge kind={/COMPONENT|INSTANCE/.test(type) ? 'component' : 'neutral'}>{sentenceCase(type)}</Badge>}
      </Card>
    </div>
  );
}

mountSuite({
  home: Selected,
  name: 'Pegboard Handoff',
  tagline: 'Code and specs are generated on your machine.',
  tools: [
    { id: 'code', title: 'Code', description: 'HTML, Tailwind, React, Vue and Svelte from a layer', icon: 'code', group: 'Read', view: Code },
    { id: 'inspect', title: 'Inspect', description: 'Measurements and code values without Dev Mode', icon: 'ruler', group: 'Read', view: Inspect },
    { id: 'specs', title: 'Specs', description: 'Write up a component, or redline a frame', icon: 'scan', group: 'Document', view: Specs },
    { id: 'variants', title: 'Variants', description: 'Lay a component set out as a labelled table', icon: 'table', group: 'Document', view: Variants },
    { id: 'notes', title: 'Notes', description: 'Numbered notes for developers, kept on the layers', icon: 'note', group: 'Document', view: Notes },
    { id: 'email', title: 'Email', description: 'HTML email from a frame, and blocks to start one', icon: 'mail', group: 'Deliver', view: Email },
    { id: 'assets', title: 'Asset list', description: 'Everything marked for export, in one ZIP', icon: 'list', group: 'Deliver', view: Assets },
  ],
});
