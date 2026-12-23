// UI entry. Runs in the plugin iframe.
import { useEffect, useState } from 'preact/hooks';
import { Stats, mountSuite } from '@ofp/kit';
import { client } from './client';
import type { TokenSummary } from './lib/model';
import './styles.css';
import { ExportTokens } from './tools/export.ui';
import { ImportTokens } from './tools/import.ui';
import { Modes } from './tools/modes.ui';
import { Rebind } from './tools/rebind.ui';
import { Scales } from './tools/scales.ui';
import { StylesToVariables } from './tools/styles.ui';

/** What the file holds, at the top of the tool list. */
function FileSummary() {
  const [summary, setSummary] = useState<TokenSummary | null>(null);
  useEffect(() => {
    client.call('export.summary').then(setSummary, () => undefined);
  }, []);
  if (!summary) return null;
  const variables = summary.collections.reduce((sum, c) => sum + c.count, 0);
  return (
    <Stats
      items={[
        { figure: variables, label: variables === 1 ? 'variable' : 'variables' },
        { figure: summary.collections.length, label: summary.collections.length === 1 ? 'collection' : 'collections' },
        { figure: summary.textStyles, label: summary.textStyles === 1 ? 'text style' : 'text styles' },
      ]}
    />
  );
}

mountSuite({
  home: FileSummary,
  name: 'Pegboard Tokens',
  tagline: 'Runs on your machine. Token files never leave it.',
  tools: [
    { id: 'export', title: 'Export tokens', description: 'Variables and styles to JSON, CSS or Tailwind', icon: 'upload', group: 'In and out', view: ExportTokens },
    { id: 'import', title: 'Import tokens', description: 'JSON or CSS back into variables', icon: 'download', group: 'In and out', view: ImportTokens },
    { id: 'styles', title: 'Styles to variables', description: 'Turn colour styles into variables', icon: 'swatches', group: 'Create', view: StylesToVariables },
    { id: 'scales', title: 'Scales', description: 'Colour ramps, type and spacing scales', icon: 'chart-bar', group: 'Create', view: Scales },
    { id: 'modes', title: 'Modes', description: 'Compare, copy and generate modes', icon: 'contrast', group: 'Maintain', view: Modes },
    { id: 'rebind', title: 'Rebind', description: 'Find raw values that match a variable', icon: 'link', group: 'Maintain', view: Rebind },
  ],
});
