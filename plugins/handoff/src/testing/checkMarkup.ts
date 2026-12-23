// A strict reader for generated markup, used by the tests: every tag closed in order, every attribute once,
// no id twice, and no loose < or & in the text. Works on HTML, JSX, Vue templates and Svelte.

const VOID = ['img', 'input', 'br', 'hr', 'meta', 'link', '!doctype'];

export interface MarkupReport {
  problems: string[];
  tags: Record<string, number>;
  ids: string[];
}

export function checkMarkup(source: string, jsx = false): MarkupReport {
  const problems: string[] = [];
  const tags: Record<string, number> = {};
  const ids: string[] = [];
  const open: string[] = [];
  const text = source.replace(/<!--[\s\S]*?-->/g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/g, '');
  let at = 0;
  /** The end of an attribute value in braces, which can hold strings, objects and more markup. */
  const closing = (from: number): number => {
    let depth = 0;
    for (let i = from; i < text.length; i++) {
      const c = text[i];
      if (c === '`' || (c === "'" && depth > 0)) {
        const end = text.indexOf(c, i + 1);
        i = end === -1 ? text.length : end;
      } else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) return i + 1;
    }
    return text.length;
  };
  while (at < text.length) {
    const next = text.indexOf('<', at);
    const between = text.slice(at, next === -1 ? text.length : next);
    if (/&(?!(#\d+|#x[0-9a-f]+|[a-z]+);)/i.test(between.replace(/&&/g, ''))) problems.push(`Loose & in "${between.trim().slice(0, 40)}"`);
    if (next === -1) break;
    const tag = /^<(\/?)([A-Za-z!][\w.:-]*)/.exec(text.slice(next));
    if (!tag) {
      problems.push(`Loose < in "${text.slice(next, next + 30)}"`);
      at = next + 1;
      continue;
    }
    let i = next + tag[0].length;
    if (tag[1]) {
      const last = open.pop();
      if (last !== tag[2]) problems.push(`</${tag[2]}> closes <${last}>`);
      at = text.indexOf('>', i) + 1;
      continue;
    }
    tags[tag[2]] = (tags[tag[2]] || 0) + 1;
    const seen: string[] = [];
    let selfClosed = false;
    for (;;) {
      const gap = /^\s*/.exec(text.slice(i)) as RegExpExecArray;
      i += gap[0].length;
      if (text[i] === '>') break;
      if (text.slice(i, i + 2) === '/>') {
        selfClosed = true;
        i++;
        break;
      }
      const name = /^[:@#]?[\w:.-]+/.exec(text.slice(i));
      if (!name || gap[0] === '') {
        problems.push(`Broken tag <${tag[2]} near "${text.slice(i, i + 30)}"`);
        break;
      }
      if (seen.indexOf(name[0]) !== -1) problems.push(`${name[0]} twice on <${tag[2]}>`);
      seen.push(name[0]);
      i += name[0].length;
      if (text[i] !== '=') continue;
      i++;
      if (text[i] === '{') {
        i = closing(i);
      } else {
        const end = text.indexOf(text[i], i + 1);
        const value = text.slice(i + 1, end);
        if (/</.test(value)) problems.push(`< inside ${name[0]} on <${tag[2]}>`);
        if (name[0] === 'id') ids.push(value);
        i = end + 1;
      }
    }
    at = text.indexOf('>', i) + 1;
    if (!selfClosed && !(VOID.indexOf(tag[2].toLowerCase()) !== -1 && !jsx)) open.push(tag[2]);
  }
  if (open.length > 0) problems.push(`Never closed: ${open.join(', ')}`);
  ids.forEach((id, i) => {
    if (ids.indexOf(id) !== i) problems.push(`The id ${id} is used twice`);
  });
  return { problems, tags, ids };
}

/** Every class in a stylesheet, to compare with the ones the markup uses. */
export function checkCss(css: string): { problems: string[]; classes: string[]; repeated: string[] } {
  const problems: string[] = [];
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"]*"/g, '""');
  let depth = 0;
  for (const c of plain) {
    if (c === '{') depth++;
    if (c === '}' && --depth < 0) problems.push('A } too many');
  }
  if (depth !== 0) problems.push('A { was never closed');
  for (const line of plain.split('\n')) if (/^\s+[a-z-]+:/.test(line) && !/[;,{]\s*$/.test(line)) problems.push(`No semicolon: ${line.trim()}`);
  const classes: string[] = [];
  const repeated: string[] = [];
  const pattern = /^\s*\.([A-Za-z_][\w-]*) \{$/gm;
  for (let m = pattern.exec(plain); m; m = pattern.exec(plain)) (classes.indexOf(m[1]) === -1 ? classes : repeated).push(m[1]);
  return { problems, classes, repeated };
}
