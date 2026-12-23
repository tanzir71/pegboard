// Writes an element tree as HTML, JSX, a Vue file or a Svelte file, with a class per element or with Tailwind utilities.
import { camelCase, escapeHtml } from '@ofp/shared';
import { declLines, type Decl } from './css';
import type { Component, PropDef } from './components';
import type { El, Markup, Use, Value } from './markup';
import { createNamer, type ClassNamer, type ClassNaming, type Named } from './names';
import { declsToClasses } from './tailwind';
import { ID_PATTERN } from './svg';

export type Dialect = 'html' | 'jsx' | 'vue' | 'svelte';

export interface Rule {
  name: string;
  decls: Decl[];
}

/** A class map: which classes go with which value of a property. */
interface ClassMap {
  name: string;
  props: string[];
  cases: Array<[string, string]>;
}

const VOID = ['img', 'input', 'br', 'hr'];
const INLINE = ['span', 'a', 'strong', 'em'];
/** Only what would end the attribute or start an entity. Quotes of the other kind are common in Tailwind classes. */
const attrText = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const quoted = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
const isIdentifier = (s: string) => /^[A-Za-z_$][\w$]*$/.test(s);
const pascal = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const camelStyle = (prop: string) => prop.replace(/^-webkit-/, 'Webkit-').replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
const styleObject = (decls: ReadonlyArray<Decl>) => `{{ ${decls.map(([p, v]) => `${camelStyle(p)}: ${quoted(v)}`).join(', ')} }}`;
const styleText = (decls: ReadonlyArray<Decl>) => decls.map(([p, v]) => `${p}: ${v}`).join('; ');

/** SVG attributes keep their dashes in HTML and lose them in JSX. */
export function jsxAttribute(name: string): string {
  if (name === 'class') return 'className';
  if (/^(aria|data)-/.test(name)) return name;
  return name.replace(/[-:]([a-z])/g, (_m, c: string) => c.toUpperCase());
}

export interface WriterOptions {
  dialect: Dialect;
  /** 'utilities' writes Tailwind classes, 'rules' a class per element, 'module' the same through a CSS module. */
  styling: 'utilities' | 'rules' | 'module';
  naming: ClassNaming;
  units: 'px' | 'rem';
}

/** Writes one file's worth of markup and collects the rules and class maps it needs. */
export class Writer {
  rules: Rule[] = [];
  maps: ClassMap[] = [];
  /** Utilities used, each once, in the order met. */
  utilities: string[] = [];
  needsId = false;
  /** The class on the outermost element, which the reset hangs on. */
  rootClass = '';
  private namer: ClassNamer;
  private repeated = false;
  private mapNames: string[] = [];
  /** Properties that are always a string, so they can be a key as they are. */
  private plainKeys: string[] = [];

  constructor(readonly o: WriterOptions) {
    this.namer = createNamer(o.naming, o.styling === 'module' ? 'camel' : 'kebab');
  }

  /** Start on another component. Class maps and ids belong to one component; rules and every name to the whole file. */
  begin(component: Component | null): void {
    this.plainKeys = component ? component.props.filter((p) => p.type === 'variant' && !p.optional).map((p) => p.name) : [];
    const repeated = component !== null;
    this.maps = [];
    this.needsId = false;
    this.repeated = repeated;
  }

  private named(el: El): Named {
    if (el.layer) return el.layer;
    const plain: Record<string, string> = { a: 'link', span: 'text part', img: 'picture', li: 'item' };
    return { name: plain[el.tag] || el.tag, kind: 'frame' };
  }

  private rule(name: Named, decls: Decl[]): string {
    const made = this.namer.assign(name, declLines(decls).join('\n'));
    if (made.fresh) this.rules.push({ name: made.name, decls });
    return made.name;
  }

  private utility(decls: Decl[]): string[] {
    const classes = declsToClasses(decls, { units: this.o.units });
    for (const c of classes) if (this.utilities.indexOf(c) === -1) this.utilities.push(c);
    return classes;
  }

