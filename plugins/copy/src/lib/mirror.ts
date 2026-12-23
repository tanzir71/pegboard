// Right to left: which layers turn around, and the arithmetic of turning them.
// Pure functions. The sandbox walks the layers and applies the answers.

/** Names a layer goes by: its own, and its component's and component set's when it is an instance. */
export type Names = ReadonlyArray<string>;

/** "iconArrowLeft", "Icon/arrow-left" and "Name=arrow-left" all give icon, arrow, left. */
export function wordsOf(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w !== '');
}

const has = (words: ReadonlyArray<string>, list: ReadonlyArray<string>): boolean => words.some((w) => list.indexOf(w) !== -1);

/** Icons that look the same in every direction of reading, or that would be wrong the other way round. */
const NEVER = [
  ['logo', 'logos', 'logotype', 'wordmark', 'brand', 'trademark'],
  ['play', 'pause', 'stop', 'skip', 'rewind', 'record', 'eject', 'volume', 'mute', 'unmute', 'player', 'playback', 'media', 'video', 'music', 'audio', 'track', 'speaker'],
  ['clock', 'clockwise', 'time', 'timer', 'watch', 'stopwatch', 'hourglass', 'alarm', 'history'],
  ['number', 'numbers', 'digit', 'digits', 'keypad', 'barcode', 'qr'],
];
const POINTERS = ['arrow', 'arrows', 'chevron', 'chevrons', 'caret', 'angle', 'triangle'];
const WAYS = ['back', 'backward', 'backwards', 'forward', 'next', 'previous', 'prev', 'undo', 'redo', 'reply', 'send', 'logout', 'login', 'signout', 'signin', 'exit', 'indent', 'outdent', 'backspace'];

/** Whether an icon with these names points somewhere. Null when nothing in the name says so. */
export function facing(names: Names): 'flip' | 'never' | null {
  let answer: 'flip' | null = null;
  for (const name of names) {
    const words = wordsOf(name);
    if (NEVER.some((list) => has(words, list)) || (has(words, ['fast']) && has(words, ['forward']))) return 'never';
    const left = has(words, ['left']);
    const right = has(words, ['right']);
    // Both ways at once, such as "arrow-left-right", is the same from either side.
    if (left && right) continue;
    if (left || right || has(words, WAYS) || (has(words, ['log', 'sign']) && has(words, ['in', 'out']))) answer = 'flip';
    // An arrow that only goes up or down has no side. One that says nothing points sideways.
    else if (has(words, POINTERS) && !has(words, ['up', 'down', 'top', 'bottom', 'vertical'])) answer = 'flip';
  }
  return answer;
}

/** Groups that keep their order in every language: a logo, playback controls, a clock, a number pad, a one-time code. */
export function keepsOrder(names: Names): boolean {
  return names.some((name) => {
    const words = wordsOf(name);
    if (has(words, ['logo', 'logotype', 'wordmark', 'playback', 'clock', 'stopwatch', 'countdown', 'timer', 'keypad', 'numpad', 'dialpad', 'otp', 'passcode'])) return true;
    return has(words, ['media', 'video', 'audio', 'music', 'player']) && has(words, ['control', 'controls', 'buttons', 'transport']);
  });
}

/** The right-to-left value of a component property made for it, such as Direction=RTL. Null when there is none. */
export function rtlValue(name: string, options: ReadonlyArray<string>): string | null {
  const words = wordsOf(name);
  if (!has(words, ['direction', 'dir', 'rtl', 'ltr', 'bidi', 'reading'])) return null;
  const right = options.filter((o) => /^rtl$|right[\s_-]*to[\s_-]*left/i.test(o.trim()))[0];
  if (right) return right;
  // RTL=true and RTL=false, written as a variant.
  if (has(words, ['rtl'])) return options.filter((o) => /^(true|yes|on)$/i.test(o.trim()))[0] || null;
  return null;
}

export type Matrix = [[number, number, number], [number, number, number]];

/** The same place and size, seen in a mirror. Flipping twice gives back the first matrix. */
export function flipMatrix(m: Matrix, width: number): Matrix {
  const turn = (row: [number, number, number]): [number, number, number] => [-row[0] || 0, row[1], row[0] * width + row[2]];
  return [turn(m[0]), turn(m[1])];
}

/** Left and right edge of a layer in the coordinates of its parent, whatever its rotation. */
export function edges(m: Matrix, width: number, height: number): { left: number; right: number } {
  const xs = [m[0][2], m[0][2] + m[0][0] * width, m[0][2] + m[0][1] * height, m[0][2] + m[0][0] * width + m[0][1] * height];
  return { left: Math.min(...xs), right: Math.max(...xs) };
}

/** How far a layer moves so that its distance to the right of the area becomes its distance to the left. */
export function mirrorShift(area: { left: number; right: number }, layer: { left: number; right: number }): number {
  return area.left + area.right - layer.left - layer.right;
}

/**
 * The new order of the children of a horizontal auto layout. Children in the flow are reversed, line by line when it wraps,
 * and children outside the flow keep their place in the stack.
 */
export function mirrorOrder(children: ReadonlyArray<{ flow: boolean; line: number }>): number[] {
  const flow: number[] = [];
  children.forEach((c, i) => c.flow && flow.push(i));
  const turned: number[] = [];
  for (let start = 0; start < flow.length; ) {
    let end = start;
    while (end < flow.length && children[flow[end]].line === children[flow[start]].line) end++;
    for (let i = end - 1; i >= start; i--) turned.push(flow[i]);
    start = end;
  }
  let next = 0;
  return children.map((c, i) => (c.flow ? turned[next++] : i));
}

/** The line each child of a wrapping auto layout sits on, told by where it starts: a child that is not to the right of the one before begins a new line. */
export function linesOf(lefts: ReadonlyArray<number | null>): number[] {
  let line = 0;
  let before: number | null = null;
  return lefts.map((left) => {
    if (left === null) return line;
    if (before !== null && left <= before) line++;
    before = left;
    return line;
  });
}
