// Builds every plugin in plugins/*: src/main.ts -> dist/code.js (the Figma sandbox)
// and src/ui.tsx -> dist/ui.html (one self-contained file: JS, CSS and fonts inlined).
// Usage: node scripts/build.mjs [--watch] [plugin-name ...]
import { build, context } from 'esbuild';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const watch = args.includes('--watch');
const only = args.filter((a) => !a.startsWith('--'));

const alias = {
  '@ofp/kit': join(root, 'packages/kit/src/index.ts'),
  '@ofp/sandbox': join(root, 'packages/sandbox/src/index.ts'),
  '@ofp/shared': join(root, 'packages/shared/src/index.ts'),
};

const pluginsDir = join(root, 'plugins');
const plugins = existsSync(pluginsDir)
  ? readdirSync(pluginsDir).filter((name) => {
      const dir = join(pluginsDir, name);
      return statSync(dir).isDirectory() && existsSync(join(dir, 'manifest.json')) && (only.length === 0 || only.includes(name));
    })
  : [];

if (plugins.length === 0) {
  console.error('No plugins found to build.');
  process.exit(1);
}

function html(title, css, js) {
  // A literal closing script tag inside the bundle would end the inline script early.
  const safeJs = js.replace(/<\/script/gi, '<\\/script');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>${css}</style>
</head>
<body>
<div id="app"></div>
<script>${safeJs}</script>
</body>
</html>
`;
}

function uiHtmlPlugin(dir, title) {
  return {
    name: 'ui-html',
    setup(b) {
      b.onEnd((result) => {
        if (result.errors.length > 0 || !result.outputFiles) return;
        const js = result.outputFiles.find((f) => f.path.endsWith('.js'));
        const css = result.outputFiles.find((f) => f.path.endsWith('.css'));
        mkdirSync(join(dir, 'dist'), { recursive: true });
        const out = html(title, css ? css.text : '', js ? js.text : '');
        writeFileSync(join(dir, 'dist/ui.html'), out);
        console.log(`  ${title}: ui.html ${(out.length / 1024).toFixed(0)} KB`);
      });
    },
  };
}

const common = { bundle: true, alias, logLevel: 'warning', legalComments: 'none' };
let failed = false;

for (const name of plugins) {
  const dir = join(pluginsDir, name);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const mainOptions = {
    ...common,
    entryPoints: [join(dir, 'src/main.ts')],
    outfile: join(dir, 'dist/code.js'),
    format: 'iife',
    // The Figma sandbox is not a full browser. es2017 keeps the syntax conservative.
    target: 'es2017',
    minify: !watch,
  };
  const uiOptions = {
    ...common,
    entryPoints: [join(dir, 'src/ui.tsx')],
    outdir: join(dir, 'dist'),
    write: false,
    format: 'iife',
    target: 'es2020',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    minify: !watch,
    loader: { '.woff2': 'dataurl', '.svg': 'text', '.png': 'dataurl', '.jpg': 'dataurl' },
    plugins: [uiHtmlPlugin(dir, manifest.name)],
  };
  try {
    if (watch) {
      const [m, u] = await Promise.all([context(mainOptions), context(uiOptions)]);
      await Promise.all([m.watch(), u.watch()]);
      console.log(`watching ${name}`);
    } else {
      console.log(name);
      await Promise.all([build(mainOptions), build(uiOptions)]);
      const size = statSync(join(dir, 'dist/code.js')).size;
      console.log(`  ${manifest.name}: code.js ${(size / 1024).toFixed(0)} KB`);
    }
  } catch (err) {
    failed = true;
    console.error(`Build failed for ${name}: ${err.message}`);
  }
}

if (failed) process.exit(1);
