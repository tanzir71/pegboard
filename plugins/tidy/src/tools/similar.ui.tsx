// Select similar, UI side: the reference layer as a card, its properties as chips to match on, and a live count.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Body, Button, Card, Chip, Empty, Footer, Notice, Readout, Row, Segmented, Slider, Swatch, Toggle, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { client } from '../client';
import { LayerTile } from '../components/LayerTile';
import { countOf, dots, formatCount, typeLabel } from '../lib/labels';
import { TRAIT_LABELS, type TraitKey } from '../lib/similar';
import type { SimilarCount, SimilarQuery, SimilarRef, SimilarScope } from './similar.main';

const SCOPES: ReadonlyArray<Option<SimilarScope>> = [
  { value: 'page', label: 'Page' },
  { value: 'frame', label: 'Frame' },
  { value: 'file', label: 'File' },
];
// Short names for the chips. The full name is the chip's tooltip.
const SHORT: Record<TraitKey, string> = {
  type: 'Type',
  fill: 'Fill',
  stroke: 'Stroke',
  strokeWeight: 'Stroke weight',
  radius: 'Radius',
  opacity: 'Opacity',
  effects: 'Effects',
  fontFamily: 'Font',
  fontStyle: 'Font style',
  fontSize: 'Font size',
  textStyle: 'Text style',
  fillStyle: 'Fill style',
  component: 'Component',
  size: 'Size',
  name: 'Name',
  text: 'Text',
};
/** What the pixel tolerance applies to. */
const MEASURED: ReadonlyArray<TraitKey> = ['size', 'strokeWeight', 'radius', 'fontSize'];
const DEFAULT_KEYS: TraitKey[] = ['type', 'fill'];

export function SelectSimilar() {
  const sel = useSelection();
  const toast = useToast();
  const [ref, setRef] = useState<SimilarRef | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [keys, setKeys] = useStored<TraitKey[]>('similar.keys', DEFAULT_KEYS);
  const [scope, setScope] = useStored<SimilarScope>('similar.scope', 'page');
  const [tolerance, setTolerance] = useStored<number>('similar.tolerance', 0);
  const [spread, setSpread] = useStored<number>('similar.spread', 0);
  const [hidden, setHidden] = useStored<boolean>('similar.hidden', false);
  const [count, setCount] = useState<SimilarCount | null>(null);
  const [counting, setCounting] = useState(false);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);

  // One selected layer becomes the reference. It stays the reference while several layers are selected,
  // so selecting the matches does not empty the panel.
  useEffect(() => {
    let alive = true;
    client.call('similar.read').then(
      (next) => {
        if (!alive) return;
        setLoaded(true);
        if (next) setRef(next);
      },
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [sel]);

  const available = ref ? ref.rows.map((row) => row.key) : [];
  const active = keys.filter((key) => available.indexOf(key) !== -1);
  // A top-level reference has no frame around it to search in.
  const usedScope: SimilarScope = ref && ref.frame === null && scope === 'frame' ? 'page' : scope;
  const query: SimilarQuery | null = ref ? { refId: ref.id, keys: active, scope: usedScope, tolerance, spread, hidden } : null;
  const queryKey = JSON.stringify(query);

  // Count live, a moment after the last change. Older answers are dropped.
  useEffect(() => {
    const mine = ++sequence.current;
    if (!query || active.length === 0) {
      setCount(null);
      setCounting(false);
      return;
    }
    setCounting(true);
    const timer = setTimeout(() => {
      client.call('similar.count', query).then(
        (result) => {
          if (mine !== sequence.current || result.stale) return;
          setCount(result);
          setCounting(false);
        },
        (err: Error) => {
          if (mine !== sequence.current) return;
          setCounting(false);
          toast(err.message, true);
        },
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [queryKey]);

  if (!ref) {
    return (
      <Body>
        <Empty icon="pointer" title={loaded ? 'Select one layer' : 'Reading the selection'} hint="Its properties show up here. Tap the ones other layers have to share." />
      </Body>
    );
  }

  const toggle = (key: TraitKey) => setKeys(active.indexOf(key) !== -1 ? keys.filter((k) => k !== key) : keys.filter((k) => k !== key).concat(key));

  const select = async () => {
    if (!query) return;
    setBusy(true);
    try {
      const result = await client.call('similar.select', query);
      toast(result.selected > 0 ? dots([`Selected ${countOf(result.selected, 'layer')}`, result.elsewhere > 0 && `${formatCount(result.elsewhere)} more on other pages`]) : 'Nothing matches');
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const matches = count && active.length > 0 ? count.count : 0;
  const where = usedScope === 'page' ? 'on this page' : usedScope === 'file' ? 'in this file' : `in ${ref.frame}`;
  const colours = active.indexOf('fill') !== -1 || active.indexOf('stroke') !== -1;
  const measured = MEASURED.some((key) => active.indexOf(key) !== -1);
  let caption = `${matches === 1 ? 'layer matches' : 'layers match'} ${where}`;
  if (active.length === 0) caption = 'Tap a property above to match on it';
  else if (counting && !count) caption = `Counting ${where}`;

  return (
    <>
      <Body>
        <Card outline>
          <Row compact lead={<LayerTile type={ref.type} />} title={ref.name} sub={dots([typeLabel(ref.type), ref.frame !== null && `in ${ref.frame}`])} hint={ref.path} />
          <div class="k-chips">
            {ref.rows.map((row) => (
              <Chip key={row.key} selected={active.indexOf(row.key) !== -1} title={`${TRAIT_LABELS[row.key]}: ${row.value}`} onClick={() => toggle(row.key)}>
                {row.swatch && <Swatch color={row.swatch} size={10} round />}
                {SHORT[row.key]}
                <span class="tidy-chipval">{row.value}</span>
              </Chip>
            ))}
          </div>
        </Card>

        <Readout value={formatCount(matches)} caption={caption}>
          <Segmented value={usedScope} options={ref.frame !== null ? SCOPES : SCOPES.filter((s) => s.value !== 'frame')} onChange={setScope} />
        </Readout>

        <div>
          {colours && <Slider label="Colour tolerance" value={tolerance} min={0} max={100} suffix="%" onInput={(value) => setTolerance(Math.round(value))} />}
          {measured && <Slider label="Size tolerance" value={spread} min={0} max={40} suffix=" px" onInput={(value) => setSpread(Math.round(value))} />}
          <Toggle label="Include hidden layers" checked={hidden} onChange={setHidden} />
        </div>

        {ref.mixed.length > 0 && (
          <Notice>
            {ref.mixed.map((key) => TRAIT_LABELS[key]).join(', ')} {ref.mixed.length === 1 ? 'has' : 'have'} several values on this layer, so {ref.mixed.length === 1 ? 'it' : 'they'} cannot be matched.
          </Notice>
        )}
      </Body>
      <Footer meta={count && active.length > 0 ? dots([`${countOf(count.scanned, 'layer')} checked`, count.pages > 1 && countOf(count.pages, 'page')]) : `Reference: ${ref.name}`}>
        <Button variant="primary" disabled={busy || counting || active.length === 0 || matches === 0} onClick={select}>
          Select {matches > 0 ? formatCount(matches) : ''}
        </Button>
      </Footer>
    </>
  );
}
