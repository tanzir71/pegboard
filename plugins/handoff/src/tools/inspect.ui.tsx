// Inspect, UI side: a layer among its neighbours or its box model, or two layers and the distance between them, then
// every value of the layer and its code in four languages, ready to copy.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, CodeBlock, Empty, Footer, IconButton, Notice, Progress, SectionHeader, Segmented, Swatch, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { num, pluralize } from '@ofp/shared';
import { client } from '../client';
import { AroundStage } from '../components/AroundStage';
import { BoxModel } from '../components/BoxModel';
import { DistanceStage } from '../components/DistanceStage';
import { aroundLines, type AroundLine } from '../components/measure';
import { LayerCard, sizeText, useCopy } from '../components/parts';
import { compose } from '../lib/compose';
import { declLines, nodeStyle } from '../lib/css';
import { distanceBetween, distanceLabel, inspectSections, pageBox, type InspectRow } from '../lib/inspect';
import { layoutLabel, type SnapNode } from '../lib/snapshot';
import { swiftui } from '../lib/swiftui';
import { declsToClasses } from '../lib/tailwind';
import type { InspectResult } from './inspect.main';

type View = 'around' | 'box';
const VIEWS: ReadonlyArray<Option<View>> = [
  { value: 'around', label: 'Distances' },
  { value: 'box', label: 'Box model' },
];
type Language = 'css' | 'tailwind' | 'swiftui' | 'compose';
const LANGUAGES: ReadonlyArray<Option<Language>> = [
  { value: 'css', label: 'CSS' },
  { value: 'tailwind', label: 'Tailwind' },
  { value: 'swiftui', label: 'SwiftUI' },
  { value: 'compose', label: 'Compose' },
];
const SIDES: Record<AroundLine['side'], string> = { top: 'Above', right: 'Right', bottom: 'Below', left: 'Left' };

function codeFor(language: Language, node: SnapNode, parent: SnapNode | null): string {
  if (language === 'swiftui') return swiftui(node);
  if (language === 'compose') return compose(node, parent);
  const decls = nodeStyle(node, parent, { units: 'px', useVariables: true }).decls;
  return language === 'css' ? declLines(decls).join('\n') : declsToClasses(decls).join(' ');
}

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
  const [view, setView] = useStored<View>('inspect.view', 'around');
  const [language, setLanguage] = useStored<Language>('inspect.language', 'css');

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
  const code = useMemo(() => (layer ? codeFor(language, layer.node, layer.parent) : ''), [layer, language]);
  const around = useMemo(() => (layer && layers.length === 1 ? aroundLines(pageBox(layer.node), layer.parent ? pageBox(layer.parent) : null, layer.siblings || []) : []), [layer]);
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
        {layers.length === 1 && (
          <div class="k-stack">
            {around.length > 0 && <Segmented value={view} options={VIEWS} onChange={setView} />}
            {around.length > 0 && view === 'around' ? (
              <>
                <AroundStage node={node} parent={layer.parent} siblings={layer.siblings || []} lines={around} />
                <div class="handoff-pairs">
                  {around.map((l) => (
                    <Value key={l.side} row={{ label: `${SIDES[l.side]}, to ${l.to ? l.to.name : 'the edge'}`, value: `${num(l.length, 2)}px` }} onCopy={copy} />
                  ))}
                </div>
              </>
            ) : (
              <BoxModel node={node} />
            )}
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
        <div class="k-stack">
          <SectionHeader title="Code" />
          <Segmented value={language} options={LANGUAGES} onChange={setLanguage} />
          {code === '' ? <span class="k-muted">This layer has no look of its own to write down.</span> : <CodeBlock code={code} />}
        </div>
        {node.mixed.length > 0 && <Notice>This layer mixes several values for {node.mixed.join(', ')}. The first one is shown.</Notice>}
      </Body>
      <Footer meta={language === 'tailwind' ? pluralize(code === '' ? 0 : code.split(' ').length, 'class', 'classes') : pluralize(code === '' ? 0 : code.split('\n').length, 'line')}>
        <Button variant="primary" disabled={code === ''} onClick={() => copyWith(code, LANGUAGES.filter((l) => l.value === language)[0].label)}>
          Copy {LANGUAGES.filter((l) => l.value === language)[0].label}
        </Button>
      </Footer>
    </>
  );
}
