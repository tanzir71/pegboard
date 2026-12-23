// The favicon where people will see it: in a browser tab, at its real pixel sizes. One browser theme at a time, so the
// panel never shows a dark block in a light Figma or the other way round unless the person asks for it.
import { useState } from 'preact/hooks';
import { Icon, Segmented, type Option } from '@ofp/kit';
import { useObjectUrl } from '../ui/hooks';

/** A PNG at a size in px. It keeps its place while the picture is on its way. */
export function IconAt(props: { bytes: Uint8Array | undefined; size: number; radius?: string }) {
  const url = useObjectUrl(props.bytes || null, 'image/png');
  const { size, radius } = props;
  return (
    <span class={radius === undefined ? 'export-slot' : 'export-shape'} style={{ width: `${size}px`, height: `${size}px`, borderRadius: radius }}>
      {url && <img src={url} width={size} height={size} alt="" />}
    </span>
  );
}

type Ground = 'light' | 'dark';
const GROUNDS: ReadonlyArray<Option<Ground>> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function TabStrips(props: { pngs: Record<number, Uint8Array> | null; title: string }) {
  const at = (size: number) => (props.pngs ? props.pngs[size] : undefined);
  const [ground, setGround] = useState<Ground>(() => (document.documentElement.classList.contains('figma-dark') ? 'dark' : 'light'));
  return (
    <div class="export-browser">
      <div class={`export-strip is-${ground}`} role="img" aria-label={`The icon at 16, 32 and 48 px in a ${ground} browser`}>
        <span class="export-tab">
          <IconAt bytes={at(16)} size={16} />
          <span class="k-grow k-clip">{props.title}</span>
          <Icon name="x" size={12} />
        </span>
        <IconAt bytes={at(32)} size={32} />
        <IconAt bytes={at(48)} size={48} />
      </div>
      <Segmented label="Browser" value={ground} options={GROUNDS} onChange={setGround} />
    </div>
  );
}
