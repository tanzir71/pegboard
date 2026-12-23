// A small button that opens the file picker, and drag and drop onto any block.
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { Button } from '@ofp/kit';

export function FileButton(props: { accept: string; onFile: (file: File) => void; children?: ComponentChildren }) {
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
        onChange={(e) => {
          const el = e.currentTarget as HTMLInputElement;
          const file = el.files ? el.files[0] : undefined;
          if (file) props.onFile(file);
          // Cleared so choosing the same file again still fires.
          el.value = '';
        }}
      />
    </>
  );
}

/** Lets a file be dropped anywhere on its children. */
export function FileDrop(props: { onFile: (file: File) => void; children?: ComponentChildren }) {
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
        const file = e.dataTransfer?.files[0];
        // Dropped text is left to the text box itself.
        if (!file) return;
        e.preventDefault();
        props.onFile(file);
      }}
    >
      {props.children}
    </div>
  );
}
