// A small calculator for token values: "{space.base} * 2", "round({a} / 3)", "rgba({color.brand}, 0.5)" and the CSS
// forms calc(var(--a) * 2) and color-mix(). It reads the text into a tree and walks it; nothing is ever run as code.
import { hslToRgb, type RGBA } from '@ofp/shared';
import { parseColor } from './colorparse';
import { darken, lighten, mix, setAlpha, type ModifySpace, type ModifyType } from './colormath';
import { oklchToRgb } from './oklch';

export type ExprValue =
  /** Pixels and plain numbers carry 'px' or ''. rem is already worked out at 16 px. */
  | { kind: 'number'; value: number; unit: string }
  | { kind: 'color'; color: RGBA }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean };

/** Thrown with a plain reason: "Divides by zero". */
export class ExprError extends Error {}
const fail = (message: string): never => {
  throw new ExprError(message);
};

type Token =
  | { t: 'num'; value: number; unit: string }
  | { t: 'hex'; text: string }
  | { t: 'ref'; ref: string; fallback: string | null }
  | { t: 'name'; text: string }
  | { t: 'str'; text: string }
  | { t: 'op'; op: string; /** True when a space comes before it. */ gap: boolean };

export type Node =
  | { n: 'value'; value: ExprValue }
  | { n: 'ref'; ref: string; fallback: Node | null }
  | { n: 'neg'; a: Node }
  | { n: 'bin'; op: string; a: Node; b: Node }
  | { n: 'call'; name: string; args: Node[]; /** For color-mix(). */ space?: string };

const MAX_LENGTH = 2000;
const NUMBER = /^(\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i;
const NAME = /^[a-z_][a-z0-9_]*(?:-[a-z][a-z0-9_]*)*/i;

/** Where the bracket opened at `start` closes. */
function closing(text: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text.charAt(i) === '(') depth++;
    else if (text.charAt(i) === ')' && --depth === 0) return i;
  }
  return -1;
}

function tokenize(text: string): Token[] {
  if (text.length > MAX_LENGTH) fail('Is too long to be a formula');
  const out: Token[] = [];
  let i = 0;
  let gap = false;
  while (i < text.length) {
    const ch = text.charAt(i);
    const rest = text.slice(i);
    if (/\s/.test(ch)) {
      i++;
      gap = true;
      continue;
    }
    if (ch === '{') {
      const end = text.indexOf('}', i);
      if (end === -1) fail('Has a { that is never closed');
      out.push({ t: 'ref', ref: text.slice(i + 1, end).trim(), fallback: null });
      i = end + 1;
    } else if (/^var\(/i.test(rest)) {
      const end = closing(text, i + 3);
      const inside = /^\s*(--[^\s,)]+)\s*(?:,([\s\S]*))?$/.exec(text.slice(i + 4, end === -1 ? i + 4 : end));
      if (!inside) return fail('Has a var() that cannot be read');
      out.push({ t: 'ref', ref: inside[1], fallback: inside[2] === undefined ? null : inside[2].trim() });
      i = end + 1;
    } else if (ch === '$') {
      // The older way to write a reference: $space.base
      const m = /^\$([\w-]+(?:\.[\w-]+)*)/.exec(rest);
      if (!m) return fail('Has a $ with no name after it');
      out.push({ t: 'ref', ref: m[1], fallback: null });
      i += m[0].length;
    } else if (ch === '#') {
      const m = /^#[0-9a-f]{3,8}/i.exec(rest);
      if (!m) return fail('Has a # that is not a colour');
      out.push({ t: 'hex', text: m[0] });
      i += m[0].length;
    } else if (NUMBER.test(rest)) {
      const m = NUMBER.exec(rest) as RegExpExecArray;
      i += m[0].length;
      const u = /^(?:%|[a-z]+)/i.exec(text.slice(i));
      const unit = u ? u[0].toLowerCase() : '';
      i += unit.length;
      const n = parseFloat(m[0]);
      out.push(unit === 'rem' ? { t: 'num', value: n * 16, unit: 'px' } : { t: 'num', value: n, unit });
    } else if (ch === '"' || ch === "'") {
      const end = text.indexOf(ch, i + 1);
      if (end === -1) fail('Has a quote that is never closed');
      out.push({ t: 'str', text: text.slice(i + 1, end) });
      i = end + 1;
    } else if (NAME.test(rest)) {
      const m = NAME.exec(rest) as RegExpExecArray;
      out.push({ t: 'name', text: m[0] });
      i += m[0].length;
    } else if ('+-*/^(),'.indexOf(ch) !== -1) {
      out.push({ t: 'op', op: ch, gap });
      i++;
    } else {
      fail(`Has "${ch}" in it, which is not part of a formula`);
    }
    gap = false;
  }
  return out;
}

