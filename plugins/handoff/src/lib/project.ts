// The download: the generated files with everything around them that makes them run. A page opens in a browser as it is.
// A component comes in a small Vite project.
import { escapeHtml } from '@ofp/shared';
import { standaloneUtilities, usesTailwind, wrapDocument, type CodeFile, type CodeOptions, type CodeOutput, type CodeTarget } from './codegen';
import { componentName, fileStem } from './names';
import type { AssetFile } from './pictures';

export interface ProjectFile {
  name: string;
  data: Uint8Array | string;
}

/** What goes in front of a picture's name in the code. A project serves its public folder from the root. */
export const assetFolder = (target: CodeTarget) => (target === 'html' || target === 'tailwind' ? 'assets/' : '/assets/');

/** Browsers put 8 pixels around a page. Tailwind takes them away itself. */
const NO_MARGIN = '\n    <style>\n      body { margin: 0; }\n    </style>';

const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';

/** The design's own fonts are named in the code but not in the download, because their licences are not ours to pass on. */
function readme(title: string, page: boolean, fonts: string[]): string {
  const out = [`# ${title}`, ''];
  if (page) out.push('Open `index.html` in a browser.');
  else out.push('```', 'npm install', 'npm run dev', '```');
  if (fonts.length > 0) out.push('', `Fonts used, to be loaded by you: ${fonts.join(', ')}.`);
  return out.join('\n') + '\n';
}

function viteProject(title: string, name: string, target: 'react' | 'vue' | 'svelte', tailwind: boolean, tokens: boolean): CodeFile[] {
  const packages: Record<typeof target, { deps: Record<string, string>; dev: Record<string, string>; plugin: string; from: string; named: boolean }> = {
    react: { deps: { react: '^19.0.0', 'react-dom': '^19.0.0' }, dev: { '@types/react': '^19.0.0', '@types/react-dom': '^19.0.0', '@vitejs/plugin-react': '^4.3.4' }, plugin: 'react', from: '@vitejs/plugin-react', named: false },
    vue: { deps: { vue: '^3.5.13' }, dev: { '@vitejs/plugin-vue': '^5.2.1' }, plugin: 'vue', from: '@vitejs/plugin-vue', named: false },
    svelte: { deps: { svelte: '^5.20.0' }, dev: { '@sveltejs/vite-plugin-svelte': '^5.0.0' }, plugin: 'svelte', from: '@sveltejs/vite-plugin-svelte', named: true },
  };
  const p = packages[target];
  const dev: Record<string, string> = { ...p.dev, typescript: '^5.7.0', vite: '^6.0.0' };
  if (tailwind) Object.assign(dev, { '@tailwindcss/vite': '^4.0.0', tailwindcss: '^4.0.0' });
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(dev).sort()) sorted[key] = dev[key];
  const styles = `${tailwind ? "import './index.css';\n" : ''}${tokens ? "import './tokens.css';\n" : ''}`;
  const mains: Record<typeof target, CodeFile> = {
    react: { name: 'src/main.tsx', text: `import { StrictMode } from 'react';\nimport { createRoot } from 'react-dom/client';\n${styles}import { ${name} } from './${name}';\n\ncreateRoot(document.getElementById('app')!).render(\n  <StrictMode>\n    <${name} />\n  </StrictMode>,\n);\n` },
    vue: { name: 'src/main.ts', text: `import { createApp } from 'vue';\n${styles}import ${name} from './${name}.vue';\n\ncreateApp(${name}).mount('#app');\n` },
    svelte: { name: 'src/main.ts', text: `import { mount } from 'svelte';\n${styles}import ${name} from './${name}.svelte';\n\nmount(${name}, { target: document.getElementById('app')! });\n` },
  };
  const options: Record<string, unknown> = { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', lib: ['ES2022', 'DOM', 'DOM.Iterable'], types: ['vite/client'], strict: true, noEmit: true, skipLibCheck: true };
  if (target === 'react') options.jsx = 'react-jsx';
  const files: CodeFile[] = [
    { name: 'package.json', text: json({ name: fileStem(title), private: true, version: '0.0.0', type: 'module', scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' }, dependencies: p.deps, devDependencies: sorted }) },
    {
      name: 'vite.config.ts',
      text: `import { defineConfig } from 'vite';\nimport ${p.named ? `{ ${p.plugin} }` : p.plugin} from '${p.from}';\n${tailwind ? "import tailwindcss from '@tailwindcss/vite';\n" : ''}\nexport default defineConfig({ plugins: [${p.plugin}()${tailwind ? ', tailwindcss()' : ''}] });\n`,
    },
    { name: 'tsconfig.json', text: json({ compilerOptions: options, include: ['src'] }) },
    { name: 'index.html', text: `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1">\n    <title>${escapeHtml(title)}</title>${tailwind ? '' : NO_MARGIN}\n  </head>\n  <body>\n    <div id="app"></div>\n    <script type="module" src="/${mains[target].name}"></script>\n  </body>\n</html>\n` },
    mains[target],
  ];
  if (tailwind) files.push({ name: 'src/index.css', text: '@import "tailwindcss";\n' });
  return files;
}

/** Everything in the ZIP, by path. */
export function projectFiles(title: string, target: CodeTarget, options: CodeOptions, output: CodeOutput, assets: ReadonlyArray<AssetFile>, fonts: string[]): ProjectFile[] {
  const page = target === 'html' || target === 'tailwind';
  const out: ProjectFile[] = [];
  const add = (f: CodeFile, folder = '') => out.push({ name: `${folder}${f.name}`, data: f.text });
  if (page) {
    const fragment = output.files.filter((f) => /\.html$/.test(f.name))[0];
    const sheets = output.files.filter((f) => /\.css$/.test(f.name));
    if (target === 'tailwind') sheets.push({ name: 'utilities.css', text: `/* The Tailwind classes on this page, so it opens without a build. Leave this file out of a project that runs Tailwind. */\n${standaloneUtilities(fragment.text).css}` });
    add({ name: 'index.html', text: wrapDocument(title, fragment.text, sheets.map((s) => s.name), target === 'tailwind' ? '' : '      body { margin: 0; }') });
    sheets.forEach((s) => add(s));
  } else {
    const kind = target as 'react' | 'vue' | 'svelte';
    viteProject(title, componentName(title), kind, usesTailwind(target, options), output.files.some((f) => f.name === 'tokens.css')).forEach((f) => add(f));
    output.files.forEach((f) => add(f, 'src/'));
  }
  for (const a of assets) out.push({ name: `${page ? '' : 'public/'}assets/${a.name}`, data: a.data });
  add({ name: 'README.md', text: readme(title, page, fonts) });
  return out;
}
