// Writes the files for the Code tool from a snapshot: HTML with a stylesheet, HTML with Tailwind classes,
// or a React component styled either way. Original, deterministic and pure: the same layers give the same text.
import { escapeHtml } from '@ofp/shared';
import { declLines, nodeStyle, type CssOptions, type Decl } from './css';
import { componentName, createNamer, fileStem, type ClassNaming } from './names';
import { eachNode, hasImageFill, type SnapNode, type Snapshot } from './snapshot';
import { declsToClasses } from './tailwind';

export type CodeTarget = 'html' | 'tailwind' | 'react';

export interface CodeOptions {
  units: 'px' | 'rem';
  classNames: ClassNaming;
  useVariables: boolean;
  /** How the React component is styled. */
  reactStyling: 'tailwind' | 'module';
}

export const DEFAULT_CODE_OPTIONS: CodeOptions = { units: 'px', classNames: 'layers', useVariables: true, reactStyling: 'tailwind' };

export interface CodeFile {
  name: string;
  text: string;
}

export interface CodeOutput {
  files: CodeFile[];
  layers: number;
  /** Lines across all files. */
  lines: number;
  /** Layers that were not converted and became an empty box. */
  vectors: number;
  /** Layers with an image fill, written as a placeholder. */
  images: number;
  /** Layers where several values were mixed and the first one was used. */
  mixed: number;
}

/** One element of the output tree, before it is written as HTML or JSX. */
interface El {
  tag: string;
  /** Class names, already final. */
  classes: string[];
  /** For a CSS module: the key on the styles object. */
  styleKey: string | null;
  notes: string[];
  text: string | null;
  children: El[];
}

interface Rule {
  name: string;
  decls: Decl[];
}

const tagFor = (node: SnapNode) => (node.kind === 'text' ? 'p' : 'div');
const textOf = (node: SnapNode) => (node.kind === 'text' && node.text ? node.text.characters : null);

/** Elements with a class per layer, plus the rules those classes stand for. */
function buildWithRules(root: SnapNode, o: CodeOptions, casing: 'kebab' | 'camel'): { el: El; rules: Rule[] } {
  const css: CssOptions = { units: o.units, useVariables: o.useVariables };
  const namer = createNamer(o.classNames, casing);
  const rules: Rule[] = [];
  const build = (node: SnapNode, parent: SnapNode | null): El => {
    const style = nodeStyle(node, parent, css);
    let name: string | null = null;
    // The root always gets a class, so the reset at the top of the stylesheet has something to hold on to.
    if (style.decls.length > 0 || parent === null) {
      const assigned = namer.assign(node, declLines(style.decls).join('\n'));
      name = assigned.name;
      if (assigned.fresh) rules.push({ name, decls: style.decls });
    }
    return { tag: tagFor(node), classes: name ? [name] : [], styleKey: name, notes: style.notes, text: textOf(node), children: node.children.map((c) => build(c, node)) };
  };
  return { el: build(root, null), rules };
}

/** Elements with Tailwind utilities. The declarations are made in pixels and the translator picks the scale steps. */
function buildWithUtilities(root: SnapNode, o: CodeOptions): El {
  const css: CssOptions = { units: 'px', useVariables: o.useVariables };
  const build = (node: SnapNode, parent: SnapNode | null): El => {
    const style = nodeStyle(node, parent, css);
    return { tag: tagFor(node), classes: declsToClasses(style.decls, { units: o.units }), styleKey: null, notes: style.notes, text: textOf(node), children: node.children.map((c) => build(c, node)) };
  };
  return build(root, null);
}

type Dialect = 'html' | 'jsx' | 'jsx-module';

function textMarkup(text: string, jsx: boolean): string {
  const safe = escapeHtml(text);
  const braces = jsx ? safe.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;') : safe;
  return braces.replace(/\r\n|\r|\n|\u2028/g, jsx ? '<br />' : '<br>');
}

function classAttribute(el: El, dialect: Dialect): string {
  if (dialect === 'jsx-module') return el.styleKey ? ` className={styles.${el.styleKey}}` : '';
  if (el.classes.length === 0) return '';
  return ` ${dialect === 'jsx' ? 'className' : 'class'}="${el.classes.join(' ')}"`;
}

