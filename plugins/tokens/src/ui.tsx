// UI entry. Runs in the plugin iframe.
import { useEffect, useState } from 'preact/hooks';
import { Stats, mountSuite } from '@ofp/kit';
import { client } from './client';
import type { TokenSummary } from './lib/model';
import './styles.css';
import { BulkEdit } from './tools/bulk.ui';
import { ExportTokens } from './tools/export.ui';
import { ImportTokens } from './tools/import.ui';
import { Modes } from './tools/modes.ui';
import { Rebind } from './tools/rebind.ui';
import { Scales } from './tools/scales.ui';
import { StylesToVariables } from './tools/styles.ui';
import { Usage } from './tools/usage.ui';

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
    { id: 'import', title: 'Import tokens', description: 'JSON or CSS into variables and styles', icon: 'download', group: 'In and out', view: ImportTokens },
    { id: 'scales', title: 'Scales', description: 'Colour, type, spacing and shadow scales', icon: 'chart-bar', group: 'Create', view: Scales },
    { id: 'styles', title: 'Styles to variables', description: 'Turn colour styles into variables', icon: 'swatches', group: 'Create', view: StylesToVariables },
    { id: 'bulk', title: 'Bulk edit', description: 'Rename, recolour and change many at once', icon: 'table', group: 'Edit', view: BulkEdit },
    { id: 'modes', title: 'Modes', description: 'Compare, arrange, copy and generate modes', icon: 'contrast', group: 'Edit', view: Modes },
    { id: 'usage', title: 'Usage', description: 'What uses each one, unused and duplicates', icon: 'search', group: 'Clean up', view: Usage },
    { id: 'rebind', title: 'Rebind', description: 'Bind raw values, swap what is bound', icon: 'link', group: 'Clean up', view: Rebind },
  ],
});
