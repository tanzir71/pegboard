// QR codes, UI side: the code on its own paper, and behind it what it holds, how it looks and its logo. From a list makes
// one code per row. Everything is inserted as vectors.
import { useMemo, useState } from 'preact/hooks';
import './qr.css';
import { Body, Button, Footer, IconTile, Notice, Stage, Tabs, copyText, useStored, useToast, type Option } from '@ofp/kit';
import { contrastRatio, hexToRgb, luminance } from '@ofp/shared';
import { client } from '../client';
import { HINTS, NO_FIELDS, QrContentTab, payload, type Content, type QrFields } from '../components/QrContentTab';
import { QrListTab } from '../components/QrListTab';
import { QrLogoTab } from '../components/QrLogoTab';
import { APART, LEVELS, QrLookTab, type QrLook } from '../components/QrLookTab';
import type { Logo } from '../components/logoFile';
import { fluidSvg } from '../lib/previews';
import { BYTE_CAPACITY, logoBox, qrParts, qrSvg } from '../lib/qr';
import { DEFAULT_LOGO } from '../lib/qrCover';
import { makeCode } from '../lib/qrMake';

type Tab = 'content' | 'look' | 'logo' | 'list';

const TABS: ReadonlyArray<Option<Tab>> = [
  { value: 'content', label: 'Content' },
  { value: 'look', label: 'Style' },
  { value: 'logo', label: 'Logo' },
  { value: 'list', label: 'From a list' },
];
// Colours here are content drawn on the canvas, not plugin UI.
const LOOK: QrLook = { level: 'M', style: { size: 240, quiet: 4, shape: 'square', fg: '#000000', bg: '#FFFFFF' }, lastBg: '#FFFFFF' };
const STAGE = 200;

/** The one thing most likely to keep this code from scanning, or ''. */
function warning(look: QrLook, hasLogo: boolean, used: number): string {
  const s = look.style;
  const fg = hexToRgb(s.fg);
  const eyes = hexToRgb(s.eyeColor || s.fg);
  const bg = s.bg ? hexToRgb(s.bg) : null;
  if (hasLogo && used > 1) return 'The logo hides more than this code can repair, so it will not scan. Make the logo smaller or shorten the content.';
  if (fg && eyes && bg) {
    if (luminance(fg) >= luminance(bg) || luminance(eyes) >= luminance(bg)) return 'The code is lighter than its background. Many scanners only read dark codes on a light background.';
    if (Math.min(contrastRatio(fg, bg), contrastRatio(eyes, bg)) < 3) return 'The colours are close to the background. Scanners need a clear difference between them.';
  }
  if (hasLogo && used > 0.75) return 'The logo uses up most of what the code can repair. Test it on a few phones before printing.';
  if (APART.indexOf(s.shape) !== -1 && (s.eyeFrame ?? 'modules') === 'modules') return 'Eyes with gaps in them are harder for a scanner to find. A solid eye frame scans best.';
  if (s.quiet < 4) return 'The QR standard asks for a margin of 4 modules. Less can fail to scan on a busy background.';
  return '';
}

export function QrCodes() {
  const toast = useToast();
  const [tab, setTab] = useStored<Tab>('qr.tab', 'content');
  const [content, setContent] = useState<Content>('text');
  // Only the link is remembered. The other fields can hold a password or personal details, and a logo is not kept either.
  const [link, setLink] = useStored<string>('qr.link', '');
  const [fields, setFields] = useState<QrFields>(NO_FIELDS);
  const [look, setLook] = useStored<QrLook>('qr.look', LOOK);
  const [logo, setLogo] = useState<Logo | null>(null);
  const [busy, setBusy] = useState(false);
  const logoStyle = look.logo ?? DEFAULT_LOGO;

  const text = useMemo(() => payload(content, link, fields), [content, link, fields]);
  const code = useMemo(() => makeCode(text, look.level, logo && { aspect: logo.w / Math.max(1, logo.h), style: logoStyle }), [text, look.level, logo, look.logo]);
  const { qr, place } = code;
  const drawn = qr.error === '';
  const ok = code.problem === '';
  const svg = useMemo(() => (drawn ? qrSvg(qr, look.style, true, place, logo ? logo.uri : '') : ''), [code, look.style, logo]);
  const level = logo ? 'H' : look.level;
  const note = drawn ? warning(look, logo !== null, place ? place.used : 0) : '';

  const insert = () => {
    setBusy(true);
    const box = place ? logoBox(qr, look.style, place) : null;
    client
      .call('qr.insert', {
        svg: qrSvg(qr, look.style, false, place),
        name: 'QR code',
        size: look.style.size,
        background: look.style.bg,
        parts: qrParts(qr, look.style, place).map((p) => p.name),
        logo: logo && box ? { id: logo.id, bytes: logo.bytes, ...box } : null,
      })
      .then(
        () => {
          setBusy(false);
          toast(`Inserted a ${qr.count} by ${qr.count} code`);
        },
        (err: Error) => {
          setBusy(false);
          toast(err.message, true);
        },
      );
  };

  const tabs = <Tabs value={tab} tabs={TABS} onChange={setTab} />;
  if (tab === 'list') {
    return (
      <>
        {tabs}
        <QrListTab look={look} logo={logo} logoStyle={logoStyle} />
      </>
    );
  }
  return (
    <>
      {tabs}
      <Body>
        <Stage height={STAGE}>
          {drawn ? (
            <div class="draw-paper" dangerouslySetInnerHTML={{ __html: fluidSvg(svg, STAGE - 24) }} />
          ) : (
            <div class="draw-hint">
              <IconTile icon="qr" tone="neutral" />
              <span class="k-strong">{text === '' ? HINTS[content] : 'Too long for a QR code'}</span>
              {text !== '' && (
                <span>
                  This is {qr.bytes} bytes and a code with {LEVELS.filter((o) => o.value === level)[0].label} recovery holds {BYTE_CAPACITY[level]}. Shorten it{logo ? ' or remove the logo.' : ' or lower the recovery.'}
                </span>
              )}
            </div>
          )}
        </Stage>
        {note !== '' && <Notice kind="warn">{note}</Notice>}
        {tab === 'content' && <QrContentTab content={content} link={link} fields={fields} onContent={setContent} onLink={setLink} onFields={setFields} />}
        {tab === 'look' && <QrLookTab look={look} hasLogo={logo !== null} onChange={setLook} />}
        {tab === 'logo' && <QrLogoTab logo={logo} style={logoStyle} place={place} onLogo={setLogo} onStyle={(next) => setLook({ ...look, logo: next })} />}
      </Body>
      <Footer meta={drawn ? `${qr.count} × ${qr.count} modules` : 'No code yet'}>
        <Button
          disabled={!ok}
          onClick={() => {
            if (copyText(svg)) toast('SVG copied');
            else toast('Could not copy to the clipboard', true);
          }}
        >
          Copy SVG
        </Button>
        <Button variant="primary" disabled={!ok || busy} onClick={insert}>
          Insert {look.style.size} px
        </Button>
      </Footer>
    </>
  );
}