function writeEl(el: El, depth: number, dialect: Dialect, out: string[]): void {
  const pad = '  '.repeat(depth);
  const jsx = dialect !== 'html';
  // A layer name inside a note must not be able to close the comment early.
  for (const note of el.notes) out.push(jsx ? `${pad}{/* ${note.replace(/\*\//g, '* /')} */}` : `${pad}<!-- ${note.replace(/--+/g, '-')} -->`);
  const open = `<${el.tag}${classAttribute(el, dialect)}`;
  if (el.text !== null) {
    out.push(`${pad}${open}>${textMarkup(el.text, jsx)}</${el.tag}>`);
  } else if (el.children.length === 0) {
    out.push(jsx ? `${pad}${open} />` : `${pad}${open}></${el.tag}>`);
  } else {
    out.push(`${pad}${open}>`);
    for (const child of el.children) writeEl(child, depth + 1, dialect, out);
    out.push(`${pad}</${el.tag}>`);
  }
}

function writeCss(rules: Rule[], rootClass: string): string {
  // Figma measures every layer border to border and has no margins. One small reset makes the browser agree.
  const out: string[] = [`.${rootClass},`, `.${rootClass} * {`, '  box-sizing: border-box;', '  margin: 0;', '}'];
  for (const rule of rules) {
    if (rule.decls.length === 0) continue;
    out.push('', `.${rule.name} {`, ...declLines(rule.decls, '  '), '}');
  }
  return out.join('\n') + '\n';
}

function writeComponent(name: string, el: El, dialect: Dialect, moduleFile: string | null): string {
  const out: string[] = [];
  if (moduleFile) out.push(`import styles from './${moduleFile}';`, '');
  out.push(`export function ${name}() {`);
  // JSX allows one root element inside the parentheses, so notes about the root go above the return.
  for (const note of el.notes) out.push(`  // ${note.replace(/[\r\n]+/g, ' ')}`);
  out.push('  return (');
  writeEl({ ...el, notes: [] }, 2, dialect, out);
  out.push('  );', '}');
  return out.join('\n') + '\n';
}

/** A complete page around a fragment, so a downloaded HTML file opens on its own. */
export function wrapDocument(title: string, fragment: string, stylesheet: string | null): string {
  const body = fragment
    .trimEnd()
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');
  const link = stylesheet ? `\n    <link rel="stylesheet" href="${escapeHtml(stylesheet)}">` : '';
  return `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1">\n    <title>${escapeHtml(title)}</title>${link}\n  </head>\n  <body>\n${body}\n  </body>\n</html>\n`;
}

export function generateCode(snapshot: Snapshot, target: CodeTarget, o: CodeOptions): CodeOutput {
  const root = snapshot.root;
  const files: CodeFile[] = [];
  const stem = fileStem(root.name);

  if (target === 'html') {
    const { el, rules } = buildWithRules(root, o, 'kebab');
    const lines: string[] = [];
    writeEl(el, 0, 'html', lines);
    files.push({ name: `${stem}.html`, text: lines.join('\n') + '\n' }, { name: `${stem}.css`, text: writeCss(rules, el.classes[0]) });
  } else if (target === 'tailwind') {
    const lines: string[] = [];
    writeEl(buildWithUtilities(root, o), 0, 'html', lines);
    files.push({ name: `${stem}.html`, text: lines.join('\n') + '\n' });
  } else {
    const name = componentName(root.name);
    if (o.reactStyling === 'module') {
      const { el, rules } = buildWithRules(root, o, 'camel');
      const moduleFile = `${name}.module.css`;
      files.push({ name: `${name}.tsx`, text: writeComponent(name, el, 'jsx-module', moduleFile) }, { name: moduleFile, text: writeCss(rules, el.classes[0]) });
    } else {
      files.push({ name: `${name}.tsx`, text: writeComponent(name, buildWithUtilities(root, o), 'jsx', null) });
    }
  }

  let vectors = 0;
  let images = 0;
  let mixed = 0;
  eachNode(root, (node) => {
    if (node.kind === 'vector') vectors++;
    if (hasImageFill(node)) images++;
    if (node.mixed.length > 0) mixed++;
  });
  const lines = files.reduce((sum, f) => sum + f.text.trimEnd().split('\n').length, 0);
  return { files, layers: snapshot.count, lines, vectors, images, mixed };
}

/** Every file in one text, each under a comment with its name. For "Copy all". */
export function joinFiles(files: ReadonlyArray<CodeFile>): string {
  if (files.length === 1) return files[0].text;
  return files.map((f) => `${/\.css$/.test(f.name) ? `/* ${f.name} */` : /\.tsx$/.test(f.name) ? `// ${f.name}` : `<!-- ${f.name} -->`}\n${f.text}`).join('\n');
}
