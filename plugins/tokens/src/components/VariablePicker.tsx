// Picks one variable or style out of many: a searchable list that takes the place of the panel until something is
// chosen. Library collections are only read when they are picked, because their lists come over the network.
import { useEffect, useState } from 'preact/hooks';
import { Body, Empty, Icon, IconButton, Progress, Row, SearchField, Select } from '@ofp/kit';
import type { StyleInfo } from '../lib/usage';
import { indexVars } from '../lib/vars';
import type { SwapSource, SwapTarget, SwapType } from '../tools/rebind.main';
import { More, StyleLead, VarLead, varText } from './vars';

const LOCAL = '__local';
const NONE = indexVars({ collections: [], variables: [], outside: [], overrideRefs: [] });
const STYLE_TYPES: ReadonlyArray<SwapType> = ['paint', 'text', 'effect', 'grid'];

/** A target's look: values are already followed to a plain one, so no index is needed. */
export function TargetLead(props: { target: Pick<SwapTarget, 'type' | 'value' | 'preview'> }) {
  const { type, value, preview } = props.target;
  if (STYLE_TYPES.indexOf(type) !== -1) return <StyleLead kind={type as StyleInfo['kind']} preview={preview} />;
  return <VarLead ix={NONE} value={value} mode="" type={value ? undefined : type === 'color' ? 'other' : undefined} />;
}
export const targetText = (target: Pick<SwapTarget, 'value' | 'preview'>): string => (target.preview ? target.preview.note : target.value ? varText(NONE, target.value) : '');

export function VariablePicker(props: {
  title: string;
  type: SwapType;
  /** The one being replaced, which is not offered. */
  not: string;
  sources: ReadonlyArray<SwapSource>;
  onLoad: (id: string) => void;
  onPick: (target: SwapTarget | null) => void;
  onLeave: () => void;
  onClose: () => void;
}) {
  const [from, setFrom] = useState(LOCAL);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(100);
  const style = STYLE_TYPES.indexOf(props.type) !== -1;
  const fitting = props.sources.filter((s) => (s.kind === 'style') === style && (s.targets === null || s.targets.some((t) => t.type === props.type)));
  const source = fitting.find((s) => s.id === from);
  useEffect(() => {
    if (source && source.targets === null) props.onLoad(source.id);
  }, [from, source]);
  const q = search.trim().toLowerCase();
  const rows: Array<{ target: SwapTarget; group: string }> = [];
  for (const s of source ? [source] : fitting.filter((x) => x.library === null)) {
    for (const t of s.targets || []) if (t.type === props.type && t.id !== props.not && (q === '' || t.name.toLowerCase().indexOf(q) !== -1)) rows.push({ target: t, group: s.name });
  }
  return (
    <>
      <div class="tokens-bar is-picker">
        <div class="k-line">
          <IconButton icon="arrow-left" label="Back to the list" onClick={props.onClose} />
          <span class="k-labeltext k-clip k-grow">{props.title}</span>
        </div>
        <div class="k-line">
          <SearchField value={search} onInput={setSearch} />
          {!style && (
            <Select
              hint="Where from"
              value={source ? from : LOCAL}
              options={[{ value: LOCAL, label: 'This file' }].concat(fitting.map((s) => ({ value: s.id, label: s.library ? `${s.library} / ${s.name}` : s.name })))}
              onChange={setFrom}
            />
          )}
        </div>
      </div>
      <Body>
        <div>
          <Row lead={<span class="tokens-slot"><Icon name="unlink" size={16} /></span>} title="Detach" sub="The layer keeps how it looks now" onClick={() => props.onPick(null)} />
          <Row lead={<span class="tokens-slot"><Icon name="minus" size={16} /></span>} title="Leave as it is" onClick={props.onLeave} />
          {source && source.targets === null && <Progress />}
          {rows.slice(0, limit).map(({ target, group }) => (
            <Row key={target.id} lead={<TargetLead target={target} />} title={target.name} sub={[group, targetText(target)].filter(Boolean).join(' · ')} onClick={() => props.onPick(target)} />
          ))}
          <More shown={limit} total={rows.length} onMore={() => setLimit(limit + 200)} />
        </div>
        {rows.length === 0 && !(source && source.targets === null) && <Empty icon="search" title="Nothing of this kind here" hint={style ? 'Only styles of this file can be listed. Figma does not give plugins the styles of a library.' : 'Pick another collection, or another word.'} />}
      </Body>
    </>
  );
}