  private classAttr(el: El, root: boolean): string {
    const { dialect, styling } = this.o;
    const named = this.named(el);
    let fixed: string[] = [];
    if (styling === 'utilities') fixed = this.utility(el.decls);
    // The root always gets a class, so the reset at the top of the stylesheet has something to hold on to.
    else if (el.decls.length > 0 || root) fixed = [this.rule(named, el.decls)];
    if (root && styling !== 'utilities') this.rootClass = fixed[0];

    let lookup = '';
    if (el.by) {
      const { props, cases } = el.by;
      const base = `${camelCase(named.name) || 'part'}Class`;
      let name = isIdentifier(base) ? base : 'partClass';
      const plainName = name;
      for (let n = 2; this.mapNames.indexOf(name) !== -1; n++) name = `${plainName}${n}`;
      this.mapNames.push(name);
      this.maps.push({
        name,
        props,
        cases: Object.keys(cases).map((key): [string, string] => {
          if (styling === 'utilities') return [key, quoted(this.utility(cases[key]).join(' '))];
          if (cases[key].length === 0) return [key, "''"];
          const cls = this.rule({ ...named, name: `${named.name} ${key}` }, cases[key]);
          return [key, styling === 'module' ? this.moduleKey(cls) : quoted(cls)];
        }),
      });
      const key = props.length === 1 ? (this.plainKeys.indexOf(props[0]) !== -1 ? props[0] : `String(${props[0]})`) : `\`${props.map((p) => `\${${p}}`).join(' ')}\``;
      lookup = `${name}[${key}]`;
    }
    const plain = fixed.join(' ');
    if (dialect === 'jsx') {
      if (styling === 'module') {
        const base = fixed.length > 0 ? this.moduleKey(fixed[0]) : '';
        return lookup ? ` className={${base ? `\`\${${base}} \${${lookup}}\`` : lookup}}` : base ? ` className={${base}}` : '';
      }
      return lookup ? ` className={${plain ? `\`${plain} \${${lookup}}\`` : lookup}}` : plain ? ` className="${attrText(plain)}"` : '';
    }
    if (!lookup) return plain ? ` class="${attrText(plain)}"` : '';
    if (dialect === 'vue') return `${plain ? ` class="${attrText(plain)}"` : ''} :class="${attrText(lookup)}"`;
    return ` class="${plain ? `${attrText(plain)} ` : ''}{${lookup}}"`;
  }

  private moduleKey(cls: string): string {
    return isIdentifier(cls) ? `styles.${cls}` : `styles[${quoted(cls)}]`;
  }

  /** ` name="value"`, or whatever a value from a property looks like here. */
  private attribute(name: string, value: Value): string {
    const { dialect } = this.o;
    const key = dialect === 'jsx' ? jsxAttribute(name) : name;
    if (typeof value === 'object') return dialect === 'vue' ? ` :${key}="${value.prop}"` : ` ${key}={${value.prop}}`;
    if (typeof value === 'boolean') return value ? ` ${key}` : dialect === 'vue' ? ` :${key}="false"` : ` ${key}={false}`;
    if (this.repeated && ID_PATTERN.test(value) && (name === 'id' || /url\(#|^#/.test(value))) {
      // A component can be on the page twice, and an id cannot.
      this.needsId = true;
      if (dialect === 'svelte') return ` ${key}="${attrText(value).replace(ID_PATTERN, (m) => `{uid}-${m}`)}"`;
      const text = `\`${value.replace(ID_PATTERN, (m) => `\${uid}-${m}`)}\``;
      return dialect === 'vue' ? ` :${key}="${attrText(text)}"` : ` ${key}={${text}}`;
    }
    if (name === 'style' && dialect === 'jsx') {
      const decls = value.split(';').map((d) => d.split(':')).filter((d) => d.length > 1).map((d): Decl => [d[0].trim(), d.slice(1).join(':').trim()]);
      return ` style=${styleObject(decls)}`;
    }
    if (/[\r\n\u2028]/.test(value)) {
      const text = JSON.stringify(value.replace(/\r\n|\r|\u2028/g, '\n'));
      return dialect === 'vue' ? ` :${key}="${attrText(text)}"` : dialect === 'html' ? ` ${key}="${attrText(value.replace(/\s+/g, ' '))}"` : ` ${key}={${text}}`;
    }
    const safe = attrText(value);
    return ` ${key}="${dialect === 'svelte' ? safe.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;') : safe}"`;
  }

  private text(value: Value): string {
    const { dialect } = this.o;
    if (typeof value === 'object') return dialect === 'vue' ? `{{ ${value.prop} }}` : `{${value.prop}}`;
    const safe = escapeHtml(String(value));
    // Braces start an expression everywhere but in plain HTML.
    const braces = dialect === 'html' ? safe : safe.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');
    return braces.replace(/\r\n|\r|\n|\u2028/g, dialect === 'html' ? '<br>' : '<br />');
  }

  private comment(note: string): string {
    // A layer name inside a note must not be able to close the comment early.
    return this.o.dialect === 'jsx' ? `{/* ${note.replace(/\*\//g, '* /')} */}` : `<!-- ${note.replace(/--+/g, '-')} -->`;
  }

  private isInline(m: Markup): boolean {
    return m.t === 'text' || (m.t === 'el' && m.layer === null && INLINE.indexOf(m.tag) !== -1 && m.children.every((c) => this.isInline(c)));
  }

  /** The markup without line breaks, for text with parts in it. */
  private flat(m: Markup): string {
    if (m.t === 'text') return this.text(m.value);
    if (m.t !== 'el') return '';
    const open = `<${m.tag}${this.classAttr(m, false)}${m.attrs.map(([n, v]) => this.attribute(n, v)).join('')}`;
    return `${open}>${m.children.map((c) => this.flat(c)).join('')}</${m.tag}>`;
  }

  /** The lines of a piece of markup. `extra` goes on its outermost tag. */
  lines(m: Markup, depth: number, extra = '', root = false): string[] {
    const { dialect } = this.o;
    const pad = '  '.repeat(depth);
    if (m.t === 'text') return [`${pad}${this.text(m.value)}`];
    if (m.t === 'slot') return dialect === 'vue' ? [`${pad}<slot${extra} name="${m.prop}" />`] : dialect === 'svelte' ? [`${pad}{@render ${m.prop}?.()}`] : [`${pad}{${m.prop}}`];
    if (m.t === 'if') return this.condition(m, depth);
    if (m.t === 'use') return this.use(m, depth, extra);

    const out: string[] = root ? [] : m.notes.map((n) => `${pad}${this.comment(n)}`);
    const open = `<${m.tag}${this.classAttr(m, root)}${m.attrs.map(([n, v]) => this.attribute(n, v)).join('')}${extra}`;
    if (VOID.indexOf(m.tag) !== -1) return out.concat(`${pad}${open}${dialect === 'html' ? '>' : ' />'}`);
    if (m.children.length === 0) {
      // Vue and Svelte read HTML, where only SVG shapes close themselves.
      const closes = dialect === 'jsx' || (m.layer === null && !/^(div|span|p|a|li|button|textarea)$/.test(m.tag));
      return out.concat(closes ? `${pad}${open} />` : `${pad}${open}></${m.tag}>`);
    }
    if (m.children.every((c) => this.isInline(c))) return out.concat(`${pad}${open}>${m.children.map((c) => this.flat(c)).join('')}</${m.tag}>`);
    out.push(`${pad}${open}>`);
    for (const child of m.children) out.push(...this.lines(child, depth + 1));
    return out.concat(`${pad}</${m.tag}>`);
  }

  private condition(m: Extract<Markup, { t: 'if' }>, depth: number): string[] {
    const { dialect } = this.o;
    const pad = '  '.repeat(depth);
    const test = m.equals === undefined ? `${m.not ? '!' : ''}${m.prop}` : m.equals === 'true' || m.equals === 'false' ? `${(m.equals === 'true') === (m.not === true) ? '!' : ''}${m.prop}` : `${m.prop} ${m.not ? '!==' : '==='} ${quoted(m.equals)}`;
    // A comment is not allowed next to the one element a condition holds, so it goes in front.
    const notes = m.child.t === 'el' ? m.child.notes.map((n) => `${pad}${this.comment(n)}`) : [];
    const child = m.child.t === 'el' ? { ...m.child, notes: [] } : m.child;
    if (dialect === 'vue') return notes.concat(this.lines(child, depth, ` v-if="${attrText(test)}"`));
    if (dialect === 'svelte') return notes.concat([`${pad}{#if ${test}}`], this.lines(child, depth + 1), [`${pad}{/if}`]);
    if (child.t === 'slot') return notes.concat(`${pad}{${test} && ${child.prop}}`);
    return notes.concat([`${pad}{${test} && (`], this.lines(child, depth + 1), [`${pad})}`]);
  }

  private use(m: Use, depth: number, extra: string): string[] {
    const { dialect } = this.o;
    const pad = '  '.repeat(depth);
    const kebab = (name: string) => (dialect === 'vue' ? name.replace(/([A-Z])/g, (c) => `-${c.toLowerCase()}`) : name);
    let open = `<${m.component}${m.props.map(([n, v]) => this.attribute(kebab(n), v)).join('')}`;
    if (m.style.length > 0) open += dialect === 'jsx' ? ` style=${styleObject(m.style)}` : ` style="${attrText(styleText(m.style))}"`;
    open += extra;
    if (m.slots.length === 0) return [`${pad}${open} />`];
    if (dialect === 'jsx') {
      const out = [`${pad}<${open.slice(1)}`];
      for (const [name, body] of m.slots) out.push(`${pad}  ${name}={`, ...this.lines(body.t === 'el' ? { ...body, notes: [] } : body, depth + 2), `${pad}  }`);
      return out.concat(`${pad}/>`);
    }
    const out = [`${pad}${open}>`];
    for (const [name, body] of m.slots) {
      out.push(dialect === 'vue' ? `${pad}  <template #${name}>` : `${pad}  {#snippet ${name}()}`);
      out.push(...this.lines(body, depth + 2));
      out.push(dialect === 'vue' ? `${pad}  </template>` : `${pad}  {/snippet}`);
    }
    return out.concat(`${pad}</${m.component}>`);
  }

  /** "const buttonClass: Record<string, string> = { … };" for each class map met since begin(). */
  mapLines(indent: string): string[] {
    const out: string[] = [];
    for (const map of this.maps) {
      out.push(`${indent}const ${map.name}: Record<string, string> = {`);
      for (const [key, value] of map.cases) out.push(`${indent}  ${isIdentifier(key) ? key : quoted(key)}: ${value},`);
      out.push(`${indent}};`);
    }
    return out;
  }
}

