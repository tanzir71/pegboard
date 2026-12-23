// A line of text with one part marked: a search match in its context, or the words a correction replaces.
// <mark> is styled by the kit and follows the theme.

/** Line breaks and tabs as single spaces, so any text fits on one row. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ');
}

export function Marked(props: { before: string; match: string; after: string }) {
  return (
    <>
      {oneLine(props.before)}
      {/* A pattern can match an empty spot. A no-break space keeps the mark visible there. */}
      <mark>{props.match === '' ? '\u00a0' : oneLine(props.match)}</mark>
      {oneLine(props.after)}
    </>
  );
}
