import { describe, expect, it } from 'vitest';
import { DEFAULT_CODE_OPTIONS, generateCode, joinFiles, wrapDocument, type CodeOptions } from './codegen';
import { sampleToolRow } from './sample';
import { blankLayout, blankNode, blankText, type SnapNode, type Snapshot } from './snapshot';

const opts = (o: Partial<CodeOptions> = {}): CodeOptions => ({ ...DEFAULT_CODE_OPTIONS, useVariables: false, ...o });
const snap = (root: SnapNode, count = 1): Snapshot => ({ root, count, truncated: false });
const VECTOR_NOTE = (name: string) => `The artwork "${name}" could not be read. Export it as SVG and place it here.`;

describe('HTML and CSS', () => {
  const out = generateCode(sampleToolRow(), 'html', opts());
  it('writes one element per layer with a class from its name', () => {
    expect(out.files[0].name).toBe('tool-row.html');
    expect(out.files[0].text).toBe(
      [
        '<div class="tool-row">',
        '  <div class="tile">',
        `    <!-- ${VECTOR_NOTE('Icon')} -->`,
        '    <div class="icon"></div>',
        '  </div>',
        '  <div class="copy">',
        '    <h2 class="title">Lint</h2>',
        '    <p class="description">Find detached styles</p>',
        '  </div>',
        '  <div class="tag">',
        '    <p class="tag-label">New</p>',
        '  </div>',
        `  <!-- ${VECTOR_NOTE('Arrow')} -->`,
        '  <div class="arrow"></div>',
        '</div>',
        '',
      ].join('\n'),
    );
  });
  it('writes a reset and one rule per class', () => {
    const css = out.files[1].text;
    expect(out.files[1].name).toBe('tool-row.css');
    expect(css.startsWith('.tool-row,\n.tool-row * {\n  box-sizing: border-box;\n  margin: 0;\n}\n\n.tool-row {\n  display: flex;\n  align-items: center;\n  gap: 12px;\n  padding: 12px 16px;\n  width: 336px;\n  background: #FFFFFF;\n  box-shadow: inset 0 -1px 0 #D8DDE3;\n}\n')).toBe(true);
    expect(css).toContain('.tile {\n  display: flex;\n  justify-content: center;\n  align-items: center;\n  flex-shrink: 0;\n  width: 32px;\n  height: 32px;\n  background: #E3E6EB;\n}');
    expect(css).toContain('.tag-label {\n  font-family: "Geist Mono", monospace;\n  font-size: 11px;\n  font-weight: 500;\n  line-height: 14px;\n  letter-spacing: 0.06em;\n  text-transform: uppercase;\n  white-space: nowrap;\n  color: #12181F;\n}');
    expect(css.match(/^\.[a-z-]+ \{$/gm)).toEqual(['.tool-row {', '.tile {', '.icon {', '.copy {', '.title {', '.description {', '.tag {', '.tag-label {', '.arrow {']);
  });
  it('counts what it wrote and what it could not convert', () => {
    expect(out.layers).toBe(9);
    expect(out.vectors).toBe(2);
    expect(out.images).toBe(0);
    expect(out.mixed).toBe(0);
    expect(out.lines).toBe(out.files[0].text.trimEnd().split('\n').length + out.files[1].text.trimEnd().split('\n').length);
    expect(out.files[0].text.trimEnd().split('\n').length).toBe(15);
  });
  it('uses variables and rem when asked', () => {
    const css = generateCode(sampleToolRow(), 'html', opts({ useVariables: true, units: 'rem' })).files[1].text;
    expect(css).toContain('  gap: var(--space-3);\n  padding: 0.75rem var(--space-4);\n  width: 21rem;\n  background: var(--surface-card);\n  box-shadow: inset 0 -1px 0 var(--surface-border);');
    expect(css).toContain('  color: var(--text-muted);');
  });
  it('shares a class between identical layers and numbers the ones that differ', () => {
    const item = (id: string, width: number) => blankNode({ id, name: 'Item', kind: 'rect', type: 'RECTANGLE', width, height: 8 });
    const list = blankNode({ name: 'List', layout: { ...blankLayout(), mode: 'column', gap: 4 }, sizing: { horizontal: 'hug', vertical: 'hug' }, children: [item('a', 40), item('b', 40), item('c', 60)] });
    const result = generateCode(snap(list, 4), 'html', opts());
    expect(result.files[0].text).toBe('<ul class="list">\n  <li class="item"></li>\n  <li class="item"></li>\n  <li class="item-2"></li>\n</ul>\n');
    expect(result.files[1].text.match(/^\.item(-2)? \{$/gm)).toEqual(['.item {', '.item-2 {']);
  });
  it('names classes by type when asked', () => {
    const html = generateCode(sampleToolRow(), 'html', opts({ classNames: 'type' })).files[0].text;
    expect(html).toContain('<div class="frame">\n  <div class="frame-2">');
    expect(html).toContain('<h2 class="text">Lint</h2>\n    <p class="text-2">Find detached styles</p>');
  });
  it('escapes text and keeps line breaks', () => {
    const node = blankNode({ name: 'Note', kind: 'text', type: 'TEXT', sizing: { horizontal: 'hug', vertical: 'hug' }, text: blankText({ characters: 'a < b & "c"\nnext {line}' }) });
    expect(generateCode(snap(node), 'html', opts()).files[0].text).toBe('<p class="note">a &lt; b &amp; &quot;c&quot;<br>next {line}</p>\n');
    expect(generateCode(snap(node), 'react', opts()).files[0].text).toContain('>a &lt; b &amp; &quot;c&quot;<br />next &#123;line&#125;</p>');
  });
});

describe('Tailwind', () => {
  it('writes utilities on every element', () => {
    const out = generateCode(sampleToolRow(), 'tailwind', opts());
    expect(out.files).toHaveLength(1);
    expect(out.files[0].name).toBe('tool-row.html');
    expect(out.files[0].text).toBe(
      [
        '<div class="flex items-center gap-3 px-4 py-3 w-[336px] bg-white shadow-[inset_0_-1px_0_#D8DDE3]">',
        '  <div class="flex justify-center items-center shrink-0 size-8 bg-[#E3E6EB]">',
        `    <!-- ${VECTOR_NOTE('Icon')} -->`,
        '    <div class="shrink-0 size-4"></div>',
        '  </div>',
        '  <div class="flex flex-col items-start flex-1 min-w-0">',
        `    <h2 class="self-stretch font-['Inter',sans-serif] text-[13px] font-medium leading-[18px] text-[#12181F]">Lint</h2>`,
        `    <p class="self-stretch font-['Inter',sans-serif] text-xs font-normal leading-4 text-[#4A525E]">Find detached styles</p>`,
        '  </div>',
        '  <div class="flex items-center px-1.5 py-[3px] bg-[#EBCE87]">',
        `    <p class="font-['Geist_Mono',monospace] text-[11px] font-medium leading-[14px] tracking-[0.06em] uppercase whitespace-nowrap text-[#12181F]">New</p>`,
        '  </div>',
        `  <!-- ${VECTOR_NOTE('Arrow')} -->`,
        '  <div class="shrink-0 size-3.5"></div>',
        '</div>',
        '',
      ].join('\n'),
    );
  });
  it('writes arbitrary values in rem when asked, and still uses scale steps', () => {
    const html = generateCode(sampleToolRow(), 'tailwind', opts({ units: 'rem' })).files[0].text;
    expect(html).toContain('gap-3 px-4 py-3 w-[21rem]');
    expect(html).toContain('text-[0.8125rem]');
  });
});

describe('React', () => {
  it('writes a function component with Tailwind classes', () => {
    const out = generateCode(sampleToolRow(), 'react', opts({ reactStyling: 'tailwind' }));
    expect(out.files).toHaveLength(1);
    expect(out.files[0].name).toBe('ToolRow.tsx');
    const text = out.files[0].text;
    expect(text.startsWith('export function ToolRow() {\n  return (\n    <div className="flex items-center gap-3 px-4 py-3 w-[336px] bg-white shadow-[inset_0_-1px_0_#D8DDE3]">\n')).toBe(true);
    expect(text).toContain(`        {/* ${VECTOR_NOTE('Icon')} */}\n        <div className="shrink-0 size-4" />`);
    expect(text.endsWith('    </div>\n  );\n}\n')).toBe(true);
  });
  it('writes a component with a CSS module', () => {
    const out = generateCode(sampleToolRow(), 'react', opts({ reactStyling: 'module' }));
    expect(out.files.map((f) => f.name)).toEqual(['ToolRow.tsx', 'ToolRow.module.css']);
    expect(out.files[0].text.startsWith("import styles from './ToolRow.module.css';\n\nexport function ToolRow() {\n  return (\n    <div className={styles.toolRow}>\n      <div className={styles.tile}>\n")).toBe(true);
    expect(out.files[0].text).toContain('<p className={styles.tagLabel}>New</p>');
    expect(out.files[1].text).toContain('.toolRow,\n.toolRow * {\n  box-sizing: border-box;');
    expect(out.files[1].text).toContain('.tagLabel {\n  font-family: "Geist Mono", monospace;');
  });
  it('puts a note about the root above the return, where JSX allows it', () => {
    const icon = blankNode({ name: 'Logo', kind: 'vector', type: 'VECTOR', width: 24, height: 24 });
    const text = generateCode(snap(icon), 'react', opts()).files[0].text;
    expect(text).toBe(`export function Logo() {\n  // ${VECTOR_NOTE('Logo')}\n  return (\n    <div className="size-6" />\n  );\n}\n`);
  });
});

describe('helpers', () => {
  it('wraps a fragment in a page that links the stylesheet', () => {
    const page = wrapDocument('Tool <Row>', '<div class="a">\n  <p>x</p>\n</div>\n', 'tool-row.css');
    expect(page).toContain('<title>Tool &lt;Row&gt;</title>\n    <link rel="stylesheet" href="tool-row.css">');
    expect(page).toContain('  <body>\n    <div class="a">\n      <p>x</p>\n    </div>\n  </body>');
    expect(wrapDocument('x', '<p>x</p>', null)).not.toContain('<link');
  });
  it('joins files under a comment with each name', () => {
    const files = generateCode(sampleToolRow(), 'html', opts()).files;
    const joined = joinFiles(files);
    expect(joined.startsWith('<!-- tool-row.html -->\n<div class="tool-row">')).toBe(true);
    expect(joined).toContain('\n/* tool-row.css */\n.tool-row,');
    expect(joinFiles([files[0]])).toBe(files[0].text);
  });
  it('keeps a layer name from closing a comment early', () => {
    const icon = blankNode({ name: 'a --> b */ c', kind: 'vector', type: 'VECTOR', width: 8, height: 8 });
    const wrap = blankNode({ name: 'Wrap', layout: { ...blankLayout(), mode: 'row' }, sizing: { horizontal: 'hug', vertical: 'hug' }, children: [icon, blankNode({ id: 'b', kind: 'rect', type: 'RECTANGLE', width: 8, height: 8 })] });
    expect(generateCode(snap(wrap, 2), 'html', opts()).files[0].text).toContain('<!-- The artwork "a -> b */ c" could not be read');
    expect(generateCode(snap(wrap, 2), 'react', opts()).files[0].text).toContain('{/* The artwork "a --> b * / c" could not be read');
  });
});
