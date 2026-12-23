// QR codes, UI side: the code on its own paper, what it holds, then how it looks. Insert it as one vector or copy the SVG.
import { useMemo, useState } from 'preact/hooks';
import { Body, Button, Chips, Field, Footer, IconTile, Notice, NumberField, PropertyRow, Segmented, Select, Slider, Stage, TextArea, Toggle, copyText, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { hexToRgb, luminance } from '@ofp/shared';
import { client } from '../client';
import { Colour, OptionalColour } from '../components/Colour';
import { fluidSvg } from '../lib/previews';
import { BYTE_CAPACITY, emailPayload, encodeQr, qrSvg, vcardPayload, wifiPayload, type ContactFields, type EmailFields, type Level, type ModuleShape, type QrStyle, type WifiFields, type WifiSecurity } from '../lib/qr';

type Content = 'text' | 'wifi' | 'contact' | 'email';

/** What is typed for a network, a contact or an email. It can hold a Wi-Fi password or personal details, so it is never stored. */
interface QrFields {
  wifi: WifiFields;
  contact: ContactFields;
  email: EmailFields;
}

/** How the code looks. Remembered between sessions. */
interface QrLook {
  level: Level;
  style: QrStyle;
  /** The background colour to go back to when the background is switched on again. */
  lastBg: string;
}

const CONTENTS: ReadonlyArray<ChipOption<Content>> = [
  { value: 'text', label: 'Link or text' },
  { value: 'wifi', label: 'Wi-Fi' },
  { value: 'contact', label: 'Contact' },
  { value: 'email', label: 'Email' },
];
const HINTS: Record<Content, string> = {
  text: 'Type a link or any text to see its code',
  wifi: 'Type the network name to see its code',
  contact: 'Fill in a name or a number to see the code',
  email: 'Type an address to see its code',
};
const LEVELS: ReadonlyArray<Option<Level>> = [
  { value: 'L', label: '7%' },
  { value: 'M', label: '15%' },
  { value: 'Q', label: '25%' },
  { value: 'H', label: '30%' },
];
const SHAPES: ReadonlyArray<Option<ModuleShape>> = [
  { value: 'square', label: 'Squares' },
  { value: 'dot', label: 'Dots' },
];
const SECURITY: ReadonlyArray<Option<WifiSecurity>> = [
  { value: 'WPA', label: 'WPA, WPA2 or WPA3' },
  { value: 'WEP', label: 'WEP' },
  { value: 'nopass', label: 'No password' },
];
const FIELDS: QrFields = {
  wifi: { ssid: '', password: '', security: 'WPA', hidden: false },
  contact: { firstName: '', lastName: '', organisation: '', title: '', phone: '', email: '', website: '' },
  email: { to: '', subject: '', body: '' },
};
// Colours here are content drawn on the canvas, not plugin UI.
const LOOK: QrLook = { level: 'M', style: { size: 240, quiet: 4, shape: 'square', fg: '#000000', bg: '#FFFFFF' }, lastBg: '#FFFFFF' };
const STAGE = 200;

/** The text to encode, or '' while the fields that matter are still empty. */
function payload(content: Content, link: string, s: QrFields): string {
  if (content === 'wifi') return s.wifi.ssid.trim() ? wifiPayload(s.wifi) : '';
  if (content === 'contact') {
    const c = s.contact;
    return [c.firstName, c.lastName, c.organisation, c.phone, c.email, c.website].some((v) => v.trim() !== '') ? vcardPayload(c) : '';
  }
  if (content === 'email') return s.email.to.trim() ? emailPayload(s.email) : '';
  return link.trim();
}

export function QrCodes() {
  const toast = useToast();
  const [content, setContent] = useState<Content>('text');
  // Only the link is remembered. See QrFields for what is not.
  const [link, setLink] = useStored<string>('qr.link', '');
  const [fields, setFields] = useState<QrFields>(FIELDS);
  const [look, setLook] = useStored<QrLook>('qr.look', LOOK);
  const [busy, setBusy] = useState(false);
  const style = (next: Partial<QrStyle>) => setLook({ ...look, style: { ...look.style, ...next } });
  const wifi = (next: Partial<WifiFields>) => setFields({ ...fields, wifi: { ...fields.wifi, ...next } });
  const contact = (next: Partial<ContactFields>) => setFields({ ...fields, contact: { ...fields.contact, ...next } });
  const email = (next: Partial<EmailFields>) => setFields({ ...fields, email: { ...fields.email, ...next } });

  const text = useMemo(() => payload(content, link, fields), [content, link, fields]);
  const qr = useMemo(() => encodeQr(text, look.level), [text, look.level]);
  const ok = qr.error === '';
  const svg = useMemo(() => (ok ? qrSvg(qr, look.style) : ''), [qr, look.style, ok]);

  const fg = hexToRgb(look.style.fg);
  const bg = look.style.bg ? hexToRgb(look.style.bg) : null;
  const inverted = fg !== null && bg !== null && luminance(fg) >= luminance(bg);

  const insert = () => {
    setBusy(true);
    client.call('qr.insert', { svg: qrSvg(qr, look.style, false), name: 'QR code', size: look.style.size, background: look.style.bg }).then(
      () => {
        setBusy(false);
        toast(`Inserted a ${qr.count} by ${qr.count} code as one vector`);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };

  return (
    <>
      <Body>
        <Stage height={STAGE}>
          {ok ? (
            <div class="draw-paper" dangerouslySetInnerHTML={{ __html: fluidSvg(svg, STAGE - 24) }} />
          ) : (
            <div class="draw-hint">
              <IconTile icon="qr" tone="neutral" />
              <span class="k-strong">{text === '' ? HINTS[content] : 'Too long for a QR code'}</span>
              {text !== '' && (
                <span>
                  This is {qr.bytes} bytes and a code with {LEVELS.filter((o) => o.value === look.level)[0].label} recovery holds {BYTE_CAPACITY[look.level]}. Shorten it or lower the
                  recovery.
                </span>
              )}
            </div>
          )}
        </Stage>
        <Chips value={content} options={CONTENTS} onChange={setContent} />
        {content === 'text' && <TextArea value={link} rows={2} placeholder="https://" onInput={setLink} />}
        {content === 'wifi' && (
          <div class="draw-props">
            <Field label="Network" value={fields.wifi.ssid} placeholder="Name as phones show it" onInput={(ssid) => wifi({ ssid })} />
            <Select label="Security" value={fields.wifi.security} options={SECURITY} onChange={(security) => wifi({ security })} />
            {fields.wifi.security !== 'nopass' && <Field label="Password" value={fields.wifi.password} mono placeholder="Not saved" onInput={(password) => wifi({ password })} />}
            <Toggle label="Hidden network" checked={fields.wifi.hidden} onChange={(hidden) => wifi({ hidden })} />
          </div>
        )}
        {content === 'contact' && (
          <div class="draw-props">
            <Field label="First name" value={fields.contact.firstName} onInput={(firstName) => contact({ firstName })} />
            <Field label="Last name" value={fields.contact.lastName} onInput={(lastName) => contact({ lastName })} />
            <Field label="Company" value={fields.contact.organisation} onInput={(organisation) => contact({ organisation })} />
            <Field label="Job title" value={fields.contact.title} onInput={(title) => contact({ title })} />
            <Field label="Phone" value={fields.contact.phone} onInput={(phone) => contact({ phone })} />
            <Field label="Email" value={fields.contact.email} onInput={(value) => contact({ email: value })} />
            <Field label="Website" value={fields.contact.website} onInput={(website) => contact({ website })} />
          </div>
        )}
        {content === 'email' && (
          <div class="draw-props">
            <Field label="To" value={fields.email.to} placeholder="name@company.com" onInput={(to) => email({ to })} />
            <Field label="Subject" value={fields.email.subject} onInput={(subject) => email({ subject })} />
            <TextArea value={fields.email.body} rows={3} placeholder="Message" onInput={(body) => email({ body })} />
          </div>
        )}
        {ok && inverted && <Notice kind="warn">The code is lighter than its background. Many scanners only read dark codes on a light background.</Notice>}
        {ok && look.style.quiet < 4 && <Notice>The QR standard asks for a margin of 4 modules. Less can fail to scan on a busy background.</Notice>}

        <div class="draw-props">
          <Segmented label="Shape" value={look.style.shape} options={SHAPES} onChange={(shape) => style({ shape })} />
          <Segmented label="Recovery" value={look.level} options={LEVELS} onChange={(level) => setLook({ ...look, level })} />
          <Colour label="Colour" value={look.style.fg} onChange={(value) => style({ fg: value })} />
          <OptionalColour
            label="Background"
            value={look.style.bg}
            off="Clear"
            onChange={(value) => setLook({ ...look, lastBg: value, style: { ...look.style, bg: value } })}
            onToggle={(on) => style({ bg: on ? look.lastBg : null })}
          />
          <Slider label="Margin" value={look.style.quiet} min={0} max={10} suffix=" modules" onInput={(quiet) => style({ quiet: Math.round(quiet) })} />
          <PropertyRow label="Size">
            <NumberField value={look.style.size} min={32} max={4096} suffix="px" onInput={(size) => style({ size })} />
          </PropertyRow>
        </div>
        <span class="k-muted">Recovery is how much of the code can be covered or worn and still scan. More makes a denser code.</span>
      </Body>
      <Footer meta={ok ? `${qr.count} × ${qr.count} modules` : 'No code yet'}>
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
