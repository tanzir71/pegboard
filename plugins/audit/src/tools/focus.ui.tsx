// Focus order, UI side: the tab order of one frame as numbered rows that move up and down, and the button that draws the numbers on the canvas.
import { useLayoutEffect, useState } from 'preact/hooks';
import { Body, Button, Card, Empty, Footer, IconButton, IconTile, Notice, Progress, Readout, Row, SectionHeader, useSelection, useToast } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { parentPath } from '../components/model';
import { Loading, NumberTile, Top } from '../components/parts';
import { useScan } from '../components/scan';
import { moveItem } from '../lib/order';
import { scanLabel, scopeMeta, thousands } from '../lib/scope';
import type { TargetInfo } from '../lib/targets';

/** What a stop is, and where in the frame: "Input · Form". */
function about(t: TargetInfo, frame: string): string {
  const kind = t.why.replace(/^Named /, '');
  const where = parentPath(t.path, t.name);
  const inside = where.indexOf(`${frame} / `) === 0 ? where.slice(frame.length + 3) : where === frame ? '' : where;
  return `${kind.charAt(0).toUpperCase()}${kind.slice(1)}${inside ? ` · ${inside}` : ''}`;
}

export function FocusOrder() {
  const toast = useToast();
  const sel = useSelection();
  const scan = useScan((scope) => client.call('focus.read', { scope }));
  const [items, setItems] = useState<TargetInfo[]>([]);
  const [skipped, setSkipped] = useState<TargetInfo[]>([]);
  const [placed, setPlaced] = useState(false);
  const [working, setWorking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const data = scan.data;
  const busy = scan.busy || working;

  // A fresh read replaces the list the person was editing, before the panel is painted.
  useLayoutEffect(() => {
    if (!data) return;
    setItems(data.items);
    setSkipped(data.skipped);
    setPlaced(data.placed);
  }, [data]);

  if (!data) {
    return (
      <>
        <Body flush>
          {scan.busy ? (
            <Loading text="Looking for buttons, links and fields" part={scan.progress ? scan.progress.part : undefined} />
          ) : (
            <Empty icon="focus" title="Select a frame" hint={sel.count > 0 && scan.error ? scan.error : 'Select one frame. Its buttons, links and fields are listed in the order the Tab key should visit them.'}>
              <Button size="s" onClick={scan.rescan}>
                Read selection
              </Button>
            </Empty>
          )}
        </Body>
        <Footer meta={sel.count === 1 ? sel.names[0] : 'Select one frame'} />
      </>
    );
  }

  const isReadingOrder = skipped.length === 0 && items.every((t, i) => t.id === data.detected[i]);
  const isLoaded = items.length === data.items.length && items.every((t, i) => t.id === data.items[i].id);

  const reset = () => {
    const byId = new Map<string, TargetInfo>();
    for (const t of items.concat(skipped)) byId.set(t.id, t);
    setItems(data.detected.filter((id) => byId.has(id)).map((id) => byId.get(id) as TargetInfo));
    setSkipped([]);
  };

  const move = (index: number, delta: -1 | 1) => {
    setOpen(items[index].id);
    setItems(moveItem(items, index, delta));
  };

  const place = () => {
    if (busy || items.length === 0) return;
    setWorking(true);
    client.call('focus.place', { frame: data.frame.id, order: items.map((t) => t.id), skipped: skipped.map((t) => t.id) }).then(
      (res) => {
        setWorking(false);
        setPlaced(true);
        const where = res.where === 'page' ? ' on the page above it, because this frame cannot take new layers' : '';
        toast(`Placed ${pluralize(res.count, 'marker')} on ${data.frame.name}${where}${res.missing > 0 ? `. ${pluralize(res.missing, 'layer')} no longer there.` : ''}`);
      },
      (err: Error) => {
        setWorking(false);
        toast(err.message, true);
      },
    );
  };

  const remove = () => {
    if (busy) return;
    setWorking(true);
    client.call('focus.remove', { frame: data.frame.id }).then(
      (res) => {
        setWorking(false);
        setPlaced(false);
        toast(res.removed > 0 ? 'Removed the markers' : 'There were no markers to remove');
      },
      (err: Error) => {
        setWorking(false);
        toast(err.message, true);
      },
    );
  };

  const none = data.items.length === 0 && data.skipped.length === 0;

  return (
    <>
      <Body flush>
        <Top>
          <Readout
            value={thousands(items.length)}
            caption={`${items.length === 1 ? 'stop' : 'stops'} ${isReadingOrder ? 'in reading order' : isLoaded && data.saved ? 'in the order saved on this frame' : 'in your order'}`}
          >
            <Button size="s" title="Go back to reading order: rows from the top, each left to right" disabled={busy || isReadingOrder} onClick={reset}>
              Reset
            </Button>
          </Readout>
          {busy && <Progress value={working || !scan.progress ? undefined : scan.progress.part} />}
          {placed && (
            <Card row>
              <span class="k-grow">Markers are on the canvas</span>
              <Button size="s" disabled={busy} onClick={remove}>
                Remove
              </Button>
            </Card>
          )}
        </Top>
        {none && <Empty icon="touch" title="No controls found" hint="Nothing in this frame has a prototype interaction or a name such as button, link, tab, input or toggle. Name your controls, then scan again." />}
        {items.map((t, i) => (
          <Row
            key={t.id}
            lead={<NumberTile n={i + 1} />}
            title={t.name}
            sub={about(t, data.frame.name)}
            hint={t.path}
            selected={open === t.id}
            trail={
              <span class="audit-side">
                <IconButton icon="arrow-up" label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move(i, -1)} />
                <IconButton icon="arrow-down" label={`Move ${t.name} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)} />
                <IconButton
                  icon="x"
                  label={`Leave ${t.name} out of the order`}
                  onClick={() => {
                    setItems(items.filter((x) => x.id !== t.id));
                    setSkipped(skipped.concat(t));
                  }}
                />
              </span>
            }
            onClick={() => {
              setOpen(t.id);
              scan.focus([t.id]);
            }}
          />
        ))}
        {skipped.length > 0 && (
          <>
            <SectionHeader inset title="Left out" meta={thousands(skipped.length)} />
            {skipped.map((t) => (
              <Row
                key={t.id}
                lead={<IconTile icon="minus" tone="neutral" />}
                title={t.name}
                sub={about(t, data.frame.name)}
                hint={t.path}
                selected={open === t.id}
                trail={
                  <Button
                    size="s"
                    onClick={() => {
                      setSkipped(skipped.filter((x) => x.id !== t.id));
                      setItems(items.concat(t));
                    }}
                  >
                    Put back
                  </Button>
                }
                onClick={() => {
                  setOpen(t.id);
                  scan.focus([t.id]);
                }}
              />
            ))}
          </>
        )}
        {!none && (
          <div class="audit-end">
            {data.where === 'page' && <Notice kind="warn">This frame is a component, an instance or sits inside one, so markers go on the page above it. They will not move with the frame.</Notice>}
            <Notice>
              Placing draws the numbers in one group named Focus order and saves the order on the frame. Placing again replaces the old markers.
              {data.hidden > 0 ? ` ${pluralize(data.hidden, 'hidden layer')} left out.` : ''}
            </Notice>
          </div>
        )}
      </Body>
      <Footer meta={scan.busy && scan.progress ? `${thousands(scan.progress.done)} layers checked` : scopeMeta(data.scope, items.length, 'stop')}>
        <Button title="Read the frame again. Changes you have not placed are lost." disabled={busy} onClick={scan.rescan}>
          {scan.moved && sel.count > 0 ? 'Use selection' : scanLabel(false, 0)}
        </Button>
        <Button variant="primary" disabled={busy || items.length === 0} onClick={place}>
          {items.length > 0 ? `Place ${pluralize(items.length, 'marker')}` : 'Place'}
        </Button>
      </Footer>
    </>
  );
}
