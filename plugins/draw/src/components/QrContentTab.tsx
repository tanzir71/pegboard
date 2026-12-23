// What a QR code holds: one form for each kind of content. Apart from a link nothing typed here is ever stored, since it
// can be a Wi-Fi password or somebody's details.
import { Chips, Field, Select, TextArea, Toggle, type ChipOption, type Option } from '@ofp/kit';
import {
  emailPayload,
  eventPayload,
  parsePlace,
  phonePayload,
  placePayload,
  smsPayload,
  vcardPayload,
  wifiPayload,
  type ContactFields,
  type EmailFields,
  type EventFields,
  type SmsFields,
  type WifiFields,
  type WifiSecurity,
} from '../lib/qr';

export type Content = 'text' | 'wifi' | 'contact' | 'event' | 'email' | 'sms' | 'phone' | 'place';

export interface QrFields {
  wifi: WifiFields;
  contact: ContactFields;
  event: EventFields;
  email: EmailFields;
  sms: SmsFields;
  phone: string;
  place: string;
}

const CONTENTS: ReadonlyArray<ChipOption<Content>> = [
  { value: 'text', label: 'Link or text' },
  { value: 'wifi', label: 'Wi-Fi' },
  { value: 'contact', label: 'Contact' },
  { value: 'event', label: 'Event' },
  { value: 'email', label: 'Email' },
  { value: 'sms', label: 'Text message' },
  { value: 'phone', label: 'Phone' },
  { value: 'place', label: 'Place' },
];
export const HINTS: Record<Content, string> = {
  text: 'Type a link or any text to see its code',
  wifi: 'Type the network name to see its code',
  contact: 'Fill in a name or a number to see the code',
  event: 'Give the event a name and a date',
  email: 'Type an address to see its code',
  sms: 'Type the number the message goes to',
  phone: 'Type a phone number to see its code',
  place: 'Type or paste coordinates to see their code',
};
const SECURITY: ReadonlyArray<Option<WifiSecurity>> = [
  { value: 'WPA', label: 'WPA, WPA2 or WPA3' },
  { value: 'WEP', label: 'WEP' },
  { value: 'nopass', label: 'No password' },
];
export const NO_FIELDS: QrFields = {
  wifi: { ssid: '', password: '', security: 'WPA', hidden: false },
  contact: { firstName: '', lastName: '', organisation: '', title: '', phone: '', email: '', website: '' },
  event: { title: '', date: '', start: '', end: '', place: '', notes: '' },
  email: { to: '', subject: '', body: '' },
  sms: { to: '', body: '' },
  phone: '',
  place: '',
};

/** The text to encode, or '' while the fields that matter are still empty. */
export function payload(content: Content, link: string, s: QrFields): string {
  const digits = (value: string) => /\d/.test(value);
  if (content === 'wifi') return s.wifi.ssid.trim() ? wifiPayload(s.wifi) : '';
  if (content === 'contact') {
    const c = s.contact;
    return [c.firstName, c.lastName, c.organisation, c.phone, c.email, c.website].some((v) => v.trim() !== '') ? vcardPayload(c) : '';
  }
  if (content === 'event') return s.event.title.trim() && s.event.date ? eventPayload(s.event) : '';
  if (content === 'email') return s.email.to.trim() ? emailPayload(s.email) : '';
  if (content === 'sms') return digits(s.sms.to) ? smsPayload(s.sms) : '';
  if (content === 'phone') return digits(s.phone) ? phonePayload(s.phone) : '';
  if (content === 'place') {
    const place = parsePlace(s.place);
    return place ? placePayload(place) : '';
  }
  return link.trim();
}

function When(props: { type: 'date' | 'time'; label: string; value: string; onInput: (value: string) => void }) {
  return (
    <span class="k-input">
      <input type={props.type} aria-label={props.label} title={props.label} value={props.value} onInput={(e) => props.onInput((e.currentTarget as HTMLInputElement).value)} />
    </span>
  );
}

