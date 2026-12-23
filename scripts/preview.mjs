// Serves the repo so a built plugin UI can be opened in a normal browser, outside Figma:
//   node scripts/preview.mjs   then open http://localhost:4173/preview/?plugin=tokens&tool=export
// The page stands in for the Figma sandbox and answers the UI's calls from plugins/<name>/preview.json.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 4173);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/settle') {
    // A slow answer on purpose: scripts/shots.mjs uses it to give a panel real time to finish drawing.
    setTimeout(() => res.writeHead(204).end(), 700);
    return;
  }
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '');
  if (path === '' || path.endsWith('/') || path.endsWith('\\')) path = join(path, 'index.html');
  const file = resolve(root, path);
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch (_err) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
}).listen(port, 'localhost', () => console.log(`Preview at http://localhost:${port}/preview/?plugin=tokens`));
