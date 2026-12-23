// The Reattach tab: frames that were instances once, or look and are named like a component, and what putting them back costs.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Empty, Footer, Progress, Row, Segmented, Thumb, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { client } from '../../client';
import { LongList } from '../LongList';
import { countOf, dots, formatCount } from '../../lib/labels';
import type { Scope } from '../../sandbox';
import type { DetachedRow } from '../../tools/components.main';
import { percent, useThumbs } from './thumbs';

const SCOPES: ReadonlyArray<Option<Scope>> = [
  { value: 'selection', label: 'Selection' },
  { value: 'page', label: 'This page' },
  { value: 'file', label: 'Whole file' },
];

export function Attach() {
  const sel = useSelection();
  const toast = useToast();
  const [scope, setScope] = useStored<Scope>('components.attachScope', 'page');
  const [rows, setRows] = useState<DetachedRow[] | null>(null);
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(true);
  const [progress, setProgress] = useState<number | undefined>(undefined);
  const [version, setVersion] = useState(0);
  const turn = useRef(0);

  const read = () => {
    const mine = ++turn.current;
    setBusy(true);
    setProgress(undefined);
    return client.call('components.detached', { scope }).then(
      (next) => {
        if (mine !== turn.current) return;
        setRows(next);
        const start: Record<string, boolean> = {};
        // What Figma remembers is ticked. A likeness is only ticked when it is a close one.
        for (const row of next) if (row.why === 'name' ? row.sure < 0.85 : row.sure < 0.5) start[row.id] = true;
        setOff(start);
        setBusy(false);
        setVersion((v) => v + 1);
      },
      (err: Error) => {
        if (mine !== turn.current) return;
        setBusy(false);
        toast(err.message, true);
      },
    );
  };
  useEffect(() => client.on<{ done: number; total: number }>('components.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : undefined)), []);
  useEffect(() => {
    read();
  }, [scope, scope === 'selection' ? sel : null]);

  const list = rows || [];
  const ticked = list.filter((r) => !off[r.id]);
  const thumbs = useThumbs(list.slice(0, 40).map((r) => r.id), version);
  const loses = ticked.reduce((n, r) => n + r.loses, 0);

  const attach = async () => {
    setBusy(true);
    setProgress(undefined);
    try {
      const done = await client.call('components.attach', { items: ticked.map((r) => ({ id: r.id, component: r.component.id })) });
      toast(
        dots([
          `Attached ${countOf(done.replaced, 'frame')}`,
          done.shifted > 0 && `${countOf(done.shifted, 'layer')} moved`,
          done.skipped.length > 0 && `${done.skipped.length} left as they are: ${done.skipped[0].why}`,
        ]),
        done.skipped.length > 0,
      );
      await read();
    } catch (err) {
      toast((err as Error).message, true);
      setBusy(false);
    }
  };

  return (
    <>
      <Body flush>
        <div class="k-pad">
          <Segmented value={scope} options={SCOPES} onChange={setScope} />
          {busy && <Progress value={progress} />}
        </div>
        {!busy && rows && list.length === 0 && <Empty icon="link" title="No detached frames found" hint="Frames that were instances once, or that match a component by name and layers, are listed here." />}
        <LongList
          items={list}
          rowHeight={44}
          render={(r) => (
            <Row
              key={r.id}
              lead={<Thumb src={thumbs[r.id] || undefined} icon="frame" size={28} contain />}
              title={r.name}
              sub={dots([`to ${r.component.name}`, r.why === 'detached' ? 'was its instance' : 'same name', r.loses > 0 && `${r.loses} lost`, scope === 'file' && r.page])}
              hint={dots([r.path ? `${r.path} / ${r.name}` : r.name, r.component.remote && 'component from a library'])}
              checked={!off[r.id]}
              onCheck={(on) => setOff({ ...off, [r.id]: !on })}
              onClick={() => client.call('tidy.focus', { ids: [r.id] }).catch(() => undefined)}
              trail={<Badge kind={r.sure >= 0.9 ? 'pass' : r.sure >= 0.7 ? 'neutral' : 'warn'}>{percent(r.sure)}</Badge>}
            />
          )}
        />
      </Body>
      <Footer meta={rows ? dots([countOf(list.length, 'frame'), loses > 0 && `${formatCount(loses)} ${loses === 1 ? 'difference' : 'differences'} not kept`]) : 'Looking for detached frames'}>
        <Button variant="primary" disabled={busy || ticked.length === 0} onClick={attach}>
          Attach {ticked.length > 0 ? formatCount(ticked.length) : ''}
        </Button>
      </Footer>
    </>
  );
}