/** The rules as a stylesheet, after a small reset on the outermost elements. */
export function writeRules(rules: ReadonlyArray<Rule>, rootClass: string): string {
  // Figma measures every layer border to border and has no margins. One small reset makes the browser agree.
  const out: string[] = [`.${rootClass},`, `.${rootClass} * {`, '  box-sizing: border-box;', '  margin: 0;', '}'];
  for (const rule of rules) {
    if (rule.decls.length === 0) continue;
    out.push('', `.${rule.name} {`, ...declLines(rule.decls, '  '), '}');
  }
  return out.join('\n') + '\n';
}

const TYPES: Record<PropDef['type'], (def: PropDef, dialect: Dialect) => string> = {
  text: () => 'string',
  boolean: () => 'boolean',
  variant: (def) => def.values.map(quoted).join(' | '),
  slot: (_def, dialect) => (dialect === 'svelte' ? 'Snippet' : 'ReactNode'),
};

/** The body of a TypeScript type for a component's properties. Vue slots are not properties, so they are left out there. */
export function propLines(c: Component, dialect: Dialect, indent: string): string[] {
  const out = c.props.filter((p) => dialect !== 'vue' || p.type !== 'slot').map((p) => `${indent}${p.name}${p.optional ? '?' : ''}: ${TYPES[p.type](p, dialect)};`);
  if (c.placed && dialect !== 'vue') out.push(`${indent}style?: ${dialect === 'svelte' ? 'string' : 'CSSProperties'};`);
  return out;
}

export const propNames = (c: Component): string[] => c.props.map((p) => p.name).concat(c.placed ? ['style'] : []);
export const typeName = (component: string) => `${pascal(component)}Props`;
