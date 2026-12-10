// A plain static server for Web/, standing in for `lamp dev` in measurements: it never touches Lamp's own server.
// Usage: node serve.mjs <port> [xbox]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'Web');
const port = Number(process.argv[2] || 47811), xbox = process.argv[3] === 'xbox';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.gz': 'application/octet-stream',
  '.bin': 'application/octet-stream', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.woff2': 'font/woff2' };
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
  if (path === '/lamp-device.js') return send(200, TYPES['.js'], `export default ${xbox ? '{"layout":"xbox","controller":"xbox"}' : '{}'};\n`);
  if (path === '/lamp-build.js') return send(200, TYPES['.js'], 'export default "measure";\n');
  let file = join(ROOT, path);
  try { if ((await stat(file)).isDirectory()) file = join(file, 'index.html'); return send(200, TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', await readFile(file)); }
  catch { return send(404, 'text/plain', 'Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`serving ${ROOT} on http://127.0.0.1:${port}${xbox ? ' as an Xbox' : ''}`));
