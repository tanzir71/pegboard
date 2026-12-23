// The Main tab: move the main component to the selected instance, or keep one of several copies of a component.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Empty, Footer, Progress, Row, SectionHeader, Segmented, Thumb, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { client } from '../../client';
import { countOf, dots, formatCount } from '../../lib/labels';
import type { MainScan } from '../../tools/components.main';
import { percent, useThumbs } from './thumbs';

type Where = 'page' | 'file';
const WHERE: ReadonlyArray<Option<Where>> = [
  { value: 'page', label: 'This page' },
  { value: 'file', label: 'Whole file' },
];

export function Mains() {
  const sel = useSelection();
  const toast = useToast();
  const [where, setWhere] = useStored<Where>('components.mainScope', 'page');
  const [scan, setScan] = useState<MainScan | null>(null);
  /** What the button does: move the main component to the selection, or keep one copy of a group. */
  const [action, setAction] = useState<{ kind: 'move' } | { kind: 'keep'; group: number; id: string } | null>(null);
  const [busy, setBusy] = useState(true);
  const [progress, setProgress] = useState<number | undefined>(undefined);
  const [version, setVersion] = useState(0);
  const turn = useRef(0);

  const read = () => {
    const mine = ++turn.current;
    setBusy(true);
    setProgress(undefined);
    return client.call('components.mains', { scope: where }).then(
      (next) => {
        if (mine !== turn.current) return;
        setScan(next);
        setVersion((v) => v + 1);
        setAction(next.picked && !next.picked.library ? { kind: 'move' } : next.copies.length > 0 ? { kind: 'keep', group: 0, id: next.copies[0].mains[0].id } : null);
        setBusy(false);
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
  }, [where, sel]);

  const picked = scan ? scan.picked : null;
  const copies = scan ? scan.copies : [];
  const ids: string[] = picked ? [picked.id] : [];
  for (const group of copies.slice(0, 12)) for (const main of group.mains) ids.push(main.id);
  const thumbs = useThumbs(ids, version);
  const group = action && action.kind === 'keep' ? copies[action.group] : null;
  const others = group && action && action.kind === 'keep' ? group.mains.filter((m) => m.id !== action.id) : [];
  const switching = others.reduce((n, m) => n + m.instances, 0);

  const run = async () => {
    if (!action) return;
    setBusy(true);
    setProgress(undefined);
    try {
      if (action.kind === 'move' && picked) {
        const done = await client.call('components.moveMain', { instance: picked.id });
        toast(dots([done.moved ? 'The main component is here now' : 'The main component took this look, and stays where it was', `${countOf(done.kept, 'instance')} linked`, done.refused > 0 && `${countOf(done.refused, 'setting')} not kept`]), done.refused > 0);
      } else if (action.kind === 'keep') {
        const done = await client.call('components.keep', { keep: action.id, others: others.map((m) => m.id) });
        toast(dots([`Linked ${countOf(done.linked, 'instance')}`, done.replaced > 0 && `${countOf(done.replaced, 'copy', 'copies')} became an instance`, done.left > 0 && `${countOf(done.left, 'copy', 'copies')} left without instances`, done.failed > 0 && `${done.failed} could not switch`]), done.failed > 0);
      }
      await read();
    } catch (err) {
      toast((err as Error).message, true);
      setBusy(false);
    }
  };

  let meta = 'Looking for copies';
  if (scan) meta = `${countOf(copies.length, 'component')} with copies`;
  if (action && action.kind === 'move' && picked) meta = `${countOf(picked.instances, 'instance')} stay linked`;
  else if (group) meta = dots([`${countOf(switching, 'instance')} switch`, group.set ? `${countOf(others.length, 'set')} left unused` : `${countOf(others.length, 'copy', 'copies')} become instances`]);

  return (
    <>
      <Body flush>
        <div class="k-pad">
          <Segmented value={where} options={WHERE} onChange={setWhere} />
          {busy && <Progress value={progress} />}
        </div>
        <SectionHeader inset title="Selected instance" />
        {picked ? (
          <Row
            lead={<Thumb src={thumbs[picked.id] || undefined} icon="component" size={28} contain />}
            title={picked.name}
            sub={picked.library ? 'From a library, so its main can only change there' : 'Can take over as the main component'}
            selected={!!action && action.kind === 'move'}
            onClick={picked.library ? undefined : () => setAction({ kind: 'move' })}
            trail={picked.library ? undefined : <Badge>{countOf(picked.instances, 'instance')}</Badge>}
          />
        ) : (
          <Row lead={<Thumb icon="pointer" size={28} />} title="No instance selected" sub="Select one to make it the main component" />
        )}
        {copies.map((g, i) => (
          <div key={g.mains[0].id}>
            <SectionHeader inset title={g.name} meta={`${g.mains.length} ${g.set ? 'sets' : 'copies'}`} />
            {g.mains.map((m) => {
              const keep = !!action && action.kind === 'keep' && action.group === i && action.id === m.id;
              return (
                <Row
                  key={m.id}
                  lead={<Thumb src={thumbs[m.id] || undefined} icon="component" size={28} contain />}
                  title={m.name}
                  sub={dots([countOf(m.instances, 'instance'), where === 'file' && m.page, m.sure < 0.995 && `${percent(m.sure)} alike`])}
                  hint={`Keep ${m.name} and link the others to it`}
                  selected={keep}
                  onClick={() => setAction({ kind: 'keep', group: i, id: m.id })}
                  trail={
                    keep ? (
                      <Badge kind="info">Keep</Badge>
                    ) : (
                      <Button size="s" onClick={() => client.call('tidy.focus', { ids: [m.id] }).catch(() => undefined)}>
                        Show
                      </Button>
                    )
                  }
                />
              );
            })}
          </div>
        ))}
        {!busy && scan && copies.length === 0 && <Empty icon="copy-check" title="No component exists twice" hint="Components with the same name and layers are listed here, so one can take over the others." />}
      </Body>
      <Footer meta={meta}>
        <Button variant="primary" disabled={busy || !action} onClick={run}>
          {action && action.kind === 'keep' ? `Link ${formatCount(switching + (group && !group.set ? others.length : 0))}` : 'Move main here'}
        </Button>
      </Footer>
    </>
  );
}
