// Right to left, UI side: the frame now and turned around, the icons that will be flipped, then what an instance refused.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, Chips, Empty, Footer, IconTile, Notice, Progress, Readout, Row, SectionHeader, Toggle, useSelection, useStored, useToast, useToolStart, type IconName } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { pictureUrl } from '../components/pictures';
import { useShow } from '../components/show';
import type { MirrorLocked, MirrorResult, MirrorScan } from './mirror.main';

const ICONS_SHOWN = 60;
const WHY: Record<MirrorLocked['why'], { label: string; sub: string; icon: IconName }> = {
  order: { label: 'Order kept', sub: 'A row inside an instance', icon: 'layout' },
  icon: { label: 'Not flipped', sub: 'An icon inside an instance', icon: 'arrow-right' },
  place: { label: 'Not moved', sub: 'Placed by hand inside an instance', icon: 'move' },
};

/** A picture made by the sandbox, as a link that is given back when it changes. */
function usePicture(picture: { bytes: Uint8Array } | null | undefined): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!picture) {
      setUrl('');
      return;
    }
    const next = pictureUrl({ name: 'preview', bytes: picture.bytes });
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [picture]);
  return url;
}

export function RightToLeft() {
  const toast = useToast();
  const show = useShow();
  const selection = useSelection();
  const start = useToolStart() as { inPlace?: boolean } | undefined;
  const [storedInPlace, setInPlace] = useStored('mirror.inPlace', false);
  // Coming from Translate, the frames are copies already.
  const [handed, setHanded] = useState(start !== undefined && start !== null && start.inPlace === true);
  const inPlace = handed || storedInPlace;
  const [scan, setScan] = useState<MirrorScan | null>(null);
  const [skip, setSkip] = useState<string[]>([]);
  const [shown, setShown] = useState('');
  const [preview, setPreview] = useState<{ id: string; before: { bytes: Uint8Array }; after: { bytes: Uint8Array } | null } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<MirrorResult | null>(null);

  useEffect(() => client.on<{ done: number }>('mirror.progress', (p) => setDone(p.done)), []);
  useEffect(() => {
    if (busy || result) return;
    let alive = true;
    client.call('mirror.scan').then(
      (next) => {
        if (!alive) return;
        setScan(next);
        setSkip((old) => old.filter((id) => next.icons.some((icon) => icon.id === id)));
      },
      () => alive && setScan(null),
    );
    return () => {
      alive = false;
    };
  }, [selection, busy, result]);

  const frames = scan ? scan.frames : [];
  const frame = frames.filter((f) => f.id === shown)[0] || frames[0];
  const frameId = frame ? frame.id : '';
  const turn = useRef(0);
  useEffect(() => {
    if (!frameId || busy || result) return;
    const mine = ++turn.current;
    setDrawing(true);
    const timer = setTimeout(
      () => {
        client.call('mirror.preview', { id: frameId, skip }).then(
          (next) => {
            if (mine !== turn.current) return;
            setPreview(next ? { id: frameId, ...next } : null);
            setDrawing(false);
          },
          () => mine === turn.current && setDrawing(false),
        );
      },
      skip.length > 0 ? 350 : 60,
    );
    return () => clearTimeout(timer);
  }, [frameId, skip, scan, busy, result]);

  const current = preview && preview.id === frameId ? preview : null;
  const before = usePicture(current && current.before);
  const after = usePicture(current && current.after);

  const apply = async () => {
    setBusy(true);
    setDone(0);
    try {
      const next = await client.call('mirror.apply', { ids: frames.map((f) => f.id), skip, inPlace });
      setHanded(false);
      setResult(next);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not turn the layout around.', true);
    }
    setBusy(false);
  };

  if (result) return <Turned result={result} onBack={() => setResult(null)} />;

  const free = scan ? scan.icons.filter((i) => !i.locked) : [];
  const locked = scan ? scan.icons.filter((i) => i.locked) : [];
  const layers = frames.reduce((sum, f) => sum + f.layers, 0);
  const flipped = free.filter((i) => skip.indexOf(i.id) === -1).length;
  const wide = frame !== undefined && frame.width > frame.height * 1.15;
  const iconRow = (icon: MirrorScan['icons'][number]) => (
    <Row
      key={icon.id}
      compact
      title={icon.name}
      sub={icon.path.split(' / ').slice(0, -1).join(' / ')}
      hint={icon.path}
      checked={!icon.locked && skip.indexOf(icon.id) === -1}
      onCheck={icon.locked ? undefined : (on) => setSkip(on ? skip.filter((id) => id !== icon.id) : skip.concat(icon.id))}
      onClick={() => show([icon.id], true)}
      trail={icon.locked ? <Badge kind="neutral">In an instance</Badge> : undefined}
    />
  );

  return (
    <>
      <Body flush>
        {busy && <Progress value={layers > 0 && done > 0 ? Math.min(1, done / layers) : undefined} />}
        {scan && frames.length === 0 && <Empty icon="mirror" title="Select the frames to turn around" hint="You get a copy beside each one that reads from right to left." />}
        {frame && (
          <div class="copy-top">
            {frames.length > 1 && <Chips value={frame.id} onChange={setShown} options={frames.slice(0, 12).map((f) => ({ value: f.id, label: f.name }))} />}
            <div class={`copy-pair${wide ? ' is-wide' : ''}`}>
              <figure>
                <div style={{ aspectRatio: `${frame.width} / ${frame.height}` }}>{before && <img src={before} alt={`${frame.name} now`} />}</div>
                <figcaption>Now</figcaption>
              </figure>
              <figure class={drawing ? 'is-drawing' : undefined}>
                <div style={{ aspectRatio: `${frame.width} / ${frame.height}` }}>{after && <img src={after} alt={`${frame.name} from right to left`} />}</div>
                <figcaption>{current && !current.after && !drawing ? 'Too many layers to draw first' : 'Right to left'}</figcaption>
              </figure>
            </div>
          </div>
        )}
        {scan && scan.icons.length > 0 && (
          <>
            <SectionHeader inset title="Icons to flip" meta={`${flipped + (scan.moreIcons || 0)} of ${scan.icons.length + scan.moreIcons}`} />
            {free.concat(locked).slice(0, ICONS_SHOWN).map(iconRow)}
            {scan.icons.length + scan.moreIcons > ICONS_SHOWN && <div class="copy-note">{scan.icons.length + scan.moreIcons - ICONS_SHOWN} more are flipped too.</div>}
          </>
        )}
        {frame && (
          <div class="copy-pad">
            <Toggle
              label={frames.length === 1 ? 'Change the frame itself, without a copy' : 'Change the frames themselves, without a copy'}
              checked={inPlace}
              onChange={(next) => {
                setHanded(false);
                setInPlace(next);
              }}
            />
            <span class="k-muted">Logos, media controls, clocks and numbers stay as they are. Plugins cannot set the text direction in Figma, so text is only aligned to the right.</span>
          </div>
        )}
      </Body>
      <Footer meta={busy ? (done > 0 ? `${pluralize(done, 'layer')} so far` : 'Working') : frames.length > 0 ? pluralize(layers, 'layer') : 'Nothing selected'}>
        <Button variant="primary" disabled={busy || frames.length === 0} onClick={apply}>
          {inPlace ? 'Turn around' : frames.length > 1 ? `Make ${frames.length} copies` : 'Make a copy'}
        </Button>
      </Footer>
    </>
  );
}

