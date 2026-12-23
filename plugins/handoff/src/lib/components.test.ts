import { describe, expect, it } from 'vitest';
import { checkCss, checkMarkup } from '../testing/checkMarkup';
import { DEFAULT_CODE_OPTIONS, generateCode, previewDocument, standaloneUtilities, type CodeOptions, type CodeTarget } from './codegen';
import type { Pictures } from './markup';
import { samplePage, samplePageArt, sampleEmail, sampleToolRow } from './sample';
import { eachNode, type SnapNode, type Snapshot } from './snapshot';

const opts = (o: Partial<CodeOptions> = {}): CodeOptions => ({ ...DEFAULT_CODE_OPTIONS, ...o });
const PICTURES: Pictures = { svg: samplePageArt, image: { 'file:desk': { src: '/assets/studio-desk.jpg', width: 1344, height: 480 } }, svgFile: {} };
const code = (target: CodeTarget, o: Partial<CodeOptions> = {}, snapshot = samplePage()) => generateCode(snapshot, target, opts(o), PICTURES);
const file = (out: ReturnType<typeof code>, name: string) => (out.files.filter((f) => f.name === name)[0] || { text: '' }).text;
/** Change one layer of the sample by id. */
function edited(id: string, change: (node: SnapNode) => void): Snapshot {
  const snapshot = samplePage();
  eachNode(snapshot.root, (node) => {
    if (node.id === id) change(node);
  });
  return snapshot;
}

