// UI entry. Runs in the plugin iframe.
import { useEffect, useState } from 'preact/hooks';
import { Stats, mountSuite } from '@ofp/kit';
import { client } from './client';
import { groupThousands } from './lib/generate';
import { sheetStats } from './lib/sheet';
import './styles.css';
import { FindReplace } from './tools/find.ui';
import { RightToLeft } from './tools/mirror.ui';
import { Populate } from './tools/populate.ui';
import { Proofread } from './tools/proofread.ui';
import { PseudoLocalize } from './tools/pseudo.ui';
import { Rewrite } from './tools/rewrite.ui';
import { TextSheet } from './tools/sheet.ui';
import { Tables } from './tools/tables.ui';
import { Translate } from './tools/translate.ui';

/** How much text the page holds, at the top of the tool list. */
function PageSummary() {
  const [counts, setCounts] = useState<{ strings: number; frames: number; words: number } | null>(null);
  useEffect(() => {
    client.call('sheet.read', { scope: 'page', skipHidden: true, includeInstances: true }).then(
      (read) => {
        const stats = sheetStats(read.rows);
        setCounts({ strings: stats.layers, frames: read.frames, words: stats.words });
      },
      () => undefined,
    );
  }, []);
  if (!counts) return null;
  return (
    <Stats
      items={[
        { figure: groupThousands(counts.strings), label: counts.strings === 1 ? 'string' : 'strings' },
        { figure: groupThousands(counts.frames), label: counts.frames === 1 ? 'frame' : 'frames' },
        { figure: groupThousands(counts.words), label: counts.words === 1 ? 'word' : 'words' },
      ]}
    />
  );
}

mountSuite({
  home: PageSummary,
  name: 'Pegboard Copy',
  tagline: 'Your text stays in the file unless you send it to a model yourself.',
  tools: [
    { id: 'populate', title: 'Populate', description: 'Text, images and variants from data', icon: 'database', group: 'Fill', view: Populate },
    { id: 'tables', title: 'Tables', description: 'Paste a spreadsheet, get an auto-layout table', icon: 'table', group: 'Fill', view: Tables },
    { id: 'find', title: 'Find and replace', description: 'Text, properties, styles and variables', icon: 'replace', group: 'Edit', view: FindReplace },
    { id: 'sheet', title: 'Text sheet', description: 'Edit all text in Excel and bring it back', icon: 'file-text', group: 'Edit', view: TextSheet },
    { id: 'proofread', title: 'Proofread', description: 'Spelling and grammar, with reasons', icon: 'spellcheck', group: 'Edit', view: Proofread },
    { id: 'rewrite', title: 'Rewrite', description: 'Shorter, clearer or in another tone, to pick from', icon: 'rewrite', group: 'Edit', view: Rewrite },
    { id: 'translate', title: 'Translate', description: 'Your frames in 172 languages', icon: 'languages', group: 'Languages', view: Translate },
    { id: 'mirror', title: 'Right to left', description: 'Turn a layout around for Arabic or Hebrew', icon: 'mirror', group: 'Languages', view: RightToLeft },
    { id: 'pseudo', title: 'Pseudo-localize', description: 'Stress-test layouts before translation', icon: 'scaling', group: 'Languages', view: PseudoLocalize },
  ],
});
