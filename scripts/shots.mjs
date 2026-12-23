// Captures panel screenshots from the browser preview, in light and dark.
//   node scripts/shots.mjs                       the landing-page shots in SHOTS, into docs/shots
//   node scripts/shots.mjs tokens audit          only the SHOTS of the named suites
//   node scripts/shots.mjs --suite tidy --out D  every tool of a suite (and its home list) into folder D,
//                                                as <suite>-<tool>.png and <suite>-<tool>-dark.png
// Needs built plugins (pnpm build) and Chrome or Edge. Set CHROME_PATH to use another browser.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// One entry per landing-page screenshot: plugins/<plugin>, the tool id to open ('' is the tool list),
// and the file name under docs/shots. `press` is the label of a button to press before the picture is taken.
const SHOTS = [
  { plugin: 'image', tool: '', name: 'image-home' },
  { plugin: 'image', tool: 'trace', name: 'image-trace' },
  { plugin: 'image', tool: 'filters', name: 'image-filters' },
  { plugin: 'image', tool: 'filters', name: 'image-looks', press: 'Show all looks' },
  { plugin: 'image', tool: 'noise', name: 'image-noise' },
  { plugin: 'image', tool: 'mesh', name: 'image-mesh' },
  { plugin: 'image', tool: 'shadows', name: 'image-shadows' },
  { plugin: 'tokens', tool: 'export', name: 'tokens-export' },
  { plugin: 'audit', tool: 'contrast', name: 'audit-contrast' },
  { plugin: 'copy', tool: 'find', name: 'copy-find' },
  { plugin: 'tidy', tool: 'rename', name: 'tidy-rename' },
  { plugin: 'handoff', tool: 'code', name: 'handoff-code' },
  { plugin: 'export', tool: 'combine', name: 'export-combine' },
  { plugin: 'assets', tool: 'icons', name: 'assets-icons' },
  { plugin: 'assets', tool: 'mockups', name: 'assets-mockups' },
  { plugin: 'draw', tool: 'charts', name: 'draw-charts' },
];

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

const browser = CANDIDATES.find((p) => p && existsSync(p));
if (!browser) {
  console.error('No Chrome or Edge found. Set CHROME_PATH to a Chromium-based browser.');
  process.exit(1);
}

const args = process.argv.slice(2);
const suites = [];
const names = [];
let out = join(root, 'docs', 'shots');
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--suite') suites.push(args[++i]);
  else if (args[i] === '--out') out = resolve(args[++i]);
  else names.push(args[i]);
}

let shots;
if (suites.length > 0) {
  shots = [];
  for (const plugin of suites) {
    const manifest = JSON.parse(readFileSync(join(root, 'plugins', plugin, 'manifest.json'), 'utf8'));
    // "combine:pdf" opens the tool "combine" at one of its settings.
    const ids = new Set(manifest.menu.filter((m) => m.command && m.command !== 'home').map((m) => m.command.split(':')[0]));
    shots.push({ plugin, tool: '', name: `${plugin}-home` });
    for (const tool of ids) shots.push({ plugin, tool, name: `${plugin}-${tool}` });
  }
} else {
  shots = SHOTS.filter((s) => names.length === 0 || names.includes(s.plugin));
}

const missing = shots.filter((s) => !existsSync(join(root, 'plugins', s.plugin, 'dist', 'ui.html')));
if (missing.length > 0) {
  console.error(`Not built yet: ${Array.from(new Set(missing.map((s) => s.plugin))).join(', ')}. Run pnpm build first.`);
  process.exit(1);
}

// A free port, so several runs can go at once.
const port = await new Promise((done, fail) => {
  const probe = createServer();
  probe.once('error', fail);
  probe.listen(0, () => {
    const p = probe.address().port;
    probe.close(() => done(p));
  });
});

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`http://localhost:${port}/preview/index.html`);
      if (res.ok) return;
    } catch (_e) {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('The preview server did not start.');
}

mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, [join(root, 'scripts', 'preview.mjs')], {
  env: { ...process.env, PORT: String(port) },
  stdio: 'ignore',
});

// Three browsers at a time, each with its own profile. settle=1 makes the page wait for work that virtual
// time does not cover, such as decoding an image (see preview/index.html).
const WORKERS = 3;
const queue = shots.flatMap((shot) => ['light', 'dark'].map((theme) => ({ shot, theme })));
let failed = 0;

function capture(profile, { shot, theme }) {
  const name = theme === 'dark' ? `${shot.name}-dark.png` : `${shot.name}.png`;
  const file = join(out, name);
  const url = `http://localhost:${port}/preview/index.html?plugin=${shot.plugin}&tool=${shot.tool}&theme=${theme}&bare=1&settle=1${shot.press ? `&press=${encodeURIComponent(shot.press)}` : ''}`;
  const started = Date.now();
  return new Promise((done) => {
    const run = spawn(
      browser,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--window-size=360,600',
        '--force-device-scale-factor=2',
        '--virtual-time-budget=6000',
        `--user-data-dir=${profile}`,
        `--screenshot=${file}`,
        url,
      ],
      { stdio: 'ignore' },
    );
    const finish = (code) => {
      // Compare times, so a shot left over from an earlier run does not count as written.
      if (code === 0 && existsSync(file) && statSync(file).mtimeMs >= started - 1000) console.log(`wrote ${name}`);
      else {
        failed++;
        console.error(`failed: ${name}`);
      }
      done();
    };
    run.once('error', () => finish(1));
    run.once('exit', finish);
  });
}

async function worker() {
  const profile = mkdtempSync(join(tmpdir(), 'pegboard-shots-'));
  for (let job = queue.shift(); job; job = queue.shift()) await capture(profile, job);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch (_e) {
    /* the browser may still hold a lock on Windows; the temp folder is harmless */
  }
}

try {
  await waitForServer();
  await Promise.all(Array.from({ length: WORKERS }, worker));
} finally {
  server.kill();
}
process.exit(failed > 0 ? 1 : 0);
