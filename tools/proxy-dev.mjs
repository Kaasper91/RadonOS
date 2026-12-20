/**
 * Local dev server for the hosted RadonOS build plus the Browser proxy worker.
 *
 *   node tools/proxy-dev.mjs [--port 3002] [--base /RadonOS]
 *
 * Serves `site/dist` like GitHub Pages at <base>/ and the worker from
 * `worker/index.js` at `/proxy` (so the Browser can be pointed at
 * `http://<host>/proxy?url=…` during testing by setting the
 * `radonos.browser.proxy` localStorage key). The worker is the same module
 * that deploys to Cloudflare.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRequest } from '../worker/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const ROOT = resolve(HERE, '..', 'site', 'dist');
const BASE_PATH = (flag('--base') || '/RadonOS').replace(/\/$/, '');
const PORT = Number(flag('--port') || 3002);
const HOST = process.env.RADONOS_HOST || '0.0.0.0';
// Public address a reverse proxy (tunnel/preview host) reaches this server on.
const PUBLIC_ORIGIN = (flag('--public-origin') || process.env.PROXY_PUBLIC_ORIGIN || '').replace(/\/+$/, '');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
};

async function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const target = normalize(join(ROOT, clean));
  if (!target.startsWith(ROOT + sep) && target !== ROOT) return null;
  try {
    const info = await stat(target);
    if (info.isDirectory()) {
      const index = join(target, 'index.html');
      await stat(index);
      return index;
    }
    return target;
  } catch {
    return null;
  }
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

const server = createServer(async (request, response) => {
  const host = request.headers.host || `127.0.0.1:${PORT}`;
  const forwarded = String(request.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const local = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::|$)/.test(host);
  const proto = forwarded || (local ? 'http' : 'https');
  const publicOrigin = PUBLIC_ORIGIN || `${proto}://${host}`;
  const [rawPath, rawQuery] = (request.url || '/').split('?');

  const referer = String(request.headers.referer || '');
  const fromProxiedPage = referer.includes(`${publicOrigin}/proxy/`);
  if (rawPath === '/proxy' || rawPath.startsWith('/proxy/') || fromProxiedPage) {
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) {
        if (Array.isArray(value)) headers.set(name, value.join(', '));
        else if (value !== undefined) headers.set(name, value);
      }
      const init = { method: request.method, headers };
      if (request.method !== 'GET' && request.method !== 'HEAD') init.body = await readBody(request);
      const proxied = new Request(`${publicOrigin}${request.url || '/proxy'}`, init);
      const result = await handleRequest(proxied, { proxyOrigin: `${publicOrigin}/proxy`, mountPath: '/proxy' });
      const outHeaders = {};
      for (const [name, value] of result.headers) outHeaders[name] = value;
      response.writeHead(result.status, outHeaders);
      response.end(Buffer.from(await result.arrayBuffer()));
    } catch (error) {
      response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      response.end(`proxy error: ${error?.message || error}`);
    }
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('405 Method not allowed\n');
    return;
  }

  let pathname = rawPath;
  if (rawPath === BASE_PATH) {
    response.writeHead(301, { location: `${BASE_PATH}/${rawQuery ? `?${rawQuery}` : ''}` });
    response.end();
    return;
  }
  if (!rawPath.startsWith(`${BASE_PATH}/`)) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('404 Not found\n');
    return;
  }
  pathname = rawPath.slice(BASE_PATH.length);
  const url = `${pathname}${rawQuery ? `?${rawQuery}` : ''}`;

  if (!pathname.endsWith('/')) {
    const target = normalize(join(ROOT, decodeURIComponent(pathname)));
    const info = await stat(target).catch(() => null);
    if (info?.isDirectory()) {
      response.writeHead(301, { location: `${BASE_PATH}${pathname}/${rawQuery ? `?${rawQuery}` : ''}` });
      response.end();
      return;
    }
  }

  const file = await resolveFile(url);
  if (!file) {
    const notFound = await readFile(join(ROOT, '404.html')).catch(() => null);
    if (notFound) {
      response.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      response.end(notFound);
      return;
    }
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(`404 Not found: ${url}`);
    return;
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, {
      'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    response.end(body);
  } catch (error) {
    response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(`500 ${error?.message || error}`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`RadonOS proxy dev → http://${HOST}:${PORT}${BASE_PATH}/ (proxy at /proxy)`);
});
