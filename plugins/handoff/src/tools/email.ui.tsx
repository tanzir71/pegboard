// Email, UI side: the email as it will arrive on a phone or a desktop, by day or night, with its links and pictures.
// The second tab holds ready-made blocks to put on the canvas.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Badge, Body, Button, ColorField, Empty, Field, Footer, IconButton, IconTile, Meter, Notice, Progress, PropertyRow, Row, SectionHeader, Segmented, Tabs, Thumb, Toggle, saveZip, useSelection, useStored, useToast, type Option } from '@ofp/kit';
import { formatBytes, num, pluralize } from '@ofp/shared';
import { client } from '../client';
import { BlockPicker } from '../components/BlockPicker';
import { sizeText, useCopy } from '../components/parts';
import { DEFAULT_EMAIL_OPTIONS, GMAIL_LIMIT, buildEmail, emailPreview, isEmailLink, pngDataUrl } from '../lib/email';
import { DEFAULT_ACCENT } from '../lib/emailBlocks';
import { NO_EMAIL_SETTINGS, type EmailSettings } from '../lib/emailSettings';
import { fileStem } from '../lib/names';
import { normalizeHex } from '../lib/specs';
import type { EmailRead } from './email.main';

type Tab = 'export' | 'blocks';
const TABS: ReadonlyArray<Option<Tab>> = [
  { value: 'export', label: 'Export' },
  { value: 'blocks', label: 'Blocks' },
];
type Width = 'phone' | 'desktop';
const WIDTHS: ReadonlyArray<Option<Width>> = [
  { value: 'phone', label: 'Phone' },
  { value: 'desktop', label: 'Desktop' },
];
const PREVIEW_WIDTH = 334;
const PREVIEW_HEIGHT = 292;
/** A desktop window is wider than the email, so the colour around it shows. */
const DESKTOP_MARGIN = 80;
/** How long to wait after the last key before writing to the frame. */
const SAVE_AFTER = 500;

