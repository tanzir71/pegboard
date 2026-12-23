// A choice shown as pictures: the same icon drawn each way. The name is on hover and for screen readers.

export interface GlyphOption<T extends string> {
  value: T;
  label: string;
  svg: string;
}

export function GlyphChoice<T extends string>(props: { label: string; value: T; options: ReadonlyArray<GlyphOption<T>>; onChange: (value: T) => void }) {
  return (
    <div class="k-seg assets-looks" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === props.value} aria-label={o.label} title={o.label} class={o.value === props.value ? 'is-selected' : undefined} onClick={() => props.onChange(o.value)}>
          <span class="assets-look" dangerouslySetInnerHTML={{ __html: o.svg }} />
        </button>
      ))}
    </div>
  );
}
