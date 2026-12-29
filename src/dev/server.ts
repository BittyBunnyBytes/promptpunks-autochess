import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { getRequestListener } from '@hono/node-server';
import { Hono } from 'hono';
import { createServer as createVite } from 'vite';
import { createApi } from '../server/api.js';
import { MemoryKv } from './memory-kv.js';

/**
 * LOCAL HOST ONLY, never part of the Devvit build. Scores live in memory.
 *   PORT, HOST   HOST=0.0.0.0 lets a phone on your network open it
 *   DIST=1       serves the production build of the game instead of the source
 */
const PORT = Number(process.env.PORT ?? 8791), HOST = process.env.HOST ?? '127.0.0.1';
const app = new Hono();
app.route('/api', createApi({ kv: new MemoryKv(), now: () => Date.now(), user: () => (process.env.SIGNED_OUT ? null : { id: 't2_local', name: 'local_player' }) }));
app.get('/', (c) => c.redirect(process.env.DIST ? '/game.html' : '/splash.html'));
const hono = getRequestListener(app.fetch);
const http = createServer();

if (process.env.DIST) {
  const root = resolve('dist/client');
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp' };
  http.on('request', (req, res) => {
    const path = new URL(req.url ?? '/', 'http://local').pathname;
    if (path === '/' || path.startsWith('/api/')) return void hono(req, res);
    const file = join(root, path);
    if (!file.startsWith(root + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'content-encoding': 'gzip' }).end(gzipSync(readFileSync(file)));
  });
} else {
  const vite = await createVite({
    configFile: false, root: resolve('src/client'), cacheDir: resolve('node_modules/.vite-local'), appType: 'mpa',
    resolve: { alias: { '@devvit/web/client': resolve('src/dev/devvit-client.ts') } },
    // Parallel test servers use ephemeral ports. There are no bare imports after the local alias,
    // so they can skip dependency discovery and avoid racing to rename the same Vite cache.
    optimizeDeps: { noDiscovery: PORT === 0 },
    server: { middlewareMode: true, hmr: { server: http }, fs: { allow: [resolve('src')] }, allowedHosts: [HOST] },
  });
  http.on('request', (req, res) => {
    if (req.url === '/' || req.url?.startsWith('/api/')) void hono(req, res);
    else vite.middlewares(req, res);
  });
}
http.listen(PORT, HOST, () => console.log(`PromptPunks Autochess (local): http://${HOST}:${(http.address() as AddressInfo).port}`));