/** What was turned around, and the layers that Figma does not let a plugin change. */
function Turned(props: { result: MirrorResult; onBack: () => void }) {
  const show = useShow();
  const { result } = props;
  const [current, setCurrent] = useState('');
  const notes = [result.icons > 0 && `${pluralize(result.icons, 'icon')} flipped`, result.switched > 0 && `${pluralize(result.switched, 'instance')} switched to an RTL variant`].filter(Boolean) as string[];
  return (
    <>
      <div class="copy-top">
        <Readout value={result.changed} caption={`${result.changed === 1 ? 'layer' : 'layers'} changed in ${result.frames.length === 1 ? result.frames[0].name : pluralize(result.frames.length, 'frame')}`} />
        {notes.length > 0 && <span class="k-muted">{notes.join(', ')}.</span>}
        {result.missingFont > 0 && <Notice kind="warn">{pluralize(result.missingFont, 'text layer')} skipped because a font is not installed.</Notice>}
      </div>
      <Body flush>
        {result.locked.length > 0 && <SectionHeader inset title="Left as they were" meta={String(result.lockedCount)} />}
        {result.locked.map((l) => (
          <Row
            key={`${l.id}:${l.why}`}
            lead={<IconTile icon={WHY[l.why].icon} tone="warning" />}
            title={l.name}
            sub={WHY[l.why].sub}
            hint={l.path}
            selected={current === l.id}
            onClick={() => {
              setCurrent(l.id);
              show([l.id]);
            }}
            trail={<Badge kind="warn">{WHY[l.why].label}</Badge>}
          />
        ))}
        {result.lockedCount > result.locked.length && <div class="copy-note">{result.lockedCount - result.locked.length} more are not listed.</div>}
        {result.locked.length > 0 && <div class="copy-note">Turn their main components around too, or give them a Direction property with an RTL variant. This tool switches to it.</div>}
      </Body>
      <Footer meta={pluralize(result.frames.length, 'frame')}>
        <Button onClick={props.onBack}>Back</Button>
        <Button variant="primary" onClick={() => show(result.frames.map((f) => f.id))}>
          Show {result.frames.length === 1 ? 'the frame' : 'the frames'}
        </Button>
      </Footer>
    </>
  );
}
