// Writes the files for the Code tool from a snapshot: HTML, a React component, a Vue file or a Svelte file, each with
// its own classes or with Tailwind. Original, deterministic and pure: the same layers give the same text.
import { escapeHtml } from '@ofp/shared';
import { expand, findComponents, type Component, type Program } from './components';
import { NO_PICTURES, buildMarkup, eachEl, type El, type Pictures } from './markup';
import { componentName, fileStem, type ClassNaming } from './names';
import { eachNode, hasImageFill, isArtwork, type Snapshot } from './snapshot';
import { resetSvgIds } from './svg';
import { utilitiesCss } from './tailwindCss';
import { tokensCss } from './tokens';
import { Writer, propLines, propNames, typeName, writeRules, type WriterOptions } from './writers';

export type CodeTarget = 'html' | 'tailwind' | 'react' | 'vue' | 'svelte';

export interface CodeOptions {
  units: 'px' | 'rem';
  classNames: ClassNaming;
  useVariables: boolean;
  /** How a component is styled: Tailwind classes, or its own stylesheet (a CSS module in React, a scoped style in Vue and Svelte). */
  reactStyling: 'tailwind' | 'module';
  /** Pictures as files beside the code, or inside it as data URLs. */
  images: 'files' | 'inline';
}

export const DEFAULT_CODE_OPTIONS: CodeOptions = { units: 'px', classNames: 'layers', useVariables: true, reactStyling: 'tailwind', images: 'files' };

export interface CodeFile {
  name: string;
  text: string;
}

export interface CodeOutput {
  files: CodeFile[];
  /** The page or component itself, by file name. */
  main: string;
  layers: number;
  /** Lines across all files. */
  lines: number;
  /** Artwork that could not be read and became an empty box. */
  vectors: number;
  /** Pictures that could not be read. */
  images: number;
  /** Layers where several values were mixed and the first one was used. */
  mixed: number;
  /** Components that were found, with how often each is used. */
  components: Array<{ name: string; uses: number; props: number }>;
}

/** Whether the target is written with Tailwind classes. */
export const usesTailwind = (target: CodeTarget, o: CodeOptions) => target === 'tailwind' || (target !== 'html' && o.reactStyling === 'tailwind');

const isPage = (target: CodeTarget) => target === 'html' || target === 'tailwind';

function programFor(snapshot: Snapshot, target: CodeTarget, o: CodeOptions, pictures: Pictures): Program {
  resetSvgIds();
  const tailwind = usesTailwind(target, o);
  // Tailwind's translator picks the scale steps itself, so its declarations are always made in pixels.
  const markup = buildMarkup(snapshot.root, pictures, { units: tailwind ? 'px' : o.units, useVariables: o.useVariables, resets: !tailwind });
  return isPage(target) ? { body: markup, components: [] } : findComponents(markup, [componentName(snapshot.root.name)]);
}

const text = (lines: string[]) => lines.join('\n') + '\n';

function reactFiles(name: string, program: Program, o: WriterOptions): { files: CodeFile[]; rules: string } {
  const w = new Writer(o);
  const parts: string[] = [];
  let hooks = false;
  const component = (c: Component) => {
    w.begin(c);
    const body = w.lines(c.body, 2, c.placed ? ' style={style}' : '', true);
    const maps = w.mapLines('');
    const props = propLines(c, 'jsx', '  ');
    if (maps.length > 0) parts.push(...maps, '');
    if (props.length > 0) parts.push(`interface ${typeName(c.name)} {`, ...props, '}', '');
    parts.push(props.length > 0 ? `function ${c.name}({ ${propNames(c).join(', ')} }: ${typeName(c.name)}) {` : `function ${c.name}() {`);
    // JSX allows one root element inside the parentheses, so notes about the root go above the return.
    for (const note of c.body.notes) parts.push(`  // ${note.replace(/[\r\n]+/g, ' ')}`);
    if (w.needsId) {
      hooks = true;
      parts.push("  const uid = useId().replace(/[^\\w-]/g, '');");
    }
    parts.push('  return (', ...body, '  );', '}', '');
  };
  w.begin(null);
  const root = program.body;
  const main = w.lines(root, 2, '', true);
  const rootClass = w.rootClass;
  program.components.forEach(component);
  const notes = root.t === 'el' ? root.notes.map((n) => `  // ${n.replace(/[\r\n]+/g, ' ')}`) : [];
  const types: string[] = [];
  if (program.components.some((c) => c.placed)) types.push('type CSSProperties');
  if (program.components.some((c) => c.props.some((p) => p.type === 'slot'))) types.push('type ReactNode');
  if (hooks) types.push('useId');
  const head: string[] = [];
  if (types.length > 0) head.push(`import { ${types.join(', ')} } from 'react';`);
  if (o.styling === 'module') head.push(`import styles from './${name}.module.css';`);
  if (head.length > 0) head.push('');
  const files = [{ name: `${name}.tsx`, text: text([...head, ...parts, `export function ${name}() {`, ...notes, '  return (', ...main, '  );', '}']) }];
  const rules = o.styling === 'module' ? writeRules(w.rules, rootClass) : '';
  if (rules) files.push({ name: `${name}.module.css`, text: rules });
  return { files, rules };
}

