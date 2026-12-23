// The saved style guide, one row that opens into its fields. The same guide is used by Rewrite, Translate and Proofread.
import { useState } from 'preact/hooks';
import { Button, IconTile, Row, TextArea, Toggle, useStored } from '@ofp/kit';
import { EMPTY_GUIDE, STYLE_GUIDE_KEY, guideSummary, hasGuide, type StyleGuide } from '../lib/style-guide';

export function useStyleGuide(): [StyleGuide, (next: StyleGuide) => void] {
  const [stored, setStored] = useStored<StyleGuide>(STYLE_GUIDE_KEY, EMPTY_GUIDE);
  return [{ ...EMPTY_GUIDE, ...stored }, setStored];
}

export function StyleGuideRow(props: { guide: StyleGuide; onChange: (next: StyleGuide) => void; disabled?: boolean }) {
  const { guide } = props;
  const [open, setOpen] = useState(false);
  const saved = hasGuide(guide);
  const patch = (next: Partial<StyleGuide>) => props.onChange({ ...guide, ...next });
  return (
    <>
      <Row
        lead={<IconTile icon="tone" tone="neutral" />}
        title="Style guide"
        sub={saved ? (guide.on ? guideSummary(guide) : 'Switched off') : 'Voice and words, for Rewrite, Translate and Proofread'}
        hint={saved ? guideSummary(guide) : undefined}
        trail={
          <Button size="s" disabled={props.disabled} onClick={() => setOpen(!open)}>
            {open ? 'Done' : saved ? 'Edit' : 'Add'}
          </Button>
        }
      />
      {open && (
        <div class="copy-under">
          <TextArea label="Voice" rows={2} value={guide.voice} placeholder="Warm and direct. Short sentences, no jargon." onInput={(voice) => patch({ voice })} />
          <TextArea label="Words to use" rows={2} value={guide.use} placeholder="sign in, basket, delivery" onInput={(use) => patch({ use })} />
          <TextArea label="Words to avoid" rows={2} value={guide.avoid} placeholder="log in, cart, utilise" onInput={(avoid) => patch({ avoid })} />
          <Toggle label="Use it in Rewrite, Translate and Proofread" checked={guide.on} onChange={(on) => patch({ on })} />
        </div>
      )}
    </>
  );
}
