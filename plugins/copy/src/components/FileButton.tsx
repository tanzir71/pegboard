// A small button that opens the file picker, and drag and drop onto any block.
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { Button } from '@ofp/kit';

/** With `onFiles`, several files can be chosen at once. */
export function FileButton(props: { accept: string; onFile?: (file: File) => void; onFiles?: (files: File[]) => void; children?: ComponentChildren }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button size="s" icon="upload" onClick={() => input.current?.click()}>
        {props.children}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        accept={props.accept}
        multiple={props.onFiles !== undefined}
        onChange={(e) => {
          const el = e.currentTarget as HTMLInputElement;
          const files = Array.from(el.files ?? []);
          if (files.length > 0) {
            props.onFiles?.(files);
            props.onFile?.(files[0]);
          }
          // Cleared so choosing the same file again still fires.
          el.value = '';
        }}
      />
    </>
  );
}

/** Lets a file, or several with `onFiles`, be dropped anywhere on its children. */
export function FileDrop(props: { onFile?: (file: File) => void; onFiles?: (files: File[]) => void; children?: ComponentChildren }) {
  const [over, setOver] = useState(false);
  return (
    <div
      class={over ? 'copy-drop is-over' : 'copy-drop'}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const files = Array.from(e.dataTransfer?.files ?? []);
        // Dropped text is left to the text box itself.
        if (files.length === 0) return;
        e.preventDefault();
        props.onFiles?.(files);
        props.onFile?.(files[0]);
      }}
    >
      {props.children}
    </div>
  );
}
