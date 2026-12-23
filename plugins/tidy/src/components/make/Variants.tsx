// The Variants tab: components that share a name as a table of properties and values, combined into one set.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Checkbox, Chips, Empty, Field, Footer, IconButton, Notice, Progress, Thumb, useSelection, useToast, type ChipOption } from '@ofp/kit';
import { client } from '../../client';
import { countOf, formatCount } from '../../lib/labels';
import { conflicts, planVariants, variantGroups, type VariantPlan } from '../../lib/variants';
import type { LooseComponent } from '../../tools/components.main';
import { useThumbs } from './thumbs';

const PICKED = ' selected';
const MAX_ROWS = 200;

export function Variants() {
  const sel = useSelection();
  const toast = useToast();
  const [loose, setLoose] = useState<LooseComponent[] | null>(null);
  const [group, setGroup] = useState('');
  const [plan, setPlan] = useState<VariantPlan | null>(null);
  const [left, setLeft] = useState<Record<string, boolean>>({});
  const [grid, setGrid] = useState(true);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  const read = () =>
    client.call('components.loose').then(
      (next) => {
        setLoose(next);
        setVersion((v) => v + 1);
      },
      (err: Error) => toast(err.message, true),
    );
  useEffect(() => {
    read();
  }, [sel]);

  const groups = useMemo(() => {
    const all = loose || [];
    const picked = all.filter((c) => c.picked);
    const named = variantGroups(all);
    return (picked.length > 1 ? [{ name: PICKED, parts: picked }] : []).concat(named.map((g) => ({ name: g.name, parts: g.parts.map((p) => all.filter((c) => c.id === p.id)[0]) })));
  }, [loose]);
  const current = groups.filter((g) => g.name === group)[0] || groups[0] || null;
  const signature = current ? `${current.name} ${current.parts.map((p) => `${p.id}${p.name}`).join()}` : '';
  useEffect(() => {
    setPlan(current ? planVariants(current.parts) : null);
    setLeft({});
  }, [signature]);

  const thumbs = useThumbs(current ? current.parts.slice(0, 60).map((p) => p.id) : [], version);
  const rows = plan ? plan.rows.filter((r) => !left[r.id]) : [];
  const doubles = conflicts(rows);
  const doubleNames = !!plan && new Set(plan.properties.map((p) => p.trim().toLowerCase())).size < plan.properties.length;
  const blank = !!plan && plan.properties.some((p) => p.trim() === '');

  const setProperty = (i: number, name: string) => plan && setPlan({ ...plan, properties: plan.properties.map((p, k) => (k === i ? name : p)) });
  const setValue = (id: string, i: number, value: string) => plan && setPlan({ ...plan, rows: plan.rows.map((r) => (r.id === id ? { ...r, values: r.values.map((v, k) => (k === i ? value : v)) } : r)) });
  const addProperty = () => {
    if (!plan) return;
    let n = plan.properties.length + 1;
    while (plan.properties.indexOf(`Property ${n}`) !== -1) n++;
    setPlan({ ...plan, properties: plan.properties.concat(`Property ${n}`), rows: plan.rows.map((r) => ({ ...r, values: r.values.concat('Default') })) });
  };
  const dropProperty = (i: number) => plan && setPlan({ ...plan, properties: plan.properties.filter((_p, k) => k !== i), rows: plan.rows.map((r) => ({ ...r, values: r.values.filter((_v, k) => k !== i) })) });

  const combine = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const done = await client.call('components.combine', { name: plan.set, properties: plan.properties, rows: rows.map((r) => ({ id: r.id, values: r.values })), grid });
      toast(`${plan.set} is a set with ${countOf(done.variants, 'variant')}`);
      setGroup('');
      await read();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  if (loose && groups.length === 0) {
    return (
      <>
        <Body>
          <Empty icon="layers2" title="No components to combine" hint="Components that share the start of their name, like Button/Small and Button/Large, show up here. Or select two or more components." />
        </Body>
        <Footer meta={countOf(loose.length, 'loose component')} />
      </>
    );
  }

  const chips: Array<ChipOption<string>> = groups.map((g) => ({ value: g.name, label: g.name === PICKED ? 'Selected' : g.name, count: g.parts.length }));
  const columns = plan ? { gridTemplateColumns: `28px repeat(${Math.min(3, plan.properties.length)}, minmax(0, 1fr)) 24px` } : undefined;
  return (
    <>
      <Body>
        {!loose && <Progress />}
        {current && groups.length > 1 && <Chips value={current.name} options={chips} onChange={setGroup} />}
        {plan && current && (
          <>
            <Field label="Set name" value={plan.set} onInput={(set) => setPlan({ ...plan, set })} />
            <div class="tidy-table">
              <div class="tidy-table-row" style={columns}>
                <span />
                {plan.properties.map((p, i) => (
                  <span key={i} class="tidy-table-head" style={{ gridColumn: `${2 + (i % 3)}` }}>
                    <Field value={p} placeholder="Property" onInput={(name) => setProperty(i, name)} />
                    {plan.properties.length > 1 && <IconButton icon="x" size="s" label={`Drop the property ${p}`} onClick={() => dropProperty(i)} />}
                  </span>
                ))}
                <IconButton icon="plus" size="s" label="Add a property" onClick={addProperty} />
              </div>
              {plan.rows.slice(0, MAX_ROWS).map((r) => (
                <div key={r.id} class={`tidy-table-row${left[r.id] ? ' is-off' : doubles.has(r.id) ? ' is-double' : ''}`} style={columns} title={r.from}>
                  <Thumb src={thumbs[r.id] || undefined} icon="component" size={28} contain />
                  {r.values.map((v, i) => (
                    <span key={i} style={{ gridColumn: `${2 + (i % 3)}` }}>
                      <Field value={v} disabled={!!left[r.id]} placeholder="Default" onInput={(value) => setValue(r.id, i, value)} />
                    </span>
                  ))}
                  <IconButton icon={left[r.id] ? 'plus' : 'x'} size="s" label={left[r.id] ? `Put ${r.from} back` : `Leave ${r.from} out`} onClick={() => setLeft({ ...left, [r.id]: !left[r.id] })} />
                </div>
              ))}
            </div>
            {plan.rows.length > MAX_ROWS && <span class="k-muted">{formatCount(plan.rows.length - MAX_ROWS)} more are combined with the values read from their names.</span>}
            {doubles.size > 0 && <Notice kind="warn">{countOf(doubles.size, 'variant')} share the same values. Figma needs every combination once.</Notice>}
            {doubleNames && <Notice kind="warn">Two properties have the same name.</Notice>}
            <Checkbox checked={grid} onChange={setGrid}>
              Lay the variants out as a table
            </Checkbox>
          </>
        )}
      </Body>
      <Footer meta={plan ? `${countOf(rows.length, 'variant')}, ${countOf(plan.properties.length, 'property', 'properties')}` : 'Reading components'}>
        <Button variant="primary" disabled={busy || !plan || rows.length < 2 || doubles.size > 0 || doubleNames || blank} onClick={combine}>
          Combine {rows.length > 0 ? formatCount(rows.length) : ''}
        </Button>
      </Footer>
    </>
  );
}
