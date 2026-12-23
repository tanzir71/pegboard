// Mockups that are already on the canvas: which of them show a frame that has changed since, and all of them made again in one go.
import { useState } from 'preact/hooks';
import { Badge, Body, Button, Footer, IconTile, Notice, Progress, Row, useToast } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../../client';
import type { PlacedInfo } from '../../tools/mockups.main';
import { errorText } from '../hooks';
import { GONE, remake } from './make';

const KIND = { solid: '3D', photo: 'On a photo', flat: 'Flat' };

export function PlacedPanel(props: { placed: ReadonlyArray<PlacedInfo>; changed: { [id: string]: boolean } | null; onDone: () => void }) {
  const toast = useToast();
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState<Array<{ name: string; reason: string }>>([]);
  const { placed, changed } = props;
  const stale = placed.filter((p) => changed && changed[p.id]);
  // With nothing changed the button still works: a picture may have been swapped by hand.
  const todo = stale.length > 0 ? stale : placed.filter((p) => p.sources.length > 0);

  const update = async () => {
    if (progress !== null) return;
    setProgress(0);
    const bad: Array<{ name: string; reason: string }> = [];
    let done = 0;
    for (let i = 0; i < todo.length; i++) {
      try {
        const res = await remake(todo[i], (v) => setProgress((i + v) / todo.length));
        if (res.ok) done++;
        else bad.push({ name: todo[i].name, reason: res.reason });
      } catch (err) {
        bad.push({ name: todo[i].name, reason: errorText(err) });
      }
      setProgress((i + 1) / todo.length);
    }
    if (done > 0) await client.call('mockups.commit');
    setFailed(bad);
    setProgress(null);
    toast(done > 0 ? `Updated ${pluralize(done, 'mockup')}` : 'Nothing was updated', done === 0);
    props.onDone();
  };

  const state = (p: PlacedInfo) => {
    if (p.sources.length === 0) return <Badge kind="warn">Frame gone</Badge>;
    if (!changed) return undefined;
    return changed[p.id] ? <Badge kind="info">Frame changed</Badge> : <Badge kind="neutral">Up to date</Badge>;
  };

  return (
    <>
      <Body>
        {progress !== null && <Progress value={progress} />}
        {failed.length > 0 && <Notice kind="warn">{failed.map((f) => `${f.name}: ${f.reason}`).join(' ')}</Notice>}
        <div class="k-stack">
          {placed.map((p) => (
            <Row key={p.id} title={p.name} sub={p.sources.length > 0 ? `${KIND[p.mode]} from ${p.sources.map((s) => s.name).join(', ')}` : GONE} lead={<IconTile icon={p.mode === 'photo' ? 'image' : p.mode === 'solid' ? 'cube' : 'phone'} tone="neutral" />} trail={state(p)} />
          ))}
        </div>
      </Body>
      <Footer meta={changed ? `${stale.length} of ${placed.length} changed` : 'Looking for changes'}>
        <Button variant="primary" disabled={progress !== null || todo.length === 0} onClick={update}>
          {`Update ${pluralize(todo.length, 'mockup')}`}
        </Button>
      </Footer>
    </>
  );
}