/** What an address says about itself. Merge tags such as {{link}} or *|URL|* are fine. */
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
  /** Null until the person picks a tab: with a frame selected it opens on the email, without one on the blocks. */
  const [tab, setTab] = useStored<Tab | null>('email.tab', null);
  const [width, setWidth] = useStored<Width>('email.width', 'phone');
  const [dark, setDark] = useStored<boolean>('email.dark', true);
  const [night, setNight] = useState(false);
  const [settings, setSettings] = useState<EmailSettings>(NO_EMAIL_SETTINGS);
  const [background, setBackground] = useStored<string>('email.background', DEFAULT_EMAIL_OPTIONS.background);
  const [blocks, setBlocks] = useStored<string[]>('email.blocks', []);
  const [accent, setAccent] = useStored<string>('email.accent', DEFAULT_ACCENT);
  /** Exported PNG bytes by layer id. */
  const [pictures, setPictures] = useState<Record<string, Uint8Array>>({});
  const [failed, setFailed] = useState<string[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    client.call('email.read').then(
      (next) => {
        if (!alive) return;
        setRead(next);
        setSettings(next.settings || NO_EMAIL_SETTINGS);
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

  // What is typed is kept on the frame, a moment after the last key.
  const waiting = useRef<{ timer: number; send: () => void } | null>(null);
  const flush = () => {
    if (!waiting.current) return;
    clearTimeout(waiting.current.timer);
    waiting.current.send();
    waiting.current = null;
  };
  const change = (patch: Partial<EmailSettings>) => {
    if (!root) return;
    const next = { ...settings, ...patch };
    const id = root.id;
    setSettings(next);
    if (waiting.current) clearTimeout(waiting.current.timer);
    const send = () => {
      waiting.current = null;
      client.call('email.save', { id, settings: next }).catch((err: Error) => toast(err.message, true));
    };
    waiting.current = { send, timer: window.setTimeout(send, SAVE_AFTER) };
  };
  useEffect(() => flush, [selection]);

  const variables = read && read.snapshot ? read.snapshot.variables : undefined;
  const email = useMemo(
    () => (root ? buildEmail(root, { preheader: settings.preheader, links: settings.links, alts: settings.alts, stack: settings.stack, background: page, title: root.name, dark, variables }) : null),
    [root, settings, page, dark],
  );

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
  const srcdoc = useMemo(() => (email ? emailPreview(email.html, urls, dark && night) : ''), [email, urls, dark, night]);

  // The preview cannot run scripts or reach the plugin: the sandbox is set before the document is.
  const frame = useRef<HTMLIFrameElement>(null);
  const shown: Tab = tab || (root ? 'export' : 'blocks');
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    el.setAttribute('sandbox', '');
    el.srcdoc = srcdoc;
  }, [srcdoc, root === null, shown]);

  if (!read) {
    return (
      <Body>
        <Progress />
      </Body>
    );
  }

  const tabs = <Tabs value={shown} tabs={TABS} onChange={setTab} />;
  if (shown === 'blocks') {
    const colour = normalizeHex(accent);
    const insert = () => {
      setBusy(true);
      client.call('email.insert', { blocks, accent: colour || DEFAULT_ACCENT }).then(
        (result) => {
          setBusy(false);
          setBlocks([]);
          setTab('export');
          toast(result.created ? `Made an email of ${pluralize(result.added, 'block')}` : `Added ${pluralize(result.added, 'block')} to ${result.name}`);
        },
        (err: Error) => {
          setBusy(false);
          toast(err.message, true);
        },
      );
    };
    return (
      <>
        {tabs}
        <Body>
          <BlockPicker accent={colour || DEFAULT_ACCENT} typed={accent} picked={blocks} onAccent={setAccent} onPick={setBlocks} />
        </Body>
        <Footer meta={read.target ? `Goes into ${read.target}` : 'Makes a new 600 px email'}>
          {blocks.length > 0 && <Button onClick={() => setBlocks([])}>Clear</Button>}
          <Button variant="primary" disabled={blocks.length === 0 || busy} onClick={insert}>
            {blocks.length === 0 ? 'Add blocks' : `Add ${pluralize(blocks.length, 'block')}`}
          </Button>
        </Footer>
      </>
    );
  }
  if (!root || !email) {
    return (
      <>
        {tabs}
        <Body>
          <Empty icon="mail" title="Select a frame" hint={read.reason || 'Auto-layout frames become nested tables with live text. Anything else goes out as a picture.'}>
            <Button onClick={() => setTab('blocks')}>Start from blocks</Button>
          </Empty>
        </Body>
      </>
    );
  }

  const addressOf = (id: string, own?: string) => settings.links[id] || own || '';
  const ready = email.images.every((i) => !!pictures[i.id] || failed.indexOf(i.id) !== -1);
  const unlinked = email.buttons.filter((b) => addressOf(b.id, b.link).trim() === '' || linkState(addressOf(b.id, b.link)).bad).length;
  const undescribed = email.images.filter((i) => i.alt === '').length;
  const wide = email.width + DESKTOP_MARGIN;
  const scale = width === 'desktop' ? Math.min(1, PREVIEW_WIDTH / wide) : 1;
  const kb = email.bytes / 1024;
  const over = email.bytes > GMAIL_LIMIT;
  const fonts = email.fonts.map((f) => `${f.family} is not on every device: ${f.fallback} takes over where a mail client cannot load it.`);
  const notes = email.notes.concat(read.selected > 1 ? [`${read.selected} layers are selected. This is the first one.`] : [], fonts, 'Send yourself a test first: Outlook on Windows ignores rounded corners on everything but buttons.');
  const download = () => {
    const files = [{ name: 'index.html', data: email.html as string | Uint8Array }];
    for (const image of email.images) if (pictures[image.id]) files.push({ name: image.file, data: pictures[image.id] });
    saveZip(`${fileStem(root.name)}-email.zip`, files);
    toast(`Saved index.html${files.length > 1 ? ` and ${pluralize(files.length - 1, 'image')}` : ''}`);
  };

  return (
    <>
      {tabs}
      <Body>
        <div class="k-stack">
          <div class="handoff-mail" style={{ height: `${PREVIEW_HEIGHT}px` }}>
            <iframe ref={frame} title="Email preview" style={{ width: `${PREVIEW_WIDTH / scale}px`, height: `${(PREVIEW_HEIGHT - 2) / scale}px`, transform: `scale(${scale})` }} />
          </div>
          {progress !== null && <Progress value={progress} />}
          <div class="k-line k-between">
            <span class="handoff-weight" title="Gmail cuts a message off past 102 KB of HTML">
              <span class={over ? 'handoff-over' : 'k-muted'}>{num(kb, kb < 10 ? 1 : 0)} KB of 102 KB</span>
              <Meter
                parts={[
                  { value: Math.min(kb, 102), kind: over ? 'fail' : 'info', label: 'KB used' },
                  { value: Math.max(0, 102 - kb), kind: 'rest', label: 'KB left' },
                ]}
              />
            </span>
            <span class="k-line">
              {dark && <IconButton icon="moon" label="Show dark mode" active={night} onClick={() => setNight(!night)} />}
              <div class="handoff-narrow">
                <Segmented value={width} options={WIDTHS} onChange={setWidth} />
              </div>
            </span>
          </div>
        </div>
        {email.wholeImage && <Notice kind="warn">This frame has no auto-layout, so it goes out as one picture with no live text. Give it auto-layout to get tables, text and buttons.</Notice>}
        {email.buttons.length > 0 && (
          <div>
            <SectionHeader title="Buttons and links" meta={`${email.buttons.length - unlinked} of ${email.buttons.length} set`} />
            {email.buttons.map((b) => {
              const state = linkState(addressOf(b.id, b.link));
              return (
                <Row
                  key={b.id}
                  lead={<IconTile icon="link" tone={state.bad ? 'warning' : 'neutral'} />}
                  title={b.label || 'Button'}
                  sub={state.text}
                  trail={
                    <span class="handoff-link">
                      <Field type="url" value={settings.links[b.id] || ''} placeholder={b.link || 'https://'} onInput={(value) => change({ links: { ...settings.links, [b.id]: value } })} />
                    </span>
                  }
                />
              );
            })}
          </div>
        )}
        {email.images.length > 0 && (
          <div>
            <SectionHeader title="Images" meta={undescribed > 0 ? `${undescribed} without a description` : email.images.length} />
            {email.images.map((image) => {
              const bytes = pictures[image.id];
              return (
                <Row
                  key={image.id}
                  lead={<Thumb src={urls[image.file]} icon="image" contain bordered />}
                  title={image.file.replace(/^images\//, '')}
                  sub={failed.indexOf(image.id) !== -1 ? <Badge kind="fail">Not exported</Badge> : `${sizeText(image.width, image.height)}${bytes ? ` · ${formatBytes(bytes.length)}` : ''}`}
                  hint={image.reason ? `${image.reason}, so its text goes out as a picture` : undefined}
                  trail={
                    <span class="handoff-link is-pair">
                      <Field value={settings.alts[image.id] !== undefined ? settings.alts[image.id] : image.alt} placeholder="Describe the picture" onInput={(value) => change({ alts: { ...settings.alts, [image.id]: value } })} />
                      <Field type="url" value={settings.links[image.id] || ''} placeholder={image.link || 'https://'} onInput={(value) => change({ links: { ...settings.links, [image.id]: value } })} />
                    </span>
                  }
                />
              );
            })}
          </div>
        )}
        <div>
          <PropertyRow label="Preview line">
            <Field value={settings.preheader} placeholder="Shown after the subject" onInput={(preheader) => change({ preheader })} />
          </PropertyRow>
          <PropertyRow label="Background">
            <ColorField value={background} onInput={setBackground} />
          </PropertyRow>
          <Toggle label="Dark mode colours" checked={dark} onChange={setDark} />
          {email.rows.map((r) => (
            <Toggle key={r.id} label={`Stack ${r.name} on phones`} checked={r.stacks} onChange={(on) => change({ stack: { ...settings.stack, [r.id]: on } })} />
          ))}
        </div>
        <Notice>
          {notes.map((n) => (
            <div key={n}>{n}</div>
          ))}
        </Notice>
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
