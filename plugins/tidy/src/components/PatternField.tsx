// A code field with chips under it. A chip drops its token into the field where the caret last was.
import { useRef } from 'preact/hooks';
import { Chip } from '@ofp/kit';

export interface PatternToken {
  /** What the chip says. */
  label: string;
  /** What it puts in the field. */
  insert: string;
  /** What the token stands for, as the chip's tooltip. */
  hint: string;
}

export function PatternField(props: { value: string; onInput: (value: string) => void; placeholder?: string; hint: string; tokens: ReadonlyArray<PatternToken> }) {
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<{ start: number; end: number } | null>(null);

  const remember = () => {
    const el = input.current;
    if (el) caret.current = { start: el.selectionStart ?? el.value.length, end: el.selectionEnd ?? el.value.length };
  };

  const insert = (token: string) => {
    const value = props.value;
    let start = value.length;
    let end = value.length;
    let text = token;
    if (caret.current) {
      start = Math.min(caret.current.start, value.length);
      end = Math.min(Math.max(caret.current.end, start), value.length);
    } else if (value !== '' && !/\s$/.test(value)) {
      // The field was never clicked: add to the end, as a new word.
      text = ` ${token}`;
    }
    const at = start + text.length;
    caret.current = { start: at, end: at };
    props.onInput(value.slice(0, start) + text + value.slice(end));
    // Put the caret back after the new value has been drawn.
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(at, at);
    });
  };

  return (
    <div class="k-stack">
      <label class="k-field">
        <span class="k-input is-mono">
          <input
            ref={input}
            type="text"
            aria-label={props.hint}
            value={props.value}
            placeholder={props.placeholder}
            spellcheck={false}
            onInput={(e) => {
              props.onInput((e.currentTarget as HTMLInputElement).value);
              remember();
            }}
            onSelect={remember}
            onKeyUp={remember}
            onClick={remember}
            onBlur={remember}
          />
        </span>
      </label>
      <div class="k-chips">
        {props.tokens.map((token) => (
          <Chip key={token.label} title={token.hint} onClick={() => insert(token.insert)}>
            {token.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}