/** One file per component, as Vue and Svelte have it. The page itself comes first. */
function singleFiles(name: string, program: Program, o: WriterOptions): CodeFile[] {
  const vue = o.dialect === 'vue';
  const file = (own: string, body: Program['body'], c: Component | null): CodeFile => {
    const w = new Writer(o);
    w.begin(c);
    const markup = w.lines(body, vue ? 1 : 0, c && c.placed && !vue ? ' style={style}' : '', true);
    const used = program.components.filter((x) => x !== c && markup.some((line) => new RegExp(`<${x.name}[ />]|<${x.name}$`).test(line)));
    const script: string[] = [];
    const pad = vue ? '' : '  ';
    if (vue && w.needsId) script.push("import { useId } from 'vue';");
    if (!vue && c && c.props.some((p) => p.type === 'slot')) script.push("  import type { Snippet } from 'svelte';");
    for (const x of used) script.push(`${pad}import ${x.name} from './${x.name}.${o.dialect}';`);
    const block = (lines: string[]) => {
      if (script.length > 0 && lines.length > 0) script.push('');
      script.push(...lines);
    };
    if (c) {
      const props = propLines(c, o.dialect, vue ? '  ' : '    ');
      if (props.length > 0) block(vue ? ['defineProps<{', ...props, '}>();'] : ['  interface Props {', ...props, '  }', `  let { ${propNames(c).join(', ')} }: Props = $props();`]);
      if (w.needsId) block([vue ? 'const uid = useId();' : '  const uid = $props.id();']);
    }
    block(w.mapLines(pad));
    const out: string[] = body.t === 'el' ? body.notes.map((n) => `<!-- ${n.replace(/--+/g, '-')} -->`) : [];
    if (script.length > 0) out.push(vue ? '<script setup lang="ts">' : '<script lang="ts">', ...script, '</script>', '');
    if (vue) out.push('<template>', ...markup, '</template>');
    else out.push(...markup);
    if (o.styling === 'rules') out.push('', vue ? '<style scoped>' : '<style>', ...writeRules(w.rules, w.rootClass).trimEnd().split('\n').map((l) => (vue || l === '' ? l : `  ${l}`)), '</style>');
    return { name: `${own}.${o.dialect}`, text: text(out) };
  };
  return [file(name, program.body, null)].concat(program.components.map((c) => file(c.name, c.body, c)));
}

/** A complete page around a fragment, so a downloaded HTML file opens on its own. */
export function wrapDocument(title: string, fragment: string, stylesheet: string | ReadonlyArray<string> | null, styles = ''): string {
  const body = fragment
    .trimEnd()
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');
  const sheets = stylesheet === null ? [] : typeof stylesheet === 'string' ? [stylesheet] : stylesheet;
  const link = sheets.map((s) => `\n    <link rel="stylesheet" href="${escapeHtml(s)}">`).join('');
  const inline = styles ? `\n    <style>\n${styles.trimEnd()}\n    </style>` : '';
  return `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1">\n    <title>${escapeHtml(title)}</title>${link}${inline}\n  </head>\n  <body>\n${body}\n  </body>\n</html>\n`;
}

/** The HTML of an element tree with the stylesheet it needs, written with rules or with utilities. */
function writePage(body: El, tailwind: boolean, o: CodeOptions): { html: string; css: string } {
  const w = new Writer({ dialect: 'html', styling: tailwind ? 'utilities' : 'rules', naming: o.classNames, units: o.units });
  const notes = body.notes.map((n) => `<!-- ${n.replace(/--+/g, '-')} -->`);
  const html = text(notes.concat(w.lines(body, 0, '', true)));
  return { html, css: tailwind ? utilitiesCss(w.utilities).css : writeRules(w.rules, w.rootClass) };
}