const COLOR_FNS = ['rgb', 'rgba', 'hsl', 'hsla', 'oklch'];
/** How many arguments each function takes, at least and at most. */
const ARITY: Record<string, [number, number]> = {
  round: [1, 2], floor: [1, 1], ceil: [1, 1], abs: [1, 1], sqrt: [1, 1], pow: [2, 2], mod: [2, 2], roundto: [2, 2],
  min: [1, 20], max: [1, 20], clamp: [3, 3], calc: [1, 1],
  lighten: [2, 2], darken: [2, 2], mix: [2, 3], alpha: [2, 2], fade: [2, 2],
};

class Parser {
  private at = 0;
  private depth = 0;
  constructor(private tokens: Token[]) {}

  private peek(): Token | undefined {
    return this.tokens[this.at];
  }
  private isOp(op: string): boolean {
    const t = this.peek();
    return !!t && t.t === 'op' && t.op === op;
  }
  private take(op: string): void {
    if (!this.isOp(op)) fail(op === ')' ? 'Has a bracket that is never closed' : `Is missing a "${op}"`);
    this.at++;
  }

  parse(): Node {
    if (this.tokens.length === 0) fail('Is empty');
    const node = this.sum();
    if (this.at < this.tokens.length) fail('Has two values with nothing between them');
    return node;
  }

