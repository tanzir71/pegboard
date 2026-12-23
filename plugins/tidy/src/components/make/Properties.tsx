// The Properties tab: text and visibility that instances changed by hand, turned into component properties.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Body, Button, Empty, Footer, Progress, SectionHeader, Segmented, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { client } from '../../client';
import { countOf, dots } from '../../lib/labels';
import type { PropertyScan } from '../../tools/components.main';
import { PropertyLine } from './Sets';

type Where = 'page' | 'selection';
const WHERE: ReadonlyArray<Option<Where>> = [
  { value: 'page', label: 'This page' },
  { value: 'selection', label: 'Selection' },
];

export function Properties() {
  const sel = useSelection();
  const toast = useToast();
  const [where, setWhere] = useStored<Where>('components.scope', 'page');
  const [scan, setScan] = useState<PropertyScan | null>(null);
  const [choices, setChoices] = useState<Record<string, { on: boolean; name: string }>>({});
  const [busy, setBusy] = useState(true);
  const [progress, setProgress] = useState<number | undefined>(undefined);
  const turn = useRef(0);

  const read = () => {
    const mine = ++turn.current;
    setBusy(true);
    setProgress(undefined);
    return client.call('components.propsScan', { scope: where }).then(
      (next) => {
        if (mine !== turn.current) return;
        setScan(next);
        setChoices({});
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
  }, [where, where === 'selection' ? sel : null]);

  const components = scan ? scan.components : [];
  const rows = components.map((c) => ({ component: c, items: c.proposals.map((p, i) => ({ p, key: `${c.id} ${i}`, choice: choices[`${c.id} ${i}`] || { on: true, name: p.name } })) }));
  const wanted = rows.reduce<Array<{ owner: string; kind: 'text' | 'toggle'; name: string; targets: Array<{ component: string; path: number[] }> }>>(
    (out, row) => out.concat(row.items.filter((i) => i.choice.on && i.choice.name.trim() !== '').map((i) => ({ owner: row.component.id, kind: i.p.kind, name: i.choice.name.trim(), targets: i.p.targets }))),
    [],
  );

  const add = async () => {
    setBusy(true);
    try {
      const done = await client.call('components.addProps', { items: wanted });
      toast(dots([`Added ${countOf(done.added, 'property', 'properties')}`, done.failed > 0 && `${done.failed} could not be added`]), done.failed > 0);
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
          <Segmented value={where} options={WHERE} onChange={setWhere} />
          {busy && <Progress value={progress} />}
        </div>
        {!busy && scan && rows.length === 0 && (
          <Empty
            icon="sliders"
            title={where === 'selection' ? 'Nothing to turn into a property' : 'Every difference is a property already'}
            hint={where === 'selection' ? 'Select a component or one of its instances.' : 'Text that instances changed by hand, and layers they hid, show up here.'}
          />
        )}
        {rows.map((row) => (
          <div key={row.component.id}>
            <SectionHeader inset title={row.component.name} meta={countOf(row.component.instances, 'instance')} />
            <div class="tidy-block">
              {row.items.map((i) => (
                <PropertyLine key={i.key} kind={i.p.kind} values={i.p.values} shown={i.p.shown} total={i.p.total} choice={i.choice} onChange={(next) => setChoices({ ...choices, [i.key]: next })} />
              ))}
            </div>
          </div>
        ))}
      </Body>
      <Footer meta={scan ? dots([countOf(components.length, 'component'), scan.unused > 0 && `${scan.unused} without instances`]) : 'Comparing instances'}>
        <Button variant="primary" disabled={busy || wanted.length === 0} onClick={add}>
          Add {wanted.length > 0 ? countOf(wanted.length, 'property', 'properties') : 'properties'}
        </Button>
      </Footer>
    </>
  );
}
