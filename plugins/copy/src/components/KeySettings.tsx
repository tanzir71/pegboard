// The Claude API key and model, shared by Translate, Proofread and Rewrite.
// The key lives in Figma's client storage on this machine. It is never logged and never put in a message.
import { useState } from 'preact/hooks';
import { Button, Field, IconTile, Row, Select, useStored } from '@ofp/kit';
import { DEFAULT_MODEL, EMPTY_SETTINGS, MODELS, SETTINGS_KEY, type LlmSettings, type ModelId } from '../lib/llm';

function clean(stored: LlmSettings): LlmSettings {
  const apiKey = typeof stored.apiKey === 'string' ? stored.apiKey : '';
  const known = MODELS.some((m) => m.value === stored.model);
  return { apiKey, model: known ? stored.model : DEFAULT_MODEL };
}

/** The stored settings, with a model that is no longer offered replaced by the default. `ready` is false until storage has answered. */
export function useLlmSettings(): [LlmSettings, (next: LlmSettings) => void, boolean] {
  const [stored, setStored, ready] = useStored<LlmSettings>(SETTINGS_KEY, EMPTY_SETTINGS);
  return [clean(stored || EMPTY_SETTINGS), setStored, ready];
}

export function hasKey(settings: LlmSettings): boolean {
  return settings.apiKey.trim() !== '';
}

export function modelLabel(model: ModelId): string {
  const found = MODELS.filter((m) => m.value === model)[0];
  return found ? found.label : model;
}

/**
 * The strip above the footer: which model is used and what will be sent to it.
 * It opens into the key and model fields when no key is saved, or when Edit is pressed.
 */
export function ModelStrip(props: { settings: LlmSettings; onChange: (next: LlmSettings) => void; ready: boolean; disabled?: boolean; note: string }) {
  const { settings } = props;
  const saved = hasKey(settings);
  // Open while a key is being typed, so the form does not fold away after the first character.
  const [open, setOpen] = useState(false);
  if (!props.ready) return null;

  if (saved && !open) {
    return (
      <div class="copy-model">
        <Row
          lead={<IconTile icon="key" tone="neutral" />}
          title={`${modelLabel(settings.model)} · key saved`}
          sub={props.note}
          hint={props.note}
          trail={
            <Button size="s" disabled={props.disabled} onClick={() => setOpen(true)}>
              Edit
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div class="copy-model copy-model-form">
      <div class="k-line k-between">
        <span class="k-strong">{open && saved ? 'Key and model' : 'Add your Claude API key'}</span>
        {saved && (
          <span class="k-line">
            <Button
              variant="quiet"
              size="s"
              onClick={() => {
                props.onChange({ apiKey: '', model: settings.model });
                setOpen(false);
              }}
            >
              Remove key
            </Button>
            <Button size="s" onClick={() => setOpen(false)}>
              Done
            </Button>
          </span>
        )}
      </div>
      <Field
        label="API key"
        type="password"
        mono
        value={settings.apiKey}
        placeholder="sk-ant-…"
        disabled={props.disabled}
        onInput={(apiKey) => {
          setOpen(true);
          props.onChange({ apiKey: apiKey.trim(), model: settings.model });
        }}
      />
      <Select label="Model" value={settings.model} options={MODELS} onChange={(model) => props.onChange({ apiKey: settings.apiKey, model })} />
      <span class="k-muted">The key is kept only on this machine, in Figma's client storage. The text you choose goes to api.anthropic.com with it, and nowhere else.</span>
    </div>
  );
}
