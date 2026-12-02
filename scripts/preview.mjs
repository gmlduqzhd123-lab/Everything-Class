import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const types = {
  'index.html': 'text/html; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'curriculum.js': 'text/javascript; charset=utf-8',
  'catalog.js': 'text/javascript; charset=utf-8',
  'catalog-index.js': 'text/javascript; charset=utf-8',
  'collections.js': 'text/javascript; charset=utf-8',
  'lesson-tools.js': 'text/javascript; charset=utf-8',
  'style.css': 'text/css; charset=utf-8',
  'videos.json': 'application/json; charset=utf-8',
  'catalog-index.json': 'application/json; charset=utf-8',
  'catalog-status.csv': 'text/csv; charset=utf-8',
  'textbook-units.json': 'application/json; charset=utf-8',
  'ys-install.js': 'text/javascript; charset=utf-8',
  'ys-qr.js': 'text/javascript; charset=utf-8',
  'manifest.webmanifest': 'application/manifest+json; charset=utf-8',
  'sw.js': 'text/javascript; charset=utf-8',
  'qr.svg': 'image/svg+xml',
  'classroom-studio.webp': 'image/webp',
  'icons/icon-192.png': 'image/png',
  'icons/icon-512.png': 'image/png',
  'icons/icon-maskable-512.png': 'image/png',
  'icons/apple-touch-icon.png': 'image/png',
  'icons/favicon-32.png': 'image/png',
  'revision.txt': 'text/plain; charset=utf-8',
};
const port = Number(process.env.LESSON_PREVIEW_PORT || 4173);
createServer(async (request, response) => {
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  const name = path === '/' ? 'index.html' : path.slice(1);
  const type = Object.hasOwn(types, name) ? types[name] : (/^catalog-tips\/[a-f0-9]{16}\/(?:[0-9]|[12][0-9]|3[01])\.json$/.test(name)
    ? 'application/json; charset=utf-8' : undefined);
  if (!type) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL('../dist/' + name, import.meta.url));
    response.writeHead(200, { 'Content-Type': type }).end(body);
  } catch {
    response.writeHead(503).end('Run npm run build before preview.');
  }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port));
