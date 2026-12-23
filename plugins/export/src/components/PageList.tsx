// The page list PDF and Slides share: one row per frame, in the order the file will have, with a picture in the
// page's own shape and arrows to move it. The kit's Thumb is always square, so the page picture is built here.
import type { ComponentChildren } from 'preact';
import { Icon, IconButton, Row, Select, type Option } from '@ofp/kit';
import type { PageOrder } from '../lib/order';
import type { LayerInfo } from '../lib/types';
import { pageLabel } from '../ui/logic';
import { useThumbs } from '../ui/thumbs';

/** The box a page picture has to fit in, px. */
const BOX = { width: 56, height: 40 };
/** The longer side of the picture asked for: twice the box, for a sharp picture on a high-density screen. */
const PICTURE_PX = BOX.width * 2;

const ORDERS: ReadonlyArray<Option<PageOrder>> = [
  { value: 'canvas', label: 'Canvas order' },
  { value: 'name', label: 'Name order' },
];
const OWN: Option<PageOrder | 'own'> = { value: 'own', label: 'Your order' };

function fit(page: LayerInfo): { width: number; height: number } {
  const k = Math.min(BOX.width / page.width, BOX.height / page.height);
  return { width: Math.max(6, Math.round(page.width * k)), height: Math.max(6, Math.round(page.height * k)) };
}

export interface PageListProps<T extends LayerInfo> {
  pages: ReadonlyArray<T>;
  /** "page" or "slide". */
  noun: string;
  order: PageOrder;
  /** True when the arrows have changed the order. */
  own: boolean;
  onOrder: (order: PageOrder) => void;
  onMove: (from: number, to: number) => void;
  /** Extra text after the page size. */
  note?: (page: T) => string;
  /** A badge or value before the arrows. */
  trail?: (page: T) => ComponentChildren;
  locked: boolean;
}

export function PageList<T extends LayerInfo>(props: PageListProps<T>) {
  const { pages } = props;
  const thumbs = useThumbs(pages, 0, PICTURE_PX);
  const slot = pages.reduce((max, page) => Math.max(max, fit(page).width), 0);
  const options = (ORDERS as ReadonlyArray<Option<PageOrder | 'own'>>).concat(props.own ? OWN : []);
  return (
    <div class="export-list is-ruled">
      <Row
        compact
        title={`${pages.length} ${props.noun}${pages.length === 1 ? '' : 's'}`}
        trail={
          pages.length > 1 && (
            <div class="export-mid">
              <Select hint={`Order of the ${props.noun}s`} value={props.own ? 'own' : props.order} options={options} disabled={props.locked} onChange={(value) => value !== 'own' && props.onOrder(value)} />
            </div>
          )
        }
      />
      {pages.map((page, i) => {
        const size = fit(page);
        const note = props.note ? props.note(page) : '';
        const src = thumbs[page.id];
        return (
          <Row
            key={page.id}
            lead={
              <>
                <span class="export-number">{i + 1}</span>
                <span class="export-page" style={{ width: `${slot}px` }}>
                  <span class="export-page-sheet" style={{ width: `${size.width}px`, height: `${size.height}px`, backgroundImage: src ? `url("${src}")` : undefined }}>
                    {!src && <Icon name="frame" size={12} />}
                  </span>
                </span>
              </>
            }
            title={page.name}
            sub={pageLabel(page.width, page.height) + (note ? ` \u00b7 ${note}` : '')}
            trail={
              <>
                {props.trail && props.trail(page)}
                {pages.length > 1 && (
                  <span class="export-arrows">
                    <IconButton size="s" icon="arrow-up" label={`Move ${page.name} up`} disabled={props.locked || i === 0} onClick={() => props.onMove(i, i - 1)} />
                    <IconButton size="s" icon="arrow-down" label={`Move ${page.name} down`} disabled={props.locked || i === pages.length - 1} onClick={() => props.onMove(i, i + 1)} />
                  </span>
                )}
              </>
            }
          />
        );
      })}
    </div>
  );
}