export function generateCode(snapshot: Snapshot, target: CodeTarget, options: CodeOptions, pictures: Pictures = NO_PICTURES): CodeOutput {
  const o = { ...DEFAULT_CODE_OPTIONS, ...options };
  const root = snapshot.root;
  const program = programFor(snapshot, target, o, pictures);
  const tailwind = usesTailwind(target, o);
  const name = componentName(root.name);
  const stem = fileStem(root.name);
  const tokens = (code: string) => (o.useVariables ? tokensCss(code, root, snapshot.variables || [], o.units) : '');
  let files: CodeFile[] = [];

  if (isPage(target)) {
    const page = writePage(program.body as El, tailwind, o);
    files.push({ name: `${stem}.html`, text: page.html });
    if (tailwind) {
      const used = tokens(page.html);
      if (used) files.push({ name: 'tokens.css', text: used });
    } else {
      const used = tokens(page.css);
      files.push({ name: `${stem}.css`, text: used ? `${used}\n${page.css}` : page.css });
    }
  } else {
    const dialect = target === 'react' ? 'jsx' : (target as 'vue' | 'svelte');
    const writer: WriterOptions = { dialect, styling: tailwind ? 'utilities' : target === 'react' ? 'module' : 'rules', naming: o.classNames, units: o.units };
    files = target === 'react' ? reactFiles(name, program, writer).files : singleFiles(name, program, writer);
    const used = tokens(files.map((f) => f.text).join('\n'));
    if (used) files.push({ name: 'tokens.css', text: used });
  }

  let vectors = 0;
  let images = 0;
  let mixed = 0;
  const count = (layers: Snapshot['root']) => {
    if (isArtwork(layers)) {
      if (!pictures.svg[layers.id] && !pictures.svgFile[layers.id]) vectors++;
      return;
    }
    layers.children.forEach(count);
  };
  count(root);
  const missing = new Set<string>();
  eachEl(program.body, (el) => el.notes.forEach((n) => /^The picture on/.test(n) && el.layer && missing.add(el.layer.id)));
  eachNode(root, (node) => {
    if (hasImageFill(node) && Object.keys(pictures.image).length === 0) missing.add(node.id);
    if (node.mixed.length > 0 && !(node.text && node.text.runs)) mixed++;
  });
  images = missing.size;
  const lines = files.reduce((sum, f) => sum + f.text.trimEnd().split('\n').length, 0);
  return { files, main: files[0].name, layers: snapshot.count, lines, vectors, images, mixed, components: program.components.map((c) => ({ name: c.name, uses: c.uses, props: c.props.length })) };
}

/** Room around the result in the preview, so a shadow is not cut off at the layer's edge. */
export const PREVIEW_BLEED = 24;

/**
 * One page that shows the code at work, with everything in it. Components are written out first, so what is on show is
 * what the components add up to and not the layers they came from.
 */
export function previewDocument(snapshot: Snapshot, target: CodeTarget, options: CodeOptions, pictures: Pictures, ground: string, mode = ''): string {
  const o = { ...DEFAULT_CODE_OPTIONS, ...options };
  const program = programFor(snapshot, target, o, pictures);
  const tailwind = usesTailwind(target, o);
  const page = writePage(expand(program), tailwind, o);
  const tokens = o.useVariables ? tokensCss(`${page.css}\n${page.html}`, snapshot.root, snapshot.variables || [], o.units) : '';
  const frame = `html, body { margin: 0; background: ${ground}; }\nbody { box-sizing: border-box; width: max-content; min-width: 100%; padding: ${PREVIEW_BLEED}px; }`;
  const html = wrapDocument(snapshot.root.name, page.html, null, `${tokens}\n${page.css}\n${frame}`);
  return mode ? html.replace('<html lang="en">', `<html lang="en" data-mode="${escapeHtml(mode)}">`) : html;
}

/** The stylesheet a page with Tailwind classes needs to open without a build. */
export function standaloneUtilities(html: string): { css: string; unknown: string[] } {
  const classes: string[] = [];
  const pattern = / class="([^"]*)"/g;
  for (let m = pattern.exec(html); m; m = pattern.exec(html)) for (const c of m[1].replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&').split(' ')) if (c && classes.indexOf(c) === -1) classes.push(c);
  return utilitiesCss(classes);
}

/** Every file in one text, each under a comment with its name. For "Copy all". */
export function joinFiles(files: ReadonlyArray<CodeFile>): string {
  if (files.length === 1) return files[0].text;
  return files.map((f) => `${/\.css$/.test(f.name) ? `/* ${f.name} */` : /\.tsx$/.test(f.name) ? `// ${f.name}` : `<!-- ${f.name} -->`}\n${f.text}`).join('\n');
}