describe('repeated instances', () => {
  const react = file(code('react', { reactStyling: 'module' }), 'PlansPage.tsx');
  it('become one component each, used once per instance', () => {
    expect(code('react').components).toEqual([
      { name: 'FeatureRow', uses: 3, props: 3 },
      { name: 'Button', uses: 2, props: 2 },
    ]);
    expect(react.match(/<FeatureRow /g)).toHaveLength(3);
    expect(react.match(/<Button /g)).toHaveLength(2);
    expect(react.match(/<li /g)).toHaveLength(1);
  });
  it('pass their texts, variants and booleans as properties', () => {
    expect(react).toContain('interface FeatureRowProps {\n  included: boolean;\n  label: string;\n  soon: boolean;\n}');
    expect(react).toContain('<FeatureRow included label="Unlimited files" soon={false} />');
    expect(react).toContain('<FeatureRow included label="Shared &quot;libraries&quot;" soon />');
    expect(react).toContain('<FeatureRow included={false} label="Branching" soon={false} />');
    expect(react).toContain("interface ButtonProps {\n  size: 'Large' | 'Small';\n  label: string;\n  style?: CSSProperties;\n}");
  });
  it('keep where they sit out of the component', () => {
    expect(react).toContain("<Button size=\"Large\" label=\"Choose Team\" style={{ left: '0' }} />");
    expect(react).toContain("<Button size=\"Small\" label=\"Compare\" style={{ left: '160px' }} />");
    expect(react).toContain('type="button" style={style}>');
  });
  it('show artwork and layers that belong to a variant only then', () => {
    expect(react).toContain('{included && (\n        <svg');
    expect(react).toContain('{!included && (\n        <svg');
    expect(react).toContain('{soon && (\n        <p className={styles.soon}>Soon</p>\n      )}');
  });
  it('give a swapped icon its own place when nothing else explains it', () => {
    const snapshot = samplePage();
    eachNode(snapshot.root, (node) => {
      if (node.instance) node.instance.props = node.instance.props.filter((p) => p.name !== 'Included');
      if (/;9:3$/.test(node.id)) node.fills = [];
    });
    const text = file(code('react', {}, snapshot), 'PlansPage.tsx');
    expect(text).toContain('  mark: ReactNode;');
    expect(text).toContain('      {mark}\n');
    expect(text.match(/mark=\{/g)).toHaveLength(3);
    expect(file(code('vue', {}, snapshot), 'FeatureRow.vue')).toContain('<slot name="mark" />');
    expect(file(code('vue', {}, snapshot), 'PlansPage.vue').match(/<template #mark>/g)).toHaveLength(3);
    expect(file(code('svelte', {}, snapshot), 'FeatureRow.svelte')).toContain('{@render mark?.()}');
    expect(file(code('svelte', {}, snapshot), 'PlansPage.svelte').match(/\{#snippet mark\(\)\}/g)).toHaveLength(3);
  });
  it('leave an instance alone that was changed beyond its properties', () => {
    const out = code('react', {}, edited('I3:22;9:3', (node) => node.text && (node.text.fontSize = 22)));
    expect(out.components[0]).toEqual({ name: 'FeatureRow', uses: 2, props: 2 });
    expect(file(out, 'PlansPage.tsx').match(/<li /g)).toHaveLength(2);
    expect(file(out, 'PlansPage.tsx')).toContain('text-[22px]');
  });
  it('keep line breaks that come in through a property', () => {
    const text = file(code('react', { reactStyling: 'module' }, edited('I3:21;9:3', (node) => node.text && (node.text.characters = 'Two\nlines'))), 'PlansPage.tsx');
    expect(text).toContain('label={"Two\\nlines"}');
  });
  it('build a component from the smaller ones inside it', () => {
    const snapshot = samplePage();
    eachNode(snapshot.root, (node) => {
      if (/;9:2$/.test(node.id)) node.instance = { key: '7:1', name: 'Icon / Check', props: [] };
    });
    const pictures: Pictures = { ...PICTURES, svg: { ...samplePageArt, 'I3:23;9:2': samplePageArt['I3:22;9:2'] } };
    const out = generateCode(snapshot, 'react', opts(), pictures);
    expect(out.components.map((c) => c.name)).toEqual(['IconCheck', 'FeatureRow', 'Button']);
    expect(file(out, 'PlansPage.tsx')).toContain('      <IconCheck />\n');
  });
  it('make ids inside artwork their own on every use', () => {
    const pictures: Pictures = { ...PICTURES, svg: { ...samplePageArt, 'I3:21;9:2': samplePageArt['3:3'], 'I3:22;9:2': samplePageArt['3:3'], 'I3:23;9:2': samplePageArt['3:3'] } };
    const react = file(generateCode(samplePage(), 'react', opts(), pictures), 'PlansPage.tsx');
    expect(react).toContain("const uid = useId().replace(/[^\\w-]/g, '');");
    expect(react).toMatch(/fill=\{`url\(#\$\{uid\}-art-\d+\)`\}/);
    expect(file(generateCode(samplePage(), 'vue', opts(), pictures), 'FeatureRow.vue')).toMatch(/:id="`\$\{uid\}-art-\d+`"/);
    expect(file(generateCode(samplePage(), 'svelte', opts(), pictures), 'FeatureRow.svelte')).toMatch(/id="\{uid\}-art-\d+"/);
  });
});

describe('the files are well formed', () => {
  const targets: CodeTarget[] = ['html', 'tailwind', 'react', 'vue', 'svelte'];
  for (const target of targets) {
    for (const reactStyling of ['tailwind', 'module'] as const) {
      it(`${target}, ${reactStyling}`, () => {
        for (const snapshot of [samplePage(), sampleEmail(), sampleToolRow()]) {
          const out = code(target, { reactStyling }, snapshot);
          for (const f of out.files) {
            if (/\.css$/.test(f.name)) {
              expect(checkCss(f.text).problems).toEqual([]);
              expect(checkCss(f.text).repeated).toEqual([]);
              continue;
            }
            const template = target === 'vue' ? f.text.slice(f.text.indexOf('<template>')) : target === 'react' ? f.text.slice(f.text.indexOf('  return (')).replace(/  \);\n\}[\s\S]*?  return \(\n/g, '') : f.text;
            expect(checkMarkup(template, target === 'react').problems).toEqual([]);
            const style = /<style[^>]*>([\s\S]*)<\/style>/.exec(f.text);
            if (style) expect(checkCss(style[1]).problems.concat(checkCss(style[1]).repeated)).toEqual([]);
          }
        }
      });
    }
  }
  it('every class in the markup has a rule and every rule is used', () => {
    const out = code('html');
    const used = (file(out, 'plans-page.html').match(/class="([^"]+)"/g) || []).map((c) => c.slice(7, -1)).filter((c, i, all) => all.indexOf(c) === i);
    expect(used.slice().sort()).toEqual(checkCss(file(out, 'plans-page.css')).classes.slice().sort());
  });
  it('every custom property that is used is defined, with the other modes after it', () => {
    const css = file(code('html'), 'plans-page.css');
    const used = (css.match(/var\((--[\w-]+)\)/g) || []).map((v) => v.slice(4, -1));
    for (const name of used) expect(css).toContain(`  ${name}: `);
    expect(css.startsWith(':root {\n  --space-6: 24px;\n  --surface-page: #FFFFFF;\n')).toBe(true);
    expect(css).toContain('[data-mode="dark"] {\n  --surface-page: #12181F;\n');
    expect(css).not.toContain('--space-6: 24px;\n}\n\n[data-mode="default"]');
  });
});

describe('the preview', () => {
  it('is the page with the components written out', () => {
    const html = previewDocument(samplePage(), 'react', opts({ reactStyling: 'module' }), PICTURES, '#FFFFFF');
    expect(checkMarkup(html).problems).toEqual([]);
    expect(html.match(/<li /g)).toHaveLength(3);
    expect(html).toContain('>Branching</p>');
    expect(html.match(/>Soon<\/p>/g)).toHaveLength(1);
    // Every use of the component has the icon of its own variant.
    expect(html.match(/M3 8\.5L6\.5 12L13 4\.5/g)).toHaveLength(2);
    expect(html.match(/M4 4L12 12M12 4L4 12/g)).toHaveLength(1);
  });
  it('can be shown in another mode', () => {
    expect(previewDocument(samplePage(), 'html', opts(), PICTURES, '#000000', 'dark')).toContain('<html lang="en" data-mode="dark">');
  });
  it('knows every Tailwind class it writes', () => {
    for (const snapshot of [samplePage(), sampleEmail(), sampleToolRow()]) {
      for (const units of ['px', 'rem'] as const) for (const useVariables of [true, false]) expect(standaloneUtilities(file(code('tailwind', { units, useVariables }, snapshot), generateCode(snapshot, 'tailwind', opts()).main)).unknown).toEqual([]);
    }
  });
});

describe('elements', () => {
  const html = file(code('html'), 'plans-page.html');
  it('picks what the names and sizes make clear', () => {
    const { tags } = checkMarkup(html);
    expect(tags).toMatchObject({ nav: 1, h1: 1, ul: 1, li: 3, button: 2, input: 1, img: 1, svg: 4, a: 3 });
    expect(html).toContain('<h1 class="page-title">Plans for {every} team</h1>');
    expect(html).toContain('<img class="studio-desk" src="/assets/studio-desk.jpg" alt="Studio desk">');
    expect(html).toContain('<input class="email-input" type="email" placeholder="you@example.com" aria-label="Email input">');
  });
  it('writes links from the layers, escaped', () => {
    expect(html).toContain('href="https://example.com/plans?a=1&amp;b=2"');
    expect(html).toContain('Start <span class="text-part">free</span>. Read the <a class="link" href="https://example.com/terms">terms &amp; more</a>.');
  });
  it('draws an icon of one colour in the colour around it', () => {
    expect(html).toContain('stroke="currentColor"');
    expect(file(code('html'), 'plans-page.css')).toContain('  color: #0B7A75;');
    expect(html).toContain('fill="url(#art-1)"');
    expect(html).not.toContain('clipPath');
  });
  it('uses the alt text from a note, also when it is empty', () => {
    expect(file(code('html', {}, edited('3:6', (n) => (n.alt = 'A desk by the window'))), 'plans-page.html')).toContain('alt="A desk by the window"');
    expect(file(code('html', {}, edited('3:6', (n) => (n.alt = ''))), 'plans-page.html')).toContain('alt=""');
  });
  it('puts a picture behind the layers that sit on it', () => {
    const out = code('html', {}, edited('3:30', (n) => (n.fills = [{ kind: 'image', scaleMode: 'fill', opacity: 0.5, hash: 'desk' }])));
    expect(file(out, 'plans-page.html')).toContain('<div class="actions">\n    <img class="picture" src="/assets/studio-desk.jpg" alt="">');
    expect(file(out, 'plans-page.css')).toContain('  isolation: isolate;');
    expect(file(out, 'plans-page.css')).toContain('  z-index: -1;');
  });
  it('says so when a picture could not be read', () => {
    const out = generateCode(samplePage(), 'html', opts());
    expect(out.images).toBe(1);
    expect(out.vectors).toBe(4);
    expect(out.files[0].text).toContain('<!-- The picture on "Studio desk" could not be read. Export it and place it here. -->');
  });
});
