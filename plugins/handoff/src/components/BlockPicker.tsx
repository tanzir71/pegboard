// Email blocks to pick from, each drawn small as it will land on the canvas. They are added in the order they are picked.
import { useMemo } from 'preact/hooks';
import { Chip, ColorField, PropertyRow, SectionHeader } from '@ofp/kit';
import { EMAIL_BLOCKS, EMAIL_STARTS, EMAIL_WIDTH, drawBlock, type BlockGroup } from '../lib/emailBlocks';
import { LayerSketch } from './LayerSketch';

const GROUPS: BlockGroup[] = ['Top', 'Content', 'Shop', 'Space and end'];
/** Width of a drawing: two columns and the space between them. */
const WIDTH = 164;
const SCALE = WIDTH / EMAIL_WIDTH;

export function BlockPicker(props: { accent: string; typed: string; picked: string[]; onAccent: (hex: string) => void; onPick: (ids: string[]) => void }) {
  const drawn = useMemo(() => EMAIL_BLOCKS.map((block) => ({ block, box: drawBlock(block, props.accent) })), [props.accent]);
  const same = (ids: string[]) => ids.join() === props.picked.join();
  const toggle = (id: string) => props.onPick(props.picked.indexOf(id) === -1 ? props.picked.concat(id) : props.picked.filter((p) => p !== id));
  return (
    <>
      <div class="k-chips">
        {EMAIL_STARTS.map((start) => (
          <Chip key={start.id} selected={same(start.blocks)} onClick={() => props.onPick(same(start.blocks) ? [] : start.blocks)}>
            {start.label}
          </Chip>
        ))}
      </div>
      <PropertyRow label="Accent">
        <ColorField value={props.typed} onInput={props.onAccent} />
      </PropertyRow>
      {GROUPS.map((group) => {
        const list = drawn.filter((d) => d.block.group === group);
        // Two columns that fill up evenly, so a tall block does not leave a hole beside it.
        const columns: Array<typeof list> = [[], []];
        const heights = [0, 0];
        for (const item of list) {
          const to = heights[0] <= heights[1] ? 0 : 1;
          columns[to].push(item);
          heights[to] += item.box.height * SCALE + 30;
        }
        return (
          <div key={group}>
            <SectionHeader title={group} />
            <div class="handoff-blocks">
              {columns.map((column, i) => (
                <div key={i}>
                  {column.map(({ block, box }) => {
                    const order = props.picked.indexOf(block.id);
                    return (
                      <button key={block.id} type="button" class={order === -1 ? '' : 'is-selected'} aria-pressed={order !== -1} onClick={() => toggle(block.id)}>
                        <span class="handoff-block" style={{ height: `${Math.max(20, Math.round(box.height * SCALE))}px` }}>
                          <LayerSketch root={box} scale={SCALE} />
                          {order !== -1 && <b>{order + 1}</b>}
                        </span>
                        {block.label}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}
