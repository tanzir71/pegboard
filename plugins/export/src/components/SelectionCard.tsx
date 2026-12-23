// The card above the tool list: what is selected on the canvas, which is what every tool here works on.
import { Card, Icon, Thumb } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import type { LayerInfo, LayerList } from '../lib/types';
import { useOnSelection } from '../ui/hooks';
import { useThumbs } from '../ui/thumbs';

/** How many pictures fit on one line of the card. */
const FIT = 9;
const NO_LAYERS: LayerInfo[] = [];

export function SelectionCard() {
  const { value: list } = useOnSelection<LayerList>(() => client.call('batch.list'));
  const layers = list ? list.layers : NO_LAYERS;
  const shown = layers.slice(0, layers.length > FIT ? FIT - 1 : FIT);
  const thumbs = useThumbs(shown);
  if (!list) return null;
  if (layers.length === 0) {
    return (
      <Card row>
        <Icon name="selection" class="k-muted" />
        <span class="k-muted">Select frames, components or groups to export them.</span>
      </Card>
    );
  }
  return (
    <Card>
      <div class="export-strip-thumbs">
        {shown.map((layer) => (
          <Thumb key={layer.id} src={thumbs[layer.id]} icon="image" bordered />
        ))}
        {layers.length > shown.length && <span class="k-muted">+{layers.length - shown.length}</span>}
      </div>
      <div class="k-line k-between">
        <span class="k-labeltext">{pluralize(layers.length, 'layer')} selected</span>
        <span class="k-muted k-clip">{layers[0].page}</span>
      </div>
    </Card>
  );
}
