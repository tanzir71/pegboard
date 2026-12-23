// Email, UI side: the email as it will arrive, the links and pictures in it, then the HTML with its images.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, ColorField, Empty, Field, Footer, IconTile, Notice, Progress, PropertyRow, Row, SectionHeader, Segmented, Thumb, saveZip, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { formatBytes, pluralize } from '@ofp/shared';
import { client } from '../client';
import { sizeText, useCopy } from '../components/parts';
import { DEFAULT_EMAIL_OPTIONS, buildEmail, inlineImages, isEmailLink, pngDataUrl } from '../lib/email';
import { fileStem } from '../lib/names';
import { normalizeHex } from '../lib/specs';
import type { EmailRead } from './email.main';

type Width = 'phone' | 'desktop';
const WIDTHS: ReadonlyArray<Option<Width>> = [
  { value: 'phone', label: 'Phone' },
  { value: 'desktop', label: 'Desktop' },
];
const PREVIEW_WIDTH = 334;
const PREVIEW_HEIGHT = 292;

/** What a button's address says about itself. Merge tags such as {{link}} or *|URL|* are fine. */
function linkState(link: string): { text: string; bad: boolean } {
  const value = link.trim();
  if (value === '') return { text: 'No link yet', bad: false };
  if (isEmailLink(value)) return { text: /^mailto:/i.test(value) ? 'Opens an email' : /^tel:/i.test(value) ? 'Calls a number' : 'Opens a page', bad: false };
  if (/[{[*%]/.test(value)) return { text: 'Merge tag', bad: false };
  return { text: 'Not a full address', bad: true };
}

export function Email() {
  const toast = useToast();
  const copy = useCopy();
  const selection = useSelection();
  const [read, setRead] = useState<EmailRead | null>(null);
  const [width, setWidth] = useStored<Width>('email.width', 'phone');
  const [preheader, setPreheader] = useState('');
  const [links, setLinks] = useState<Record<string, string>>({});
  const [background, setBackground] = useStored<string>('email.background', DEFAULT_EMAIL_OPTIONS.background);
  /** Exported PNG bytes by layer id. */
  const [pictures, setPictures] = useState<Record<string, Uint8Array>>({});
  const [failed, setFailed] = useState<string[]>([]);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    client.call('email.read').then(
      (next) => {
        if (!alive) return;
        // Links stay: they are kept by layer id, so coming back to a frame finds them again.
        setRead(next);
        setPictures({});
        setFailed([]);
      },
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [selection]);

  useEffect(() => client.on<{ done: number; total: number }>('email.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 1)), []);

  const root = read && read.snapshot ? read.snapshot.root : null;
  const page = normalizeHex(background) || DEFAULT_EMAIL_OPTIONS.background;
  const email = useMemo(() => (root ? buildEmail(root, { preheader, links, background: page, title: root.name }) : null), [root, preheader, links, page]);

  // Export the pictures the email refers to, once per frame.
  const wanted = email ? email.images.map((i) => i.id).join(',') : '';
  useEffect(() => {
    if (wanted === '') {
      setProgress(null);
      return;
    }
    let alive = true;
    setProgress(0);
    client.call('email.export', { ids: wanted.split(',') }).then(
      (result) => {
        if (!alive) return;
        const next: Record<string, Uint8Array> = {};
        // Bytes arrive as a typed array from Figma and as a plain list of numbers in the preview.
        for (const file of result.files) next[file.id] = new Uint8Array(file.bytes as ArrayLike<number>);
        setPictures(next);
        setFailed(result.failed);
        setProgress(null);
      },
      (err: Error) => {
        if (!alive) return;
        setProgress(null);
        toast(err.message, true);
      },
    );
    return () => {
      alive = false;
    };
  }, [wanted, read]);

  const urls = useMemo(() => {
    const out: Record<string, string> = {};
    if (email) for (const image of email.images) if (pictures[image.id]) out[image.file] = pngDataUrl(pictures[image.id]);
    return out;
  }, [wanted, pictures]);
  const srcdoc = useMemo(() => (email ? inlineImages(email.html, urls).replace('</head>', '<style>html{scrollbar-width:thin}</style></head>') : ''), [email, urls]);

  // The preview cannot run scripts or reach the plugin: the sandbox is set before the document is.
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    el.setAttribute('sandbox', '');
    el.srcdoc = srcdoc;
  }, [srcdoc, root === null]);

  if (!read) {
    return (
      <Body>
        <Progress />
      </Body>
    );
  }
  if (!root || !email) {
    return (
      <Body>
        <Empty icon="mail" title="Select a frame" hint={read.reason || 'Auto-layout frames become nested tables with live text. Anything else goes out as a picture.'} />
      </Body>
    );
  }

  const ready = email.images.every((i) => !!pictures[i.id] || failed.indexOf(i.id) !== -1);
  const unlinked = email.buttons.filter((b) => (links[b.id] || '').trim() === '' || linkState(links[b.id]).bad).length;
  const scale = width === 'desktop' ? Math.min(1, PREVIEW_WIDTH / email.width) : 1;
  const notes = email.notes.concat(read.selected > 1 ? [`${read.selected} layers are selected. This is the first one.`] : [], 'Send yourself a test first: Outlook ignores rounded corners, and web fonts fall back to the next one in the list.');
  const download = () => {
    const files = [{ name: 'index.html', data: email.html as string | Uint8Array }];
    for (const image of email.images) if (pictures[image.id]) files.push({ name: image.file, data: pictures[image.id] });
    saveZip(`${fileStem(root.name)}-email.zip`, files);
    toast(`Saved index.html${files.length > 1 ? ` and ${pluralize(files.length - 1, 'image')}` : ''}`);
  };

  return (
    <>
      <Body>
        <div class="k-stack">
          <div class="handoff-mail" style={{ height: `${PREVIEW_HEIGHT}px` }}>
            <iframe ref={frame} title="Email preview" style={{ width: `${PREVIEW_WIDTH / scale}px`, height: `${(PREVIEW_HEIGHT - 2) / scale}px`, transform: `scale(${scale})` }} />
          </div>
          {progress !== null && <Progress value={progress} />}
          <div class="k-line k-between">
            <span class="k-muted k-clip">
              {email.width} px wide · {pluralize(email.liveText, 'live text layer')}
            </span>
            <div class="handoff-narrow">
              <Segmented value={width} options={WIDTHS} onChange={setWidth} />
            </div>
          </div>
        </div>
        {email.wholeImage && <Notice kind="warn">This frame has no auto-layout, so it goes out as one picture with no live text. Give it auto-layout to get tables, text and buttons.</Notice>}
        {email.buttons.length > 0 && (
          <div>
            <SectionHeader title="Buttons" meta={`${email.buttons.length - unlinked} of ${email.buttons.length} linked`} />
            {email.buttons.map((b) => {
              const state = linkState(links[b.id] || '');
              return (
                <Row
                  key={b.id}
                  lead={<IconTile icon="link" tone={state.bad ? 'warning' : 'neutral'} />}
                  title={b.label || 'Button'}
                  sub={state.text}
                  trail={
                    <span class="handoff-link">
                      <Field type="url" value={links[b.id] || ''} placeholder="https://" onInput={(value) => setLinks({ ...links, [b.id]: value })} />
                    </span>
                  }
                />
              );
            })}
          </div>
        )}
        {email.images.length > 0 && (
          <div>
            <SectionHeader title="Images" meta={email.images.length} />
            {email.images.map((image) => {
              const bytes = pictures[image.id];
              return (
                <Row
                  key={image.id}
                  lead={<Thumb src={urls[image.file]} icon="image" contain bordered />}
                  title={image.file.replace(/^images\//, '')}
                  sub={`${sizeText(image.width, image.height)} · PNG at 2x`}
                  trail={bytes ? <span class="k-data">{formatBytes(bytes.length)}</span> : failed.indexOf(image.id) !== -1 ? <Badge kind="fail">Not exported</Badge> : undefined}
                />
              );
            })}
          </div>
        )}
        <div>
          <PropertyRow label="Preview line">
            <Field value={preheader} placeholder="Shown after the subject" onInput={setPreheader} />
          </PropertyRow>
          <PropertyRow label="Background">
            <ColorField value={background} onInput={setBackground} />
          </PropertyRow>
        </div>
        <Notice>{notes.join(' ')}</Notice>
      </Body>
      <Footer meta={unlinked > 0 ? `${pluralize(unlinked, 'link')} to add` : `index.html · ${pluralize(email.images.length, 'image')}`}>
        <Button onClick={() => copy(email.html, 'the HTML')}>Copy</Button>
        <Button variant="primary" disabled={!ready} onClick={download}>
          Download HTML
        </Button>
      </Footer>
    </>
  );
}