  private sum(): Node {
    if (++this.depth > 60) fail('Is nested too deeply');
    let a = this.product();
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.tokens[this.at++] as { op: string }).op;
      a = { n: 'bin', op, a, b: this.product() };
    }
    this.depth--;
    return a;
  }
  private product(): Node {
    let a = this.unary();
    while (this.isOp('*') || this.isOp('/')) {
      const op = (this.tokens[this.at++] as { op: string }).op;
      a = { n: 'bin', op, a, b: this.unary() };
    }
    return a;
  }
  private unary(): Node {
    let minus = false;
    while (this.isOp('-') || this.isOp('+')) minus = (this.tokens[this.at++] as { op: string }).op === '-' ? !minus : minus;
    const a = this.power();
    return minus ? { n: 'neg', a } : a;
  }
  private power(): Node {
    const a = this.primary();
    if (!this.isOp('^')) return a;
    this.at++;
    return { n: 'bin', op: '^', a, b: this.unary() };
  }

  private primary(): Node {
    const t = this.peek();
    if (!t) return fail('Ends too early');
    this.at++;
    if (t.t === 'num') return { n: 'value', value: { kind: 'number', value: t.value, unit: t.unit } };
    if (t.t === 'str') return { n: 'value', value: { kind: 'string', value: t.text } };
    if (t.t === 'ref') return { n: 'ref', ref: t.ref, fallback: t.fallback ? parseExpr(t.fallback) : null };
    if (t.t === 'hex') {
      const color = parseColor(t.text);
      return color ? { n: 'value', value: { kind: 'color', color } } : fail(`Has "${t.text}" in it, which is not a colour`);
    }
    if (t.t === 'op') {
      if (t.op !== '(') return fail(`Has a "${t.op}" with nothing in front of it`);
      const inner = this.sum();
      this.take(')');
      return inner;
    }
    const name = t.text.toLowerCase();
    if (!this.isOp('(')) {
      const color = parseColor(name);
      return color ? { n: 'value', value: { kind: 'color', color } } : fail(`Has the word "${t.text}" in it, which this tool cannot work out`);
    }
    this.at++;
    if (name === 'color-mix') return this.colorMix();
    const spaced = COLOR_FNS.indexOf(name) !== -1 && !this.hasComma();
    const args: Node[] = [];
    while (!this.isOp(')')) {
      if (!this.peek()) fail('Has a bracket that is never closed');
      if (spaced) {
        // rgb(106 67 102 / 0.5): values side by side, with a slash before the alpha.
        if (this.isOp('/')) this.at++;
        args.push(this.unary());
      } else {
        args.push(this.sum());
        if (this.isOp(',')) this.at++;
        else if (!this.isOp(')')) fail('Has two values with nothing between them');
      }
    }
    this.take(')');
    const arity = ARITY[name];
    if (COLOR_FNS.indexOf(name) === -1 && !arity) fail(`Uses ${t.text}(), which this tool does not know`);
    if (arity && (args.length < arity[0] || args.length > arity[1])) fail(`Gives ${t.text}() the wrong number of values`);
    return { n: 'call', name, args };
  }

  /** Whether the call that was just opened has a comma of its own. */
  private hasComma(): boolean {
    let depth = 0;
    for (let i = this.at; i < this.tokens.length; i++) {
      const t = this.tokens[i];
      if (t.t !== 'op') continue;
      if (t.op === '(') depth++;
      else if (t.op === ')' && depth-- === 0) return false;
      else if (t.op === ',' && depth === 0) return true;
    }
    return false;
  }

  /** color-mix(in oklab, red 40%, blue) */
  private colorMix(): Node {
    const word = (): string => {
      const t = this.peek();
      if (!t || t.t !== 'name') return '';
      this.at++;
      return t.text.toLowerCase();
    };
    if (word() !== 'in') fail('Has a color-mix() that does not say "in" a colour space');
    const space = word();
    while (word() !== '') {
      // "in oklch shorter hue": the short way round is what this tool does.
    }
    this.take(',');
    const part = (): [Node, Node | null] => {
      const color = this.unary();
      const t = this.peek();
      if (!t || t.t !== 'num') return [color, null];
      return [color, this.unary()];
    };
    const [a, first] = part();
    this.take(',');
    const [b, second] = part();
    this.take(')');
    const none: Node = { n: 'value', value: { kind: 'number', value: -1, unit: '' } };
    return { n: 'call', name: 'color-mix', args: [a, first || none, b, second || none], space };
  }
}

export function parseExpr(text: string): Node {
  return new Parser(tokenize(text)).parse();
}

/** The references in a formula, in order, each once. */
export function refsIn(node: Node): string[] {
  const out: string[] = [];
  const visit = (n: Node) => {
    if (n.n === 'ref') {
      if (out.indexOf(n.ref) === -1) out.push(n.ref);
      if (n.fallback) visit(n.fallback);
    } else if (n.n === 'neg') visit(n.a);
    else if (n.n === 'bin') {
      visit(n.a);
      visit(n.b);
    } else if (n.n === 'call') n.args.forEach(visit);
  };
  visit(node);
  return out;
}

type Num = { kind: 'number'; value: number; unit: string };
const number = (value: number, unit = ''): Num => (isFinite(value) ? { kind: 'number', value, unit } : fail('Does not come to a number'));

function asNumber(v: ExprValue, what: string): Num {
  if (v.kind === 'number') return v;
  return fail(`Uses a ${v.kind === 'color' ? 'colour' : v.kind === 'string' ? 'text' : 'true or false'} value where ${what} needs a number`);
}
function asColor(v: ExprValue, what: string): RGBA {
  if (v.kind === 'color') return v.color;
  if (v.kind === 'string') {
    const color = parseColor(v.value);
    if (color) return color;
  }
  return fail(`Needs a colour for ${what}`);
}
/** "20%", 0.2 and 20 all mean a fifth. */
export function asShare(v: ExprValue, what: string): number {
  const n = asNumber(v, what);
  if (n.unit === '%') return n.value / 100;
  return Math.abs(n.value) > 1 ? n.value / 100 : n.value;
}

/** Keeps the unit both sides share. A plain number takes the unit of the other side. */
function sameUnit(a: Num, b: Num, doing: string): string {
  if (a.unit === b.unit || b.unit === '') return a.unit;
  return a.unit === '' ? b.unit : fail(`${doing} ${a.unit} and ${b.unit}, which do not mix`);
}

