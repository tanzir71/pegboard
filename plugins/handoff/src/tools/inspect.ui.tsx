// Inspect, UI side: two selected layers and the distance between them, then every value of one layer, ready to copy.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, CodeBlock, Empty, Footer, IconButton, Notice, Progress, SectionHeader, Swatch, useSelection, useToast } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { DistanceStage } from '../components/DistanceStage';
import { LayerCard, sizeText, useCopy } from '../components/parts';
import { declLines, nodeStyle } from '../lib/css';
import { distanceBetween, distanceLabel, inspectSections, pageBox, type InspectRow } from '../lib/inspect';
import { layoutLabel } from '../lib/snapshot';
import type { InspectResult } from './inspect.main';

/** One value: label left, value right. A click copies the value; the variable or style name copies itself. */
function Value(props: { row: InspectRow; onCopy: (value: string) => void }) {
  const { label, value, note, swatch } = props.row;
  return (
    <div class="handoff-prop" onClick={() => props.onCopy(value)}>
      <span class="handoff-prop-label">{label}</span>
      {note && (
        <button
          type="button"
          class="handoff-prop-name"
          title={`Copy ${note}`}
          onClick={(e) => {
            e.stopPropagation();
            props.onCopy(note);
          }}
        >
          {note}
        </button>
      )}
      {swatch && <Swatch color={swatch} />}
      <button type="button" class="handoff-prop-value" title={`Copy ${value}`}>
        {value}
      </button>
    </div>
  );
}

export function Inspect() {
  const toast = useToast();
  const copyWith = useCopy();
  const copy = (value: string) => copyWith(value, value.length > 40 ? 'the value' : value);
  const selection = useSelection();
  const [read, setRead] = useState<InspectResult | null>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    let alive = true;
    client.call('inspect.read').then(
      (next) => {
        if (!alive) return;
        setRead(next);
        setActive(0);
      },
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [selection]);

  const layers = read ? read.layers : [];
  const layer = layers[Math.min(active, layers.length - 1)];
  const sections = useMemo(() => (layer ? inspectSections(layer.node) : []), [layer]);
  const css = useMemo(() => (layer ? declLines(nodeStyle(layer.node, layer.parent, { units: 'px', useVariables: true }).decls) : []), [layer]);
  const distance = useMemo(() => (layers.length === 2 ? distanceBetween(pageBox(layers[0].node), pageBox(layers[1].node)) : null), [read]);

  if (!read) {
    return (
      <Body>
        <Progress />
      </Body>
    );
  }
  if (!layer) {
    return (
      <Body>
        <Empty icon="ruler" title="Select a layer" hint="One layer shows its values. Two layers show the distance between them." />
      </Body>
    );
  }

  const node = layer.node;
  const other = layers.length === 2 ? layers[active === 0 ? 1 : 0].node : null;
  const between: InspectRow[] = !distance
    ? []
    : distance.insets
      ? [
          { label: 'Top', value: `${distance.insets.top}px` },
          { label: 'Right', value: `${distance.insets.right}px` },
          { label: 'Bottom', value: `${distance.insets.bottom}px` },
          { label: 'Left', value: `${distance.insets.left}px` },
        ]
      : [
          { label: 'Horizontal', value: distanceLabel(distance.horizontal) },
          { label: 'Vertical', value: distanceLabel(distance.vertical) },
        ];

  return (
    <>
      <Body>
        {layers.length === 2 && (
          <div class="k-stack">
            <DistanceStage nodes={[layers[0].node, layers[1].node]} active={active} onPick={setActive} />
            <div class="handoff-pairs">
              {between.map((row) => (
                <Value key={row.label} row={row} onCopy={copy} />
              ))}
            </div>
          </div>
        )}
        <LayerCard type={node.type} name={node.name} sub={`${sizeText(node.width, node.height)}${node.layout.mode === 'none' ? '' : ` · ${layoutLabel(node.layout)} auto-layout`}`}>
          {other && <IconButton icon="arrow-left-right" label={`Show ${other.name} instead`} onClick={() => setActive(active === 0 ? 1 : 0)} />}
        </LayerCard>
        {read.selected > 2 && <Notice>{read.selected} layers are selected. The first two are measured.</Notice>}
        {sections.map((section) => (
          <div key={section.title}>
            <SectionHeader title={section.title} />
            {section.rows.map((row, i) => (
              <Value key={i} row={row} onCopy={copy} />
            ))}
          </div>
        ))}
        {css.length > 0 && (
          <div>
            <SectionHeader title="CSS" />
            <CodeBlock code={css.join('\n')} />
          </div>
        )}
        {node.mixed.length > 0 && <Notice>This layer mixes several values for {node.mixed.join(', ')}. The first one is shown.</Notice>}
      </Body>
      <Footer meta={css.length > 0 ? pluralize(css.length, 'declaration') : 'No CSS for this layer'}>
        <Button variant="primary" disabled={css.length === 0} onClick={() => copyWith(css.join('\n'), 'CSS')}>
          Copy CSS
        </Button>
      </Footer>
    </>
  );
}
