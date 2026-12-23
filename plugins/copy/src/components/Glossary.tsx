// Terms with a set translation, one row per term. A row opens into one field per chosen language.
import { useState } from 'preact/hooks';
import { Button, Field, Icon, Row, SectionHeader } from '@ofp/kit';
import { languageByCode, type Language } from '../lib/languages';
import type { GlossaryEntry } from '../lib/translate';

const nameOf = (code: string): string => {
  const language = languageByCode(code);
  return language ? language.name : code;
};

export function Glossary(props: { entries: ReadonlyArray<GlossaryEntry>; languages: ReadonlyArray<Language>; onChange: (entries: GlossaryEntry[]) => void }) {
  const { entries, languages } = props;
  const [open, setOpen] = useState(-1);
  const replace = (index: number, next: GlossaryEntry) => props.onChange(entries.map((e, i) => (i === index ? next : e)));
  return (
    <>
      <div class="copy-glossary-head">
        <SectionHeader inset title="Set translations" meta={entries.length > 0 ? String(entries.length) : undefined} />
        <Button
          size="s"
          variant="quiet"
          onClick={() => {
            props.onChange(entries.concat({ term: '', to: {} }));
            setOpen(entries.length);
          }}
        >
          <Icon name="plus" size={12} />
          Add a term
        </Button>
      </div>
      {entries.map((entry, index) => {
        const set = Object.keys(entry.to).filter((code) => entry.to[code].trim() !== '');
        if (open !== index) {
          return <Row key={index} compact title={entry.term || 'New term'} sub={set.length > 0 ? set.map((code) => `${nameOf(code)}: ${entry.to[code]}`).join(', ') : 'No translation set yet'} onClick={() => setOpen(index)} />;
        }
        return (
          <div class="copy-under" key={index}>
            <Field label="Term" value={entry.term} placeholder="basket" onInput={(term) => replace(index, { ...entry, term })} />
            {languages.length === 0 && <span class="k-muted">Pick a language first to set its word.</span>}
            {languages.map((l) => (
              <Field key={l.code} label={l.name} value={entry.to[l.code] || ''} placeholder="As the model sees fit" onInput={(word) => replace(index, { ...entry, to: { ...entry.to, [l.code]: word } })} />
            ))}
            <div class="k-line k-between">
              <Button
                size="s"
                variant="quiet"
                onClick={() => {
                  props.onChange(entries.filter((_, i) => i !== index));
                  setOpen(-1);
                }}
              >
                Remove
              </Button>
              <Button
                size="s"
                onClick={() => {
                  if (entry.term.trim() === '') props.onChange(entries.filter((_, i) => i !== index));
                  setOpen(-1);
                }}
              >
                Done
              </Button>
            </div>
          </div>
        );
      })}
    </>
  );
}
