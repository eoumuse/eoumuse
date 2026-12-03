import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = dirname(fileURLToPath(import.meta.url));
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const apps = [
  { id: 'bio-me', name: 'bio + m(e)', description: 'sand and wave sampler', url: '/apps/bio-me/' },
  { id: 'isoloop', name: 'Isoloopな', description: 'granular loop field', url: '/apps/isoloop/' },
  { id: 'grainweaver', name: 'GrainWeaver', description: 'granular synthesizer', url: '/eoumuse/' },
  { id: 'granular-orbit', name: 'Granular Orbit', description: 'motion grain looper', url: '/apps/granular-orbit/' },
  { id: 'star-looper', name: 'Star Looper', description: 'sample star looper', url: '/apps/star-looper/' },
  { id: 'namima', name: '波間', description: '海の波をつくる', url: '/apps/namima/' },
  { id: 'loopna', name: 'loopな · 離すとループ', description: '指で描く4層ループ · サイン波アルペジオ', url: '/apps/loopna/' },
];
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2',
  '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
};

function json(response, status, data) {
  response.writeHead(status, { 'content-type': mime['.json'], 'cache-control': 'no-store' });
  response.end(JSON.stringify(data));
}

export function createGardenServer() {
  return createServer(async (request, response) => {
    try {
      // This local server accepts only loopback hostnames, including on Windows.
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(request.headers.host || '')) {
        return json(response, 403, { error: 'local access only' });
      }
      const url = new URL(request.url, 'http://' + request.headers.host);
      if (url.pathname === '/health' && request.method === 'GET') {
        return json(response, 200, { ok: true, app: 'otononiwa', version });
      }
      if (url.pathname === '/api/apps' && request.method === 'GET') {
        return json(response, 200, apps.map(app => ({ ...app, running: true })));
      }
      const launch = url.pathname.match(/^\/api\/apps\/([a-z-]+)\/start$/);
      if (launch && request.method === 'POST') {
        if (request.headers.origin && request.headers.origin !== url.origin) {
          return json(response, 403, { error: 'local access only' });
        }
        const app = apps.find(app => app.id === launch[1]);
        return app ? json(response, 200, { ...app, running: true, alreadyRunning: true })
          : json(response, 404, { error: 'unknown app' });
      }
      if (!['GET', 'HEAD'].includes(request.method)) return json(response, 405, { error: 'method not allowed' });
      let pathname;
      try { pathname = decodeURIComponent(url.pathname); }
      catch { return json(response, 400, { error: 'invalid URL' }); }
      if (pathname.includes('\\') || pathname.includes('\0') || pathname.split('/').some(part => part.startsWith('.'))) {
        return json(response, 404, { error: 'not found' });
      }
      let directory = join(root, 'public');
      let local = pathname;
      if (pathname.startsWith('/eoumuse/')) {
        directory = join(root, 'apps', 'grainweaver');
        local = pathname.slice('/eoumuse'.length);
      } else if (pathname.startsWith('/apps/')) {
        const [, , id, ...rest] = pathname.split('/');
        if (!apps.some(app => app.id === id)) return json(response, 404, { error: 'not found' });
        directory = join(root, 'apps', id);
        local = '/' + rest.join('/');
      }
      if (local.endsWith('/')) local += 'index.html';
      const file = await realpath(join(directory, local.replace(/^\/+/, '')));
      const boundary = await realpath(directory);
      const inside = relative(boundary, file);
      if (isAbsolute(inside) || inside === '..' || inside.startsWith('..' + sep) || !(await stat(file)).isFile()) {
        return json(response, 404, { error: 'not found' });
      }
      const bytes = await readFile(file);
      response.writeHead(200, {
        'content-type': mime[extname(file)] || 'application/octet-stream',
        'content-length': bytes.length, 'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      response.end(request.method === 'HEAD' ? undefined : bytes);
    } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) return json(response, 404, { error: 'not found' });
      console.error(error.message);
      if (!response.headersSent) json(response, 500, { error: 'unable to read app' });
      else response.end();
    }
  });
}

function openBrowser(url) {
  const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(command, [url], { stdio: 'ignore' });
  child.on('error', () => console.log('Open in your browser: ' + url));
  child.unref();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === await realpath(process.argv[1])) {
  const port = Number(process.env.PORT || 8787);
  const address = `http://127.0.0.1:${port}/`;
  const server = createGardenServer();
  server.on('error', async error => {
    if (error.code === 'EADDRINUSE') {
      try {
        const health = await fetch(address + 'health', { signal: AbortSignal.timeout(2000) }).then(response => response.json());
        if (health.app === 'otononiwa' && health.version === version) {
          if (process.argv.includes('--open')) openBrowser(address);
          return;
        }
      } catch { /* Report conflict; never open an unrelated app. */ }
      console.error('Port is in use. Close the other sound garden window and try again.');
    } else console.error(error.message);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Otononiwa ${version} — ${address}`);
    console.log('Keep this window open. Close it to stop the garden.');
    if (process.argv.includes('--open')) openBrowser(address);
  });
}
