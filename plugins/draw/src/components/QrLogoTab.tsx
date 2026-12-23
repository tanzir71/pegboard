// The logo in the middle of a QR code: where it comes from, how large it is, and what that costs the code.
import { Button, Card, DropZone, IconButton, Meter, PropertyRow, Row, Segmented, Slider, Thumb, selectionLabel, useSelection, useToast, type Option } from '@ofp/kit';
import { useState } from 'preact/hooks';
import { client } from '../client';
import type { LogoArea, LogoPlace, LogoStyle } from '../lib/qrCover';
import { pngUri, readLogo, type Logo } from './logoFile';

const AREAS: ReadonlyArray<Option<LogoArea>> = [
  { value: 'square', label: 'Square' },
  { value: 'circle', label: 'Circle' },
];

export function QrLogoTab(props: { logo: Logo | null; style: LogoStyle; place: LogoPlace | null; onLogo: (logo: Logo | null) => void; onStyle: (style: LogoStyle) => void }) {
  const toast = useToast();
  const selection = useSelection();
  const [busy, setBusy] = useState(false);
  const { logo, style, place } = props;
  const change = (next: Partial<LogoStyle>) => props.onStyle({ ...style, ...next });

  const work = (job: Promise<Logo>) => {
    setBusy(true);
    job.then(
      (found) => {
        setBusy(false);
        props.onLogo(found);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };
  const fromLayer = () => work(client.call('qr.logo').then((l) => ({ ...l, uri: pngUri(l.bytes) })));

  const used = place ? Math.round(place.used * 100) : 0;
  return (
    <>
      {logo && (
        <Card>
          <Row
            compact
            lead={<Thumb src={logo.uri} contain size={28} />}
            title={logo.name}
            sub={logo.id ? 'Placed as a copy of this layer' : 'Placed as a picture'}
            trail={<IconButton icon="x" size="s" label="Remove the logo" onClick={() => props.onLogo(null)} />}
          />
        </Card>
      )}
      <Button block icon="pointer" disabled={busy || selection.count === 0} onClick={fromLayer}>
        {selection.count === 0 ? 'Select a layer to use it as the logo' : `Use ${selectionLabel(selection)}`}
      </Button>
      <DropZone accept="image/png,image/jpeg,image/webp,image/svg+xml" title={logo ? 'Drop another logo' : 'Drop a logo here'} hint="PNG, JPG, WebP or SVG" onFiles={(files) => work(readLogo(files[0]))} />
      {logo && (
        <div class="draw-props">
          <Slider label="Logo size" value={Math.round(style.share * 100)} min={10} max={40} suffix="%" onInput={(share) => change({ share: share / 100 })} />
          <Slider label="Room around" value={style.pad} min={0} max={3} step={0.5} suffix=" modules" onInput={(pad) => change({ pad })} />
          <Segmented label="Room shape" value={style.area} options={AREAS} onChange={(area) => change({ area })} />
          {place && (
            <PropertyRow label="Repair used" value={`${used}%`}>
              <div class="k-grow">
                <Meter
                  parts={[
                    { value: Math.min(100, used), kind: used > 100 ? 'fail' : used > 75 ? 'warn' : 'pass', label: 'used by the logo' },
                    { value: Math.max(0, 100 - used), kind: 'rest', label: 'left for dirt and wear' },
                  ]}
                />
              </div>
            </PropertyRow>
          )}
        </div>
      )}
      {logo && <span class="k-muted">A code with a logo always gets 30% recovery. What the logo does not use up is left for dirt, glare and wear.</span>}
    </>
  );
}