export function QrContentTab(props: { content: Content; link: string; fields: QrFields; onContent: (content: Content) => void; onLink: (link: string) => void; onFields: (fields: QrFields) => void }) {
  const { content, fields } = props;
  const set = <K extends 'wifi' | 'contact' | 'event' | 'email' | 'sms'>(key: K, next: Partial<QrFields[K]>) => props.onFields({ ...fields, [key]: { ...fields[key], ...next } });
  return (
    <>
      <Chips value={content} options={CONTENTS} onChange={props.onContent} />
      {content === 'text' && <TextArea value={props.link} rows={3} placeholder="https://" onInput={props.onLink} />}
      {content === 'wifi' && (
        <div class="draw-props">
          <Field label="Network" value={fields.wifi.ssid} placeholder="Name as phones show it" onInput={(ssid) => set('wifi', { ssid })} />
          <Select label="Security" value={fields.wifi.security} options={SECURITY} onChange={(security) => set('wifi', { security })} />
          {fields.wifi.security !== 'nopass' && <Field label="Password" value={fields.wifi.password} mono placeholder="Not saved" onInput={(password) => set('wifi', { password })} />}
          <Toggle label="Hidden network" checked={fields.wifi.hidden} onChange={(hidden) => set('wifi', { hidden })} />
        </div>
      )}
      {content === 'contact' && (
        <div class="draw-props">
          <Field label="First name" value={fields.contact.firstName} onInput={(firstName) => set('contact', { firstName })} />
          <Field label="Last name" value={fields.contact.lastName} onInput={(lastName) => set('contact', { lastName })} />
          <Field label="Company" value={fields.contact.organisation} onInput={(organisation) => set('contact', { organisation })} />
          <Field label="Job title" value={fields.contact.title} onInput={(title) => set('contact', { title })} />
          <Field label="Phone" value={fields.contact.phone} onInput={(phone) => set('contact', { phone })} />
          <Field label="Email" value={fields.contact.email} onInput={(email) => set('contact', { email })} />
          <Field label="Website" value={fields.contact.website} onInput={(website) => set('contact', { website })} />
        </div>
      )}
      {content === 'event' && (
        <div class="draw-props">
          <Field label="Event" value={fields.event.title} placeholder="Name in the calendar" onInput={(title) => set('event', { title })} />
          <div class="k-field">
            <span class="k-label">Date</span>
            <span class="draw-when">
              <When type="date" label="Date" value={fields.event.date} onInput={(date) => set('event', { date })} />
            </span>
          </div>
          <div class="k-field">
            <span class="k-label">From and to</span>
            <span class="draw-when">
              <When type="time" label="Starts" value={fields.event.start} onInput={(start) => set('event', { start })} />
              <When type="time" label="Ends" value={fields.event.end} onInput={(end) => set('event', { end })} />
            </span>
          </div>
          <Field label="Where" value={fields.event.place} onInput={(place) => set('event', { place })} />
          <Field label="Notes" value={fields.event.notes} onInput={(notes) => set('event', { notes })} />
          {fields.event.start === '' && <span class="k-muted">Without times it covers the whole day.</span>}
        </div>
      )}
      {content === 'email' && (
        <div class="draw-props">
          <Field label="To" value={fields.email.to} placeholder="name@company.com" onInput={(to) => set('email', { to })} />
          <Field label="Subject" value={fields.email.subject} onInput={(subject) => set('email', { subject })} />
          <TextArea value={fields.email.body} rows={3} placeholder="Message" onInput={(body) => set('email', { body })} />
        </div>
      )}
      {content === 'sms' && (
        <div class="draw-props">
          <Field label="To" value={fields.sms.to} placeholder="+44 20 7946 0123" onInput={(to) => set('sms', { to })} />
          <TextArea value={fields.sms.body} rows={3} placeholder="Message" onInput={(body) => set('sms', { body })} />
        </div>
      )}
      {content === 'phone' && <Field label="Number" value={fields.phone} placeholder="+44 20 7946 0123" onInput={(phone) => props.onFields({ ...fields, phone })} />}
      {content === 'place' && (
        <div class="draw-props">
          <Field label="Coordinates" value={fields.place} placeholder="55.6761, 12.5683" onInput={(place) => props.onFields({ ...fields, place })} />
          {fields.place.trim() !== '' && parsePlace(fields.place) === null && <span class="k-muted">Latitude first, then longitude, with a dot for decimals.</span>}
        </div>
      )}
    </>
  );
}