function binary(op: string, a: Num, b: Num): Num {
  if (op === '+') return number(a.value + b.value, sameUnit(a, b, 'Adds'));
  if (op === '-') return number(a.value - b.value, sameUnit(a, b, 'Subtracts'));
  if (op === '^') return number(Math.pow(a.value, b.value), a.unit);
  if (op === '*') {
    // "16px * 150%" is a share of 16; "150% * 2" is 300%.
    if (b.unit === '%') return number((a.value * b.value) / 100, a.unit);
    return number(a.value * b.value, a.unit === '' ? b.unit : a.unit);
  }
  if (b.value === 0) return fail('Divides by zero');
  if (b.unit === '%' && a.unit !== '%') return number((a.value / b.value) * 100, a.unit);
  return number(a.value / b.value, a.unit === b.unit ? '' : a.unit);
}

/** A colour channel: a percentage of the whole, or the number itself. */
const channel = (v: ExprValue, whole: number): number => {
  const n = asNumber(v, 'a colour channel');
  return n.unit === '%' ? (n.value / 100) * whole : n.value;
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function colorCall(name: string, args: ExprValue[]): RGBA {
  // rgba({color.brand}, 0.5): a colour with a new alpha.
  if (args.length <= 2 && args.length > 0 && args[0].kind !== 'number') {
    const color = asColor(args[0], `${name}()`);
    return args.length === 2 ? setAlpha(color, channel(args[1], 1)) : color;
  }
  if (args.length !== 3 && args.length !== 4) return fail(`Gives ${name}() the wrong number of values`);
  const a = args.length === 4 ? clamp01(channel(args[3], 1)) : 1;
  if (name.indexOf('rgb') === 0) return { r: clamp01(channel(args[0], 255) / 255), g: clamp01(channel(args[1], 255) / 255), b: clamp01(channel(args[2], 255) / 255), a };
  const hue = (v: ExprValue) => ((asNumber(v, 'a hue').value % 360) + 360) % 360;
  if (name === 'oklch') {
    const rgb = oklchToRgb({ l: clamp01(channel(args[0], 1)), c: Math.max(0, channel(args[1], 0.4)), h: hue(args[2]) });
    return { r: rgb.r, g: rgb.g, b: rgb.b, a };
  }
  const rgb = hslToRgb(hue(args[0]), clamp01(asNumber(args[1], 'saturation').value / 100), clamp01(asNumber(args[2], 'lightness').value / 100));
  return { r: clamp01(rgb.r), g: clamp01(rgb.g), b: clamp01(rgb.b), a };
}

const SPACES: ModifySpace[] = ['lch', 'srgb', 'p3', 'hsl', 'oklch', 'oklab'];
export function spaceOf(name: string | undefined, otherwise: ModifySpace): ModifySpace {
  const key = (name || '').toLowerCase().replace('display-', '');
  return SPACES.find((s) => s === key) || otherwise;
}

function call(name: string, args: ExprValue[], space: string | undefined): ExprValue {
  if (COLOR_FNS.indexOf(name) !== -1) return { kind: 'color', color: colorCall(name, args) };
  if (name === 'color-mix') {
    const share = (v: ExprValue) => (v.kind === 'number' && v.value >= 0 ? v.value / 100 : null);
    const p = share(args[1]);
    const q = share(args[3]);
    const first = p === null ? (q === null ? 0.5 : 1 - q) : p;
    const second = q === null ? 1 - first : q;
    const total = first + second;
    if (total <= 0) return fail('Mixes nothing: both shares are zero');
    const color = mix(asColor(args[0], 'color-mix()'), asColor(args[2], 'color-mix()'), second / total, spaceOf(space, 'oklab'));
    return { kind: 'color', color: total < 1 ? setAlpha(color, color.a * total) : color };
  }
  if (name === 'lighten' || name === 'darken') return { kind: 'color', color: (name === 'lighten' ? lighten : darken)(asColor(args[0], `${name}()`), asShare(args[1], name)) };
  if (name === 'alpha' || name === 'fade') return { kind: 'color', color: setAlpha(asColor(args[0], `${name}()`), asShare(args[1], name)) };
  if (name === 'mix') return { kind: 'color', color: mix(asColor(args[0], 'mix()'), asColor(args[1], 'mix()'), args[2] ? asShare(args[2], 'mix') : 0.5) };

  const n = args.map((v) => asNumber(v, `${name}()`));
  const a = n[0];
  if (name === 'calc') return a;
  if (name === 'round') {
    const step = n[1] ? n[1].value : 1;
    if (step === 0) return fail('Rounds to a multiple of zero');
    return number(Math.round(a.value / step) * step, a.unit);
  }
  if (name === 'roundto') return number(parseFloat(a.value.toFixed(Math.min(10, Math.max(0, Math.round(n[1].value))))), a.unit);
  if (name === 'floor') return number(Math.floor(a.value), a.unit);
  if (name === 'ceil') return number(Math.ceil(a.value), a.unit);
  if (name === 'abs') return number(Math.abs(a.value), a.unit);
  if (name === 'sqrt') return a.value < 0 ? fail('Takes the root of a negative number') : number(Math.sqrt(a.value), a.unit);
  if (name === 'pow') return binary('^', a, n[1]);
  if (name === 'mod') return n[1].value === 0 ? fail('Divides by zero') : number(a.value % n[1].value, a.unit);
  const unit = n.reduce((u, x) => sameUnit({ kind: 'number', value: 0, unit: u }, x, 'Compares'), '');
  const values = n.map((x) => x.value);
  if (name === 'min') return number(Math.min(...values), unit);
  if (name === 'max') return number(Math.max(...values), unit);
  return number(Math.min(Math.max(values[1], values[0]), values[2]), unit);
}

/** Works a formula out. `resolve` gives the value of a reference, or null when there is none (its fallback is used). */
export function evaluate(node: Node, resolve: (ref: string) => ExprValue | null): ExprValue {
  if (node.n === 'value') return node.value;
  if (node.n === 'ref') {
    const value = resolve(node.ref);
    if (value) return value;
    return node.fallback ? evaluate(node.fallback, resolve) : fail(`Points to ${node.ref}, which is not in the import or the file`);
  }
  if (node.n === 'neg') {
    const a = asNumber(evaluate(node.a, resolve), 'a minus sign');
    return number(-a.value, a.unit);
  }
  if (node.n === 'bin') return binary(node.op, asNumber(evaluate(node.a, resolve), `"${node.op}"`), asNumber(evaluate(node.b, resolve), `"${node.op}"`));
  return call(node.name, node.args.map((a) => evaluate(a, resolve)), node.space);
}

/** A colour change written beside a token instead of inside its value. */
export interface Modifier {
  type: ModifyType;
  /** The amount as written: "0.2", "20%" or a formula. */
  amount: string;
  space: string;
  /** What "mix" mixes with. */
  color?: string;
}

export function applyModifier(value: ExprValue, modify: Modifier, work: (text: string) => ExprValue): ExprValue {
  const color = asColor(value, modify.type);
  const amount = asShare(work(modify.amount), modify.type);
  const space = spaceOf(modify.space, 'lch');
  if (modify.type === 'alpha') return { kind: 'color', color: setAlpha(color, amount) };
  if (modify.type === 'mix') return { kind: 'color', color: mix(color, asColor(work(modify.color || ''), 'mix'), amount, space) };
  return { kind: 'color', color: (modify.type === 'lighten' ? lighten : darken)(color, amount, space) };
}

/** A formula and its modifier as one short line for a list: "{color.brand} · lighten 20%". */
export function formulaText(text: string, modify?: Modifier): string {
  if (!modify) return text;
  const n = parseFloat(modify.amount);
  const amount = /^[\d.]+%?$/.test(modify.amount.trim()) ? `${Math.round((/%/.test(modify.amount) || n > 1 ? n : n * 100) * 100) / 100}%` : modify.amount;
  return `${text} · ${modify.type} ${amount}${modify.type === 'mix' && modify.color ? ` with ${modify.color}` : ''}`;
}
